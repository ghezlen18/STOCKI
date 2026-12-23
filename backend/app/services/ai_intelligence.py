"""
AI Intelligence Engine for MRIGLA ERP:
1. Active Learning from HITL Corrections (`capture_hitl_corrections`, `apply_learned_corrections`)
2. Algerian SCF Subledger Auto-Categorization & Double-Entry Posting (`post_ap_journal_entries`, `post_ar_journal_entries`)
3. Predictive Demand, Dynamic Reorder Points, 90-Day Cash-Flow Forecasting & Interactive "What-If" Simulator
4. Continuous Anomaly & Fraud Detection (SoD violations, Split-PO detection, Price Outlier Z-Scores & Risk Scoring)
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta
from typing import Any, Optional

import numpy as np
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    AuditLog,
    ConformityStatus,
    Customer,
    CustomerInvoice,
    InvoiceMatchStatus,
    Item,
    ItemCategory,
    JournalEntry,
    OCRCorrection,
    OCRDocument,
    POItem,
    PaymentStatus,
    PurchaseOrder,
    StockBatch,
    StockTransfer,
    SupplierInvoice,
    TransferReason,
)
from app.schemas import (
    AnomalyFlag,
    AnomalySummary,
    CashFlowBucket,
    CreditLimitAlert,
    DemandForecastItem,
    DraftAccrualRead,
    ForecastSummary,
    PostAccrualsResponse,
    WhatIfRequest,
    WhatIfResponse,
)
from app.services.ml_models import (
    predict_customer_delay_days,
    predict_next_month_demand,
    score_invoice_anomaly,
)


# ---------------------------------------------------------------------------
# 1. Active Learning from Human HITL Corrections
# ---------------------------------------------------------------------------

TRACKED_FIELDS = ("document_number", "po_number", "supplier_name", "currency", "lot_number")


async def capture_hitl_corrections(
    db: AsyncSession,
    doc: OCRDocument,
    verified_json: dict[str, Any],
    corrected_by: str,
) -> list[OCRCorrection]:
    """Compare original raw OCR output against human-verified fields and store corrections."""
    raw = doc.raw_extracted_json or {}
    if not raw:
        return []

    supplier_id = doc.purchase_order.supplier_id if doc.purchase_order else None
    created: list[OCRCorrection] = []

    for field in TRACKED_FIELDS:
        old_val = str(raw.get(field) or "").strip()
        new_val = str(verified_json.get(field) or "").strip()
        if old_val and new_val and old_val != new_val:
            corr = OCRCorrection(
                ocr_document_id=doc.id,
                supplier_id=supplier_id,
                doc_type=doc.doc_type.value,
                field_name=field,
                raw_value=old_val,
                corrected_value=new_val,
                corrected_by=corrected_by,
            )
            db.add(corr)
            created.append(corr)

    # Also capture line-item SKU or unit_price corrections
    raw_lines = raw.get("line_items") or []
    new_lines = verified_json.get("line_items") or []
    if raw_lines and new_lines:
        r0, n0 = raw_lines[0], new_lines[0]
        if str(r0.get("sku") or "") != str(n0.get("sku") or "") and n0.get("sku"):
            corr = OCRCorrection(
                ocr_document_id=doc.id,
                supplier_id=supplier_id,
                doc_type=doc.doc_type.value,
                field_name="line_sku_alias",
                raw_value=str(r0.get("sku") or ""),
                corrected_value=str(n0.get("sku")),
                corrected_by=corrected_by,
            )
            db.add(corr)
            created.append(corr)
        if r0.get("quantity") != n0.get("quantity"):
            corr = OCRCorrection(
                ocr_document_id=doc.id,
                supplier_id=supplier_id,
                doc_type=doc.doc_type.value,
                field_name="line_quantity",
                raw_value=str(r0.get("quantity")),
                corrected_value=str(n0.get("quantity")),
                corrected_by=corrected_by,
            )
            db.add(corr)
            created.append(corr)

    if created:
        await db.flush()
    return created


async def apply_learned_corrections(
    db: AsyncSession,
    extracted: dict[str, Any],
    supplier_id: Optional[int],
) -> tuple[dict[str, Any], list[str]]:
    """Apply previously learned supplier/global OCR alias corrections automatically."""
    stmt = select(OCRCorrection).order_by(desc(OCRCorrection.created_at)).limit(100)
    if supplier_id:
        stmt = stmt.where(
            (OCRCorrection.supplier_id == supplier_id) | (OCRCorrection.supplier_id.is_(None))
        )
    corrections = (await db.execute(stmt)).scalars().all()
    if not corrections:
        return extracted, []

    updated = dict(extracted)
    applied_notes: list[str] = []

    for c in corrections:
        if c.field_name in ("supplier_name", "currency") and str(updated.get(c.field_name) or "").strip().lower() == c.raw_value.strip().lower():
            updated[c.field_name] = c.corrected_value
            c.times_applied += 1
            applied_notes.append(f"Learned rule applied: {c.field_name} '{c.raw_value}' -> '{c.corrected_value}'")
        elif c.field_name == "line_sku_alias":
            lines = list(updated.get("line_items") or [])
            for idx, li in enumerate(lines):
                if str(li.get("sku") or "").strip().lower() == c.raw_value.strip().lower():
                    li = dict(li)
                    li["sku"] = c.corrected_value
                    lines[idx] = li
                    c.times_applied += 1
                    applied_notes.append(f"Learned SKU alias: '{c.raw_value}' -> '{c.corrected_value}'")
            updated["line_items"] = lines

    return updated, applied_notes


# ---------------------------------------------------------------------------
# 2. Algerian SCF Subledger Auto-Categorization & Double-Entry Posting
# ---------------------------------------------------------------------------

SCF_EXPENSE_MAP = {
    ItemCategory.RAW_MATERIAL: ("601", "601 — Achats de matières premières"),
    ItemCategory.PACKAGING: ("6026", "6026 — Emballages"),
    ItemCategory.CONSUMABLE: ("6022", "6022 — Fournitures consommables"),
    ItemCategory.FINISHED_GOOD: ("600", "600 — Achats de marchandises"),
}


async def post_ap_journal_entries(
    db: AsyncSession,
    invoice: SupplierInvoice,
    po: PurchaseOrder,
) -> list[JournalEntry]:
    """Generate balanced Algerian SCF double-entry journal rows for an approved AP invoice."""
    ref = f"JE-AP-{invoice.invoice_number}"
    existing = (await db.execute(select(JournalEntry).where(JournalEntry.entry_ref == ref))).scalars().first()
    if existing:
        return []

    primary_cat = (
        po.items[0].item.category if (po.items and po.items[0].item) else ItemCategory.RAW_MATERIAL
    )
    scf_code, scf_label = SCF_EXPENSE_MAP.get(primary_cat, ("601", "601 — Achats de matières premières"))
    invoice.scf_account_code = scf_code

    sup_name = po.supplier.name if po.supplier else "Fournisseur"
    rows = [
        JournalEntry(
            entry_ref=ref,
            entry_date=invoice.invoice_date,
            source_type="AP_INVOICE",
            source_id=invoice.id,
            scf_account=scf_label,
            description=f"{invoice.invoice_number} / {po.po_number}",
            debit_amount=round(invoice.subtotal_amount, 2),
            credit_amount=0.0,
        ),
        JournalEntry(
            entry_ref=ref,
            entry_date=invoice.invoice_date,
            source_type="AP_INVOICE",
            source_id=invoice.id,
            scf_account="44566 — TVA déductible (19%)",
            description=f"TVA sur {invoice.invoice_number}",
            debit_amount=round(invoice.tax_amount, 2),
            credit_amount=0.0,
        ),
        JournalEntry(
            entry_ref=ref,
            entry_date=invoice.invoice_date,
            source_type="AP_INVOICE",
            source_id=invoice.id,
            scf_account="401 — Fournisseurs de stocks et services",
            description=f"{sup_name} — {invoice.invoice_number}",
            debit_amount=0.0,
            credit_amount=round(invoice.total_amount, 2),
        ),
    ]
    db.add_all(rows)
    await db.flush()
    return rows


async def post_ar_journal_entries(
    db: AsyncSession,
    ar_inv: CustomerInvoice,
    customer: Customer,
) -> list[JournalEntry]:
    """Generate balanced Algerian SCF double-entry journal rows for an AR customer invoice."""
    ref = f"JE-AR-{ar_inv.invoice_number}"
    existing = (await db.execute(select(JournalEntry).where(JournalEntry.entry_ref == ref))).scalars().first()
    if existing:
        return []

    rows = [
        JournalEntry(
            entry_ref=ref,
            entry_date=ar_inv.invoice_date,
            source_type="AR_INVOICE",
            source_id=ar_inv.id,
            scf_account="411 — Clients",
            description=f"{customer.name} — {ar_inv.invoice_number}",
            debit_amount=round(ar_inv.total_amount, 2),
            credit_amount=0.0,
        ),
        JournalEntry(
            entry_ref=ref,
            entry_date=ar_inv.invoice_date,
            source_type="AR_INVOICE",
            source_id=ar_inv.id,
            scf_account="700 — Ventes de produits finis",
            description=f"Chiffre d'affaires HT — {ar_inv.invoice_number}",
            debit_amount=0.0,
            credit_amount=round(ar_inv.subtotal_amount, 2),
        ),
        JournalEntry(
            entry_ref=ref,
            entry_date=ar_inv.invoice_date,
            source_type="AR_INVOICE",
            source_id=ar_inv.id,
            scf_account="44571 — TVA collectée (19%)",
            description=f"TVA collectée — {ar_inv.invoice_number}",
            debit_amount=0.0,
            credit_amount=round(ar_inv.tax_amount, 2),
        ),
    ]
    db.add_all(rows)
    await db.flush()
    return rows


# ---------------------------------------------------------------------------
# 3. Predictive Demand, Cash-Flow Forecasting & "What-If" Simulation
# ---------------------------------------------------------------------------

async def compute_forecast(
    db: AsyncSession,
    *,
    price_shift_pct: float = 0.0,
    lead_time_delay_days: int = 0,
    demand_surge_pct: float = 0.0,
    customer_delay_days: int = 0,
) -> ForecastSummary:
    items = (await db.execute(select(Item).order_by(Item.sku))).scalars().all()
    batches = (await db.execute(select(StockBatch))).scalars().all()
    transfers = (
        await db.execute(
            select(StockTransfer)
            .where(StockTransfer.reason == TransferReason.CONSUMPTION)
            .order_by(StockTransfer.created_at)
        )
    ).scalars().all()

    batch_to_item = {b.id: b.item_id for b in batches}
    stock_by_item: dict[int, float] = {}
    for b in batches:
        if b.conformity_status == ConformityStatus.CONFORMING:
            stock_by_item[b.item_id] = round(stock_by_item.get(b.item_id, 0.0) + b.quantity, 2)

    # Group consumption into 6 monthly buckets (M-6 .. M-1)
    now = datetime.utcnow()
    history_by_item: dict[int, list[float]] = {it.id: [0.0] * 6 for it in items}
    for tr in transfers:
        iid = batch_to_item.get(tr.batch_id)
        if iid not in history_by_item:
            continue
        days_ago = max(0, (now - tr.created_at).days)
        bucket = 5 - min(5, days_ago // 30)
        history_by_item[iid][bucket] += tr.quantity

    demand_items: list[DemandForecastItem] = []
    surge_mult = 1.0 + (demand_surge_pct / 100.0)
    price_mult = 1.0 + (price_shift_pct / 100.0)

    for it in items:
        series = history_by_item.get(it.id, [0.0] * 6)
        arr = np.array(series, dtype=float)
        nonzero = arr[arr > 0]

        if len(nonzero) >= 2:
            # Weighted moving average + live GradientBoostingRegressor ML forecast
            weights = np.linspace(1.0, 2.5, len(nonzero))
            weighted_monthly = float(np.average(nonzero, weights=weights))
            ml_pred = predict_next_month_demand(series, now.month)
            if ml_pred is not None:
                weighted_monthly = round(0.65 * ml_pred + 0.35 * weighted_monthly, 2)
            mean_monthly = float(np.mean(nonzero))
            seasonal_idx = round(weighted_monthly / mean_monthly, 2) if mean_monthly > 0 else 1.0
            std_daily = float(np.std(nonzero) / 30.0)
        elif len(nonzero) == 1:
            weighted_monthly = float(nonzero[0])
            seasonal_idx = 1.0
            std_daily = weighted_monthly * 0.15 / 30.0
        else:
            # Cold-start heuristic based on item min_stock_level
            weighted_monthly = max(it.min_stock_level * 0.6, 30.0)
            seasonal_idx = 1.0
            std_daily = weighted_monthly * 0.12 / 30.0

        avg_daily = round((weighted_monthly / 30.0) * surge_mult, 2)
        f30 = round(avg_daily * 30.0, 1)
        f60 = round(avg_daily * 60.0, 1)
        f90 = round(avg_daily * 90.0, 1)

        base_lead = 7 if it.category == ItemCategory.RAW_MATERIAL else 5
        lead_time = max(1, base_lead + lead_time_delay_days)
        safety_stock = round(1.65 * max(std_daily, avg_daily * 0.15) * math.sqrt(lead_time), 1)
        reorder_pt = round(avg_daily * lead_time + safety_stock, 1)

        cur_stock = stock_by_item.get(it.id, 0.0)
        days_cover = round(cur_stock / avg_daily, 1) if avg_daily > 0 else 999.0
        target_stock = round(f30 + safety_stock, 1)
        suggested_qty = round(max(0.0, target_stock - cur_stock), 1) if cur_stock < reorder_pt else 0.0
        est_cost = round(suggested_qty * it.standard_unit_price * price_mult, 2)

        if cur_stock <= 0 or days_cover < lead_time:
            risk = "CRITICAL"
        elif cur_stock < reorder_pt or days_cover < lead_time * 1.8:
            risk = "WATCH"
        else:
            risk = "OK"

        demand_items.append(
            DemandForecastItem(
                item_id=it.id,
                sku=it.sku,
                item_name=it.name,
                unit_of_measure=it.unit_of_measure,
                current_stock=cur_stock,
                avg_daily_demand=avg_daily,
                seasonal_index=seasonal_idx,
                forecast_30d=f30,
                forecast_60d=f60,
                forecast_90d=f90,
                supplier_lead_time_days=lead_time,
                dynamic_reorder_point=reorder_pt,
                days_of_cover=days_cover,
                suggested_order_qty=suggested_qty,
                estimated_order_cost=est_cost,
                risk_level=risk,
                monthly_history=[
                    {"month": f"M-{6 - idx}", "qty": round(val, 1)} for idx, val in enumerate(series)
                ],
            )
        )

    # Cash-Flow 30 / 60 / 90-day projection from open AR & AP invoices
    today = date.today()
    ap_invs = (
        await db.execute(
            select(SupplierInvoice).where(SupplierInvoice.payment_status != PaymentStatus.PAID)
        )
    ).scalars().all()
    ar_invs = (
        await db.execute(
            select(CustomerInvoice)
            .options(selectinload(CustomerInvoice.customer))
            .where(CustomerInvoice.payment_status != PaymentStatus.PAID)
        )
    ).scalars().all()

    buckets_data = [
        {"window": "0–30 Days", "inflow": 0.0, "outflow": 0.0},
        {"window": "31–60 Days", "inflow": 0.0, "outflow": 0.0},
        {"window": "61–90 Days", "inflow": 0.0, "outflow": 0.0},
    ]

    for inv in ap_invs:
        due = inv.due_date or (today + timedelta(days=30))
        delta = max(0, (due - today).days)
        idx = 0 if delta <= 30 else (1 if delta <= 60 else 2)
        buckets_data[idx]["outflow"] += inv.total_amount * price_mult

    # Also factor in urgent suggested replenishment orders into 31-60d outflow
    for d_item in demand_items:
        if d_item.suggested_order_qty > 0:
            buckets_data[1]["outflow"] += d_item.estimated_order_cost * 1.19  # incl 19% TVA

    # Pre-compute open AR per customer for RandomForest late-payment prediction
    open_ar_by_cust: dict[int, float] = {}
    for ar in ar_invs:
        open_ar_by_cust[ar.customer_id] = open_ar_by_cust.get(ar.customer_id, 0.0) + ar.total_amount

    for ar in ar_invs:
        cust = ar.customer
        util_pct = (
            (open_ar_by_cust.get(ar.customer_id, 0.0) / cust.credit_limit * 100.0)
            if (cust and cust.credit_limit > 0)
            else 50.0
        )
        ml_delay = predict_customer_delay_days(
            invoice_amount=ar.total_amount,
            credit_utilization_pct=util_pct,
            payment_terms_days=cust.payment_terms_days if cust else 30,
            prior_avg_delay=cust.avg_payment_delay_days if cust else 0,
            month=today.month,
        )
        delay = ml_delay + customer_delay_days
        expected_pay_date = ar.due_date + timedelta(days=delay)
        delta = max(0, (expected_pay_date - today).days)
        if delta <= 90:
            idx = 0 if delta <= 30 else (1 if delta <= 60 else 2)
            buckets_data[idx]["inflow"] += ar.total_amount

    cf_buckets: list[CashFlowBucket] = []
    cum = 0.0
    for b in buckets_data:
        inf = round(b["inflow"], 2)
        out = round(b["outflow"], 2)
        net = round(inf - out, 2)
        cum = round(cum + net, 2)
        cf_buckets.append(
            CashFlowBucket(
                window=b["window"],
                expected_inflow=inf,
                expected_outflow=out,
                net_cash_flow=net,
                cumulative_net=cum,
            )
        )

    # Customer Credit Limit Utilization & Recommendations
    customers = (
        await db.execute(select(Customer).options(selectinload(Customer.invoices)))
    ).scalars().all()
    credit_alerts: list[CreditLimitAlert] = []
    for c in customers:
        open_ar = round(
            sum(i.total_amount for i in c.invoices if i.payment_status != PaymentStatus.PAID), 2
        )
        util = round((open_ar / c.credit_limit) * 100.0, 1) if c.credit_limit > 0 else 0.0
        if util >= 80 or c.avg_payment_delay_days >= 10:
            rec = f"Tighten credit limit or require 30% upfront deposit (avg delay {c.avg_payment_delay_days}d)"
        elif util <= 50 and c.avg_payment_delay_days <= 3:
            rec = "Healthy payer — eligible for +15% credit line expansion"
        else:
            rec = "Maintain current terms and monitor due dates"
        credit_alerts.append(
            CreditLimitAlert(
                customer_id=c.id,
                customer_name=c.name,
                open_receivables=open_ar,
                credit_limit=c.credit_limit,
                utilization_pct=util,
                avg_payment_delay_days=c.avg_payment_delay_days,
                recommendation=rec,
            )
        )

    tot_in = round(sum(b.expected_inflow for b in cf_buckets), 2)
    tot_out = round(sum(b.expected_outflow for b in cf_buckets), 2)
    return ForecastSummary(
        demand_forecasts=demand_items,
        cash_flow_buckets=cf_buckets,
        credit_alerts=credit_alerts,
        total_expected_inflow_90d=tot_in,
        total_expected_outflow_90d=tot_out,
        net_cash_90d=round(tot_in - tot_out, 2),
    )


async def run_what_if_simulation(db: AsyncSession, payload: WhatIfRequest) -> WhatIfResponse:
    baseline = await compute_forecast(db)
    simulated = await compute_forecast(
        db,
        price_shift_pct=payload.price_shift_pct,
        lead_time_delay_days=payload.lead_time_delay_days,
        demand_surge_pct=payload.demand_surge_pct,
        customer_delay_days=payload.customer_delay_days,
    )
    extra_cost = round(simulated.total_expected_outflow_90d - baseline.total_expected_outflow_90d, 2)
    stockout_skus = [d.sku for d in simulated.demand_forecasts if d.risk_level == "CRITICAL"]
    return WhatIfResponse(
        extra_procurement_cost_90d=extra_cost,
        stockout_risk_skus=stockout_skus,
        projected_net_cash_90d=simulated.net_cash_90d,
        baseline_net_cash_90d=baseline.net_cash_90d,
        cash_delta=round(simulated.net_cash_90d - baseline.net_cash_90d, 2),
        adjusted_forecasts=simulated.demand_forecasts,
    )


# ---------------------------------------------------------------------------
# 4. Continuous Anomaly & Fraud Detection Engine
# ---------------------------------------------------------------------------

async def detect_anomalies(db: AsyncSession) -> AnomalySummary:
    anomalies: list[AnomalyFlag] = []

    invoices = (
        await db.execute(
            select(SupplierInvoice).options(
                selectinload(SupplierInvoice.purchase_order).selectinload(PurchaseOrder.items).selectinload(POItem.item),
                selectinload(SupplierInvoice.purchase_order).selectinload(PurchaseOrder.supplier),
            )
        )
    ).scalars().all()
    pos = (await db.execute(select(PurchaseOrder).options(selectinload(PurchaseOrder.supplier)))).scalars().all()
    batches = (await db.execute(select(StockBatch).options(selectinload(StockBatch.item)))).scalars().all()
    audits = (await db.execute(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(300))).scalars().all()
    customers = (await db.execute(select(Customer).options(selectinload(Customer.invoices)))).scalars().all()

    # A. Price Outlier & 3-Way Match Statistical Risk Scoring
    inv_totals = np.array([i.total_amount for i in invoices], dtype=float) if invoices else np.array([0.0])
    mean_tot = float(np.mean(inv_totals)) if len(inv_totals) else 0.0
    std_tot = float(np.std(inv_totals)) if len(inv_totals) > 1 else 1.0

    for inv in invoices:
        po = inv.purchase_order
        var_pct = (
            abs(inv.subtotal_amount - po.total_amount) / po.total_amount * 100.0
            if (po and po.total_amount > 0)
            else 0.0
        )
        # Live scikit-learn IsolationForest scoring on every AP invoice
        is_ml_outlier, ml_score = score_invoice_anomaly(
            subtotal_amount=inv.subtotal_amount,
            tax_amount=inv.tax_amount,
            variance_pct=var_pct,
            posting_hour=inv.created_at.hour if inv.created_at else 11,
            is_weekend=(inv.created_at.weekday() >= 5) if inv.created_at else False,
            line_count=len(po.items) if (po and po.items) else 1,
        )
        if is_ml_outlier and inv.match_status != InvoiceMatchStatus.DISCREPANCY:
            anomalies.append(
                AnomalyFlag(
                    id=f"ML-ISO-{inv.id}",
                    category="ML_ISOLATION_FOREST",
                    severity="HIGH" if ml_score >= 75 else "MEDIUM",
                    risk_score=ml_score,
                    entity_type="SupplierInvoice",
                    entity_ref=inv.invoice_number,
                    title=f"IsolationForest ML Outlier Detected on {inv.invoice_number}",
                    explanation=f"Trained scikit-learn IsolationForest flagged unusual invoice profile (amount {inv.total_amount:,.2f} DA, TVA ratio {(inv.tax_amount / inv.subtotal_amount * 100.0 if inv.subtotal_amount else 0):.1f}%, variance {var_pct:.1f}%).",
                    recommended_action="Audit invoice line items and posting metadata in /finance before release.",
                    amount_impact=inv.total_amount,
                )
            )
        if inv.match_status == InvoiceMatchStatus.DISCREPANCY:
            diff = round(inv.subtotal_amount - (po.total_amount if po else inv.subtotal_amount), 2)
            z = abs((inv.total_amount - mean_tot) / std_tot) if std_tot > 0 else 0.0
            score = min(99, max(ml_score, int(72 + min(20, z * 8))))
            anomalies.append(
                AnomalyFlag(
                    id=f"INV-DISC-{inv.id}",
                    category="PRICE_OUTLIER",
                    severity="HIGH",
                    risk_score=score,
                    entity_type="SupplierInvoice",
                    entity_ref=inv.invoice_number,
                    title=f"Billing Variance / Price Outlier on {inv.invoice_number}",
                    explanation=f"Invoice subtotal ({inv.subtotal_amount:,.2f} DA) deviates from PO {po.po_number if po else ''} ({po.total_amount if po else 0:,.2f} DA) by {diff:+,.2f} DA.",
                    recommended_action="Hold payment and verify quantity/unit price in /ocr-review before disbursement.",
                    amount_impact=abs(diff),
                )
            )
        elif po and po.items:
            for pi in po.items:
                if pi.item and pi.item.standard_unit_price > 0:
                    drift_pct = ((pi.unit_price - pi.item.standard_unit_price) / pi.item.standard_unit_price) * 100.0
                    if drift_pct > 12.0:
                        anomalies.append(
                            AnomalyFlag(
                                id=f"PRICE-DRIFT-{inv.id}-{pi.item.id}",
                                category="PRICE_OUTLIER",
                                severity="MEDIUM",
                                risk_score=64,
                                entity_type="PurchaseOrder",
                                entity_ref=po.po_number,
                                title=f"Unit Price Drift (+{drift_pct:.1f}%) on {pi.item.sku}",
                                explanation=f"PO unit price ({pi.unit_price:,.2f} DA) is {drift_pct:.1f}% above master baseline ({pi.item.standard_unit_price:,.2f} DA).",
                                recommended_action="Renegotiate supplier tariff or update standard cost baseline.",
                                amount_impact=round((pi.unit_price - pi.item.standard_unit_price) * pi.ordered_quantity, 2),
                            )
                        )

    # B. Split-PO / Approval Threshold Dodging Detection (Multiple POs same supplier within 48h)
    po_by_sup: dict[int, list[PurchaseOrder]] = {}
    for p in pos:
        po_by_sup.setdefault(p.supplier_id, []).append(p)
    for sup_id, sup_pos in po_by_sup.items():
        sup_pos_sorted = sorted(sup_pos, key=lambda x: x.order_date)
        for i in range(len(sup_pos_sorted) - 1):
            p1, p2 = sup_pos_sorted[i], sup_pos_sorted[i + 1]
            if abs((p2.order_date - p1.order_date).days) <= 2:
                combined = round(p1.total_amount + p2.total_amount, 2)
                anomalies.append(
                    AnomalyFlag(
                        id=f"SPLIT-PO-{p1.id}-{p2.id}",
                        category="SPLIT_PO",
                        severity="MEDIUM",
                        risk_score=62,
                        entity_type="PurchaseOrder",
                        entity_ref=f"{p1.po_number} + {p2.po_number}",
                        title=f"Rapid Consecutive POs to {p1.supplier.name if p1.supplier else sup_id}",
                        explanation=f"Two POs issued within 48 hours totaling {combined:,.2f} DA — verify no approval-threshold splitting.",
                        recommended_action="Confirm with Chef de Département whether orders should be consolidated.",
                        amount_impact=combined,
                    )
                )

    # C. Segregation of Duties (SoD) Violation via AuditLog
    po_creators: dict[str, int] = {}
    for a in audits:
        if a.action == "PO_CREATE" and a.entity_id and a.user_id:
            po_creators[a.entity_id] = a.user_id
    for a in audits:
        if a.action in ("INVOICE_APPROVED", "INVOICE_PAID") and a.user_id and a.entity_id:
            # Find matching invoice's PO number
            inv_match = next((x for x in invoices if x.invoice_number == a.entity_id), None)
            if inv_match and inv_match.purchase_order:
                po_num = inv_match.purchase_order.po_number
                if po_creators.get(po_num) == a.user_id and a.actor_role != "ADMIN":
                    anomalies.append(
                        AnomalyFlag(
                            id=f"SOD-{a.id}",
                            category="SOD_VIOLATION",
                            severity="HIGH",
                            risk_score=88,
                            entity_type="AuditLog",
                            entity_ref=inv_match.invoice_number,
                            title=f"Segregation of Duties Conflict ({a.actor_name})",
                            explanation=f"Same user created {po_num} and approved/paid {inv_match.invoice_number}.",
                            recommended_action="Require independent Finance / Chef de Département sign-off.",
                            amount_impact=inv_match.total_amount,
                        )
                    )

    # D. Quality Drift / Quarantine Exposure
    for b in batches:
        if b.conformity_status == ConformityStatus.BLOCKED:
            val = round(b.quantity * (b.item.standard_unit_price if b.item else 0.0), 2)
            anomalies.append(
                AnomalyFlag(
                    id=f"QA-BLOCK-{b.id}",
                    category="QUALITY_DRIFT",
                    severity="HIGH",
                    risk_score=82,
                    entity_type="StockBatch",
                    entity_ref=b.lot_number,
                    title=f"Quarantined Quality Outlier ({b.lot_number})",
                    explanation=b.block_reason or "Batch failed COA quality specification thresholds.",
                    recommended_action="Resolve disposition in /inventory and keep linked invoice ON_HOLD.",
                    amount_impact=val,
                )
            )

    # E. Customer Credit Over-Exposure
    for c in customers:
        open_ar = sum(i.total_amount for i in c.invoices if i.payment_status != PaymentStatus.PAID)
        util = (open_ar / c.credit_limit * 100.0) if c.credit_limit > 0 else 0.0
        if util >= 85.0 or c.avg_payment_delay_days >= 12:
            anomalies.append(
                AnomalyFlag(
                    id=f"AR-CREDIT-{c.id}",
                    category="CREDIT_RISK",
                    severity="MEDIUM" if util < 100 else "HIGH",
                    risk_score=74 if util < 100 else 91,
                    entity_type="Customer",
                    entity_ref=c.code,
                    title=f"AR Credit Exposure & Late Payment Habit ({c.name})",
                    explanation=f"Credit utilization is {util:.1f}% ({open_ar:,.2f} / {c.credit_limit:,.2f} DA) with average payment delay of {c.avg_payment_delay_days} days.",
                    recommended_action="Review credit limit before releasing new shipments.",
                    amount_impact=round(open_ar, 2),
                )
            )

    anomalies.sort(key=lambda x: -x.risk_score)
    high_c = sum(1 for a in anomalies if a.severity == "HIGH")
    med_c = sum(1 for a in anomalies if a.severity == "MEDIUM")
    low_c = sum(1 for a in anomalies if a.severity == "LOW")
    overall_idx = min(100, int(np.mean([a.risk_score for a in anomalies]))) if anomalies else 8

    return AnomalySummary(
        overall_risk_index=overall_idx,
        high_risk_count=high_c,
        medium_risk_count=med_c,
        low_risk_count=low_c,
        anomalies=anomalies,
        model_notes="Live scikit-learn ML ensemble (IsolationForest + GradientBoostingRegressor + RandomForestRegressor) combined with Segregation of Duties (SoD), Split-PO heuristics, COA quality drift, and AR credit utilization.",
    )


# ---------------------------------------------------------------------------
# 5. Algerian SCF 408 (Factures Non Parvenues / GRNI) Month-End Draft Accruals
# ---------------------------------------------------------------------------

async def preview_scf_408_accruals(db: AsyncSession) -> list[DraftAccrualRead]:
    """
    Identify received goods on Purchase Orders that do not yet have a MATCHED supplier invoice
    (GRNI / Factures Non Parvenues) and compute balanced Algerian SCF 408 draft accrual entries.
    """
    pos = (
        await db.execute(
            select(PurchaseOrder)
            .options(
                selectinload(PurchaseOrder.supplier),
                selectinload(PurchaseOrder.items).selectinload(POItem.item),
                selectinload(PurchaseOrder.invoices),
            )
            .order_by(desc(PurchaseOrder.order_date))
        )
    ).scalars().all()

    posted_refs = set(
        (
            await db.execute(
                select(JournalEntry.entry_ref).where(JournalEntry.source_type == "ACCRUAL_408")
            )
        )
        .scalars()
        .all()
    )

    drafts: list[DraftAccrualRead] = []
    for po in pos:
        received_ht = round(sum(pi.received_quantity * pi.unit_price for pi in po.items), 2)
        if received_ht <= 0:
            continue
        matched_invoiced_ht = round(
            sum(
                inv.subtotal_amount
                for inv in (po.invoices or [])
                if inv.match_status == InvoiceMatchStatus.MATCHED
            ),
            2,
        )
        accrual_ht = round(max(0.0, received_ht - matched_invoiced_ht), 2)
        if accrual_ht < 1.0:
            continue

        tva = round(accrual_ht * 0.19, 2)
        ttc = round(accrual_ht + tva, 2)
        primary_cat = (
            po.items[0].item.category if (po.items and po.items[0].item) else ItemCategory.RAW_MATERIAL
        )
        _, scf_label = SCF_EXPENSE_MAP.get(primary_cat, ("601", "601 — Achats de matières premières"))
        ref = f"JE-FNP-408-{po.po_number}"

        drafts.append(
            DraftAccrualRead(
                po_id=po.id,
                po_number=po.po_number,
                supplier_name=po.supplier.name if po.supplier else "Fournisseur",
                received_ht=received_ht,
                invoiced_ht=matched_invoiced_ht,
                accrual_ht=accrual_ht,
                tva_44586=tva,
                total_408_ttc=ttc,
                scf_expense_account=scf_label,
                already_posted=(ref in posted_refs),
            )
        )
    return drafts


async def post_scf_408_accruals(
    db: AsyncSession,
    po_ids: Optional[list[int]] = None,
) -> PostAccrualsResponse:
    """Post balanced Algerian SCF 408 (Factures Non Parvenues) journal rows for pending uninvoiced receipts."""
    drafts = await preview_scf_408_accruals(db)
    target_set = set(po_ids) if po_ids else None
    today = date.today()
    posted_refs: list[str] = []
    total_ttc = 0.0

    for d in drafts:
        if d.already_posted:
            continue
        if target_set is not None and d.po_id not in target_set:
            continue
        ref = f"JE-FNP-408-{d.po_number}"
        rows = [
            JournalEntry(
                entry_ref=ref,
                entry_date=today,
                source_type="ACCRUAL_408",
                source_id=d.po_id,
                scf_account=d.scf_expense_account,
                description=f"Provision FNP (marchandise reçue sans facture) — {d.po_number}",
                debit_amount=d.accrual_ht,
                credit_amount=0.0,
            ),
            JournalEntry(
                entry_ref=ref,
                entry_date=today,
                source_type="ACCRUAL_408",
                source_id=d.po_id,
                scf_account="44586 — TVA sur factures non parvenues (19%)",
                description=f"TVA FNP 19% — {d.po_number}",
                debit_amount=d.tva_44586,
                credit_amount=0.0,
            ),
            JournalEntry(
                entry_ref=ref,
                entry_date=today,
                source_type="ACCRUAL_408",
                source_id=d.po_id,
                scf_account="408 — Fournisseurs, factures non parvenues",
                description=f"{d.supplier_name} — Clôture FNP {d.po_number}",
                debit_amount=0.0,
                credit_amount=d.total_408_ttc,
            ),
        ]
        db.add_all(rows)
        posted_refs.append(ref)
        total_ttc = round(total_ttc + d.total_408_ttc, 2)

    if posted_refs:
        await db.flush()

    return PostAccrualsResponse(
        posted_count=len(posted_refs),
        posted_refs=posted_refs,
        total_accrued_ttc=total_ttc,
    )
