"""
Automated Decision Rules Engine (`services/rules_engine.py`).

Implements database-driven, industry-agnostic management rules (règles de gestion):
1. OCR Confidence Gate
2. Quality Gate Rule (COA metrics vs. Item & extensible QualitySpec thresholds)
   -> Out-of-spec batches automatically get conformity_status = BLOCKED and route to BLOCKING_ZONE.
3. 3-Way Matching Rule (PO vs. Delivery Note vs. Invoice within configurable tolerance, default ±2%)
   -> Conforming & matched deliveries stock into MAIN warehouse with FEFO expiry and create APPROVED invoices.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.services.ai_intelligence import post_ap_journal_entries
from app.models import (
    AuditLog,
    ConformityStatus,
    InvoiceMatchStatus,
    Item,
    LabResult,
    OCRDocType,
    OCRDocument,
    OCRStatus,
    POItem,
    POStatus,
    PaymentStatus,
    PurchaseOrder,
    QualitySpec,
    StockBatch,
    StockTransfer,
    Supplier,
    SupplierInvoice,
    SystemRule,
    TransferReason,
    Warehouse,
    WarehouseType,
)


@dataclass
class RuleConfig:
    qty_tolerance_pct: float = settings.DEFAULT_QTY_TOLERANCE_PCT
    price_tolerance_pct: float = settings.DEFAULT_PRICE_TOLERANCE_PCT
    ocr_confidence_threshold: float = settings.DEFAULT_OCR_CONFIDENCE_THRESHOLD
    auto_post_conforming_stock: bool = True
    auto_approve_matched_invoice: bool = True


@dataclass
class QualityCheckOutcome:
    passed: bool = True
    violations: list[dict[str, Any]] = field(default_factory=list)
    measurements: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class ThreeWayMatchOutcome:
    passed: bool = True
    qty_variance_pct: float = 0.0
    price_variance_pct: float = 0.0
    discrepancies: list[dict[str, Any]] = field(default_factory=list)


class DecisionRulesEngine:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def load_rules(self) -> RuleConfig:
        result = await self.db.execute(select(SystemRule).where(SystemRule.is_active == True))  # noqa: E712
        rows = result.scalars().all()
        cfg = RuleConfig()
        for r in rows:
            try:
                if r.rule_key == "qty_tolerance_pct":
                    cfg.qty_tolerance_pct = float(r.value)
                elif r.rule_key == "price_tolerance_pct":
                    cfg.price_tolerance_pct = float(r.value)
                elif r.rule_key == "ocr_confidence_threshold":
                    cfg.ocr_confidence_threshold = float(r.value)
                elif r.rule_key == "auto_post_conforming_stock":
                    cfg.auto_post_conforming_stock = r.value.lower() in ("true", "1", "yes")
                elif r.rule_key == "auto_approve_matched_invoice":
                    cfg.auto_approve_matched_invoice = r.value.lower() in ("true", "1", "yes")
            except ValueError:
                continue
        return cfg

    async def _get_warehouse(self, wh_type: WarehouseType) -> Warehouse:
        res = await self.db.execute(
            select(Warehouse).where(Warehouse.warehouse_type == wh_type, Warehouse.is_active == True)  # noqa: E712
        )
        wh = res.scalars().first()
        if wh is None:
            # Auto-provision default warehouse if missing
            wh = Warehouse(
                code=f"WH-{wh_type.value}",
                name=f"{wh_type.value.replace('_', ' ').title()} Warehouse",
                warehouse_type=wh_type,
                location="Default Zone",
            )
            self.db.add(wh)
            await self.db.flush()
        return wh

    async def _resolve_po(self, doc: OCRDocument) -> Optional[PurchaseOrder]:
        po_id = doc.po_id
        po_number = (doc.extracted_json or {}).get("po_number")
        stmt = select(PurchaseOrder).options(
            selectinload(PurchaseOrder.items).selectinload(POItem.item).selectinload(Item.quality_specs),
            selectinload(PurchaseOrder.supplier),
            selectinload(PurchaseOrder.ocr_documents),
            selectinload(PurchaseOrder.invoices),
        )
        if po_id:
            res = await self.db.execute(stmt.where(PurchaseOrder.id == po_id))
            po = res.scalars().first()
            if po:
                return po
        if po_number:
            res = await self.db.execute(stmt.where(PurchaseOrder.po_number == po_number))
            po = res.scalars().first()
            if po:
                doc.po_id = po.id
                return po
        return None

    async def _resolve_item(self, line: dict[str, Any], po: Optional[PurchaseOrder]) -> Optional[Item]:
        if line.get("item_id"):
            res = await self.db.execute(
                select(Item).options(selectinload(Item.quality_specs)).where(Item.id == int(line["item_id"]))
            )
            item = res.scalars().first()
            if item:
                return item
        if line.get("sku"):
            res = await self.db.execute(
                select(Item).options(selectinload(Item.quality_specs)).where(Item.sku == str(line["sku"]))
            )
            item = res.scalars().first()
            if item:
                return item
        if po and po.items:
            return po.items[0].item
        return None

    def evaluate_quality_gate(self, item: Item, coa_metrics: dict[str, Any]) -> QualityCheckOutcome:
        """
        Compare extracted COA parameters against both built-in columns on `items`
        (min_brix, max_brix, min_ph, max_ph, max_moisture) and extensible `quality_specs`.
        """
        outcome = QualityCheckOutcome(passed=True)
        if not coa_metrics:
            return outcome

        normalized_metrics = {k.lower().strip(): v for k, v in coa_metrics.items() if v is not None}

        # Build unified threshold map: param -> (min, max)
        thresholds: dict[str, tuple[Optional[float], Optional[float]]] = {}
        if item.min_brix is not None or item.max_brix is not None:
            thresholds["brix"] = (item.min_brix, item.max_brix)
        if item.min_ph is not None or item.max_ph is not None:
            thresholds["ph"] = (item.min_ph, item.max_ph)
        if item.max_moisture is not None:
            thresholds["moisture"] = (0.0, item.max_moisture)

        for spec in item.quality_specs or []:
            thresholds[spec.parameter_name.lower().strip()] = (spec.min_value, spec.max_value)

        for param, raw_val in normalized_metrics.items():
            try:
                val = float(raw_val)
            except (TypeError, ValueError):
                continue

            min_v, max_v = thresholds.get(param, (None, None))
            within = True
            if min_v is not None and val < min_v:
                within = False
            if max_v is not None and val > max_v:
                within = False

            entry = {
                "parameter": param,
                "measured": val,
                "min": min_v,
                "max": max_v,
                "is_within_spec": within,
            }
            outcome.measurements.append(entry)
            if not within:
                outcome.passed = False
                outcome.violations.append(entry)

        return outcome

    def evaluate_three_way_match(
        self,
        po: PurchaseOrder,
        extracted: dict[str, Any],
        doc_type: OCRDocType,
        rules: RuleConfig,
    ) -> ThreeWayMatchOutcome:
        """
        Perform 3-way matching between:
        1. Purchase Order (ordered qty & unit price)
        2. Delivery Note (received qty, if already uploaded or current doc)
        3. Supplier Invoice (invoiced qty, unit price, and total)
        """
        outcome = ThreeWayMatchOutcome(passed=True)
        po_items_by_sku = {pi.item.sku: pi for pi in po.items if pi.item}
        po_items_by_id = {pi.item_id: pi for pi in po.items}

        extracted_lines = extracted.get("line_items") or []
        max_qty_var = 0.0
        max_price_var = 0.0

        for line in extracted_lines:
            pi = None
            if line.get("item_id") in po_items_by_id:
                pi = po_items_by_id[line["item_id"]]
            elif line.get("sku") in po_items_by_sku:
                pi = po_items_by_sku[line["sku"]]
            elif po.items:
                pi = po.items[0]

            if not pi:
                continue

            doc_qty = float(line.get("quantity", 0.0))
            doc_price = float(line.get("unit_price", pi.unit_price))

            # Compare against PO ordered quantity (allow partial deliveries <= ordered_quantity on Delivery Note;
            # flag over-delivery > tolerance or invoice variance > tolerance)
            reference_qty = (
                pi.received_quantity
                if (doc_type == OCRDocType.INVOICE and pi.received_quantity > 0)
                else pi.ordered_quantity
            )
            if reference_qty > 0:
                if doc_type == OCRDocType.DELIVERY_NOTE:
                    # Partial delivery is valid when cumulative (already received + current) <= ordered * (1 + tol)
                    projected_qty = pi.received_quantity + doc_qty if pi.received_quantity < pi.ordered_quantity else doc_qty
                    over_pct = round(max(0.0, (projected_qty - pi.ordered_quantity) / pi.ordered_quantity * 100.0), 2)
                    max_qty_var = max(max_qty_var, over_pct)
                    if over_pct > rules.qty_tolerance_pct:
                        outcome.passed = False
                        outcome.discrepancies.append(
                            {
                                "field": "quantity",
                                "sku": line.get("sku") or (pi.item.sku if pi.item else "UNKNOWN"),
                                "expected": pi.ordered_quantity,
                                "actual": projected_qty,
                                "variance_pct": over_pct,
                                "tolerance_pct": rules.qty_tolerance_pct,
                                "message": f"Cumulative delivered qty ({projected_qty}) exceeds PO ordered qty ({pi.ordered_quantity}) by {over_pct}% (> ±{rules.qty_tolerance_pct}%)",
                            }
                        )
                else:
                    qty_var_pct = round(abs(doc_qty - reference_qty) / reference_qty * 100.0, 2)
                    max_qty_var = max(max_qty_var, qty_var_pct)
                    if qty_var_pct > rules.qty_tolerance_pct:
                        outcome.passed = False
                        outcome.discrepancies.append(
                            {
                                "field": "quantity",
                                "sku": line.get("sku") or (pi.item.sku if pi.item else "UNKNOWN"),
                                "expected": reference_qty,
                                "actual": doc_qty,
                                "variance_pct": qty_var_pct,
                                "tolerance_pct": rules.qty_tolerance_pct,
                                "message": f"Quantity variance {qty_var_pct}% exceeds ±{rules.qty_tolerance_pct}% tolerance",
                            }
                        )

            if doc_type == OCRDocType.INVOICE and pi.unit_price > 0:
                price_var_pct = round(abs(doc_price - pi.unit_price) / pi.unit_price * 100.0, 2)
                max_price_var = max(max_price_var, price_var_pct)
                if price_var_pct > rules.price_tolerance_pct:
                    outcome.passed = False
                    outcome.discrepancies.append(
                        {
                            "field": "unit_price",
                            "sku": line.get("sku") or (pi.item.sku if pi.item else "UNKNOWN"),
                            "expected": pi.unit_price,
                            "actual": doc_price,
                            "variance_pct": price_var_pct,
                            "tolerance_pct": rules.price_tolerance_pct,
                            "message": f"Unit price variance {price_var_pct}% exceeds ±{rules.price_tolerance_pct}% tolerance",
                        }
                    )

        # Also validate invoice subtotal against PO total if invoicing
        if doc_type == OCRDocType.INVOICE and po.total_amount > 0:
            doc_subtotal = float(extracted.get("subtotal_amount", 0.0))
            if doc_subtotal > 0:
                total_var_pct = round(abs(doc_subtotal - po.total_amount) / po.total_amount * 100.0, 2)
                max_price_var = max(max_price_var, total_var_pct)
                if total_var_pct > rules.price_tolerance_pct and not any(
                    d["field"] == "subtotal_amount" for d in outcome.discrepancies
                ):
                    outcome.passed = False
                    outcome.discrepancies.append(
                        {
                            "field": "subtotal_amount",
                            "expected": po.total_amount,
                            "actual": doc_subtotal,
                            "variance_pct": total_var_pct,
                            "tolerance_pct": rules.price_tolerance_pct,
                            "message": f"Invoice subtotal variance {total_var_pct}% exceeds ±{rules.price_tolerance_pct}% tolerance",
                        }
                    )

        outcome.qty_variance_pct = max_qty_var
        outcome.price_variance_pct = max_price_var
        return outcome

    async def process_document(
        self,
        doc: OCRDocument,
        is_hitl_approved: bool = False,
        force_override_discrepancy: bool = False,
    ) -> dict[str, Any]:
        """
        Execute the full Decision Rules Engine pipeline on an OCRDocument:
        - Checks confidence threshold
        - Evaluates Quality Gate (COA) -> routes non-conforming lots to BLOCKING_ZONE
        - Evaluates 3-Way Match (PO vs. DN vs. Invoice) -> stocks MAIN warehouse & posts Finance invoice
        """
        rules = await self.load_rules()
        extracted = doc.extracted_json or {}
        po = await self._resolve_po(doc)

        evaluation: dict[str, Any] = {
            "evaluated_at": datetime.utcnow().isoformat(),
            "rules_applied": {
                "qty_tolerance_pct": rules.qty_tolerance_pct,
                "price_tolerance_pct": rules.price_tolerance_pct,
                "ocr_confidence_threshold": rules.ocr_confidence_threshold,
            },
            "confidence_ok": doc.confidence_score >= rules.ocr_confidence_threshold or is_hitl_approved,
            "quality_gate": {"evaluated": False, "passed": True, "violations": [], "measurements": []},
            "three_way_match": {"evaluated": False, "passed": True, "qty_variance_pct": 0.0, "price_variance_pct": 0.0, "discrepancies": []},
            "actions_taken": [],
            "routing_decision": "PENDING",
        }

        # Step 1: Confidence gate (unless human already verified)
        if not evaluation["confidence_ok"]:
            doc.status = OCRStatus.NEEDS_REVIEW
            evaluation["routing_decision"] = "NEEDS_HUMAN_REVIEW_LOW_CONFIDENCE"
            evaluation["actions_taken"].append(
                f"Flagged for HITL review: OCR confidence {doc.confidence_score:.0%} < {rules.ocr_confidence_threshold:.0%}"
            )
            doc.rule_evaluation_json = evaluation
            doc.processed_at = datetime.utcnow()
            await self.db.flush()
            return evaluation

        # Step 1.5: OCR-Automated Purchase Order (Bon d'Achat) Creation — Zero Manual Typing!
        if doc.doc_type == OCRDocType.PURCHASE_ORDER:
            po_num = str(extracted.get("po_number") or extracted.get("document_number") or f"PO-OCR-{doc.id}")
            existing_po = (
                await self.db.execute(
                    select(PurchaseOrder)
                    .options(selectinload(PurchaseOrder.items))
                    .where(PurchaseOrder.po_number == po_num)
                )
            ).scalars().first()

            if existing_po:
                doc.po_id = existing_po.id
                created_po = existing_po
                action_verb = "Linked to existing"
            else:
                sup_name = str(extracted.get("supplier_name") or "Scanned Supplier").strip()
                sup = (
                    await self.db.execute(select(Supplier).where(Supplier.name.ilike(f"%{sup_name[:20]}%")))
                ).scalars().first()
                if not sup:
                    sup = Supplier(
                        code=f"SUP-OCR-{doc.id}",
                        name=sup_name,
                        country="Algeria",
                        payment_terms_days=30,
                    )
                    self.db.add(sup)
                    await self.db.flush()

                po_lines_data = extracted.get("line_items") or []
                created_po = PurchaseOrder(
                    po_number=po_num,
                    supplier_id=sup.id,
                    order_date=date.today(),
                    expected_delivery_date=date.today() + timedelta(days=5),
                    currency=str(extracted.get("currency") or "DZD"),
                    total_amount=0.0,
                    status=POStatus.ISSUED,
                    notes=f"Auto-created from scanned Bon d'Achat (OCR Doc #{doc.id})",
                )
                self.db.add(created_po)
                await self.db.flush()

                running_total = 0.0
                for li in po_lines_data:
                    item_obj = await self._resolve_item(li, None)
                    if not item_obj:
                        item_obj = (await self.db.execute(select(Item).order_by(Item.id))).scalars().first()
                    if not item_obj:
                        continue
                    qty_val = float(li.get("quantity", 1.0)) or 1.0
                    price_val = float(li.get("unit_price", item_obj.standard_unit_price)) or item_obj.standard_unit_price
                    self.db.add(
                        POItem(
                            po_id=created_po.id,
                            item_id=item_obj.id,
                            ordered_quantity=qty_val,
                            received_quantity=0.0,
                            unit_price=price_val,
                        )
                    )
                    running_total += qty_val * price_val

                created_po.total_amount = round(
                    running_total or float(extracted.get("subtotal_amount", 0.0)), 2
                )
                doc.po_id = created_po.id
                action_verb = "Auto-created"
                self.db.add(
                    AuditLog(
                        actor_name="RULES_ENGINE",
                        actor_role="SYSTEM",
                        department="Procurement & Dock",
                        action="PO_AUTO_CREATE_OCR",
                        entity_type="PurchaseOrder",
                        entity_id=created_po.po_number,
                        summary=f"Auto-created Purchase Order {created_po.po_number} ({created_po.total_amount} {created_po.currency}) from scanned Bon d'Achat",
                        details={"ocr_document_id": doc.id, "supplier": sup.name},
                    )
                )

            doc.status = OCRStatus.APPROVED
            evaluation["po_id"] = created_po.id
            evaluation["po_number"] = created_po.po_number
            evaluation["routing_decision"] = "PO_AUTO_CREATED_FROM_SCAN"
            evaluation["actions_taken"].append(
                f"{action_verb} Purchase Order {created_po.po_number} ({created_po.total_amount:,.2f} {created_po.currency}) — zero manual typing!"
            )
            doc.rule_evaluation_json = evaluation
            doc.processed_at = datetime.utcnow()
            await self.db.flush()
            return evaluation

        # Step 2: Quality Gate Rule (COA metrics check)
        coa_metrics = extracted.get("coa_metrics") or {}
        extracted_lines = extracted.get("line_items") or []
        primary_line = extracted_lines[0] if extracted_lines else {}
        primary_item = await self._resolve_item(primary_line, po)

        quality_failed = False
        quality_outcome = QualityCheckOutcome(passed=True)
        if primary_item and (doc.doc_type == OCRDocType.COA or bool(coa_metrics)):
            quality_outcome = self.evaluate_quality_gate(primary_item, coa_metrics)
            evaluation["quality_gate"] = {
                "evaluated": True,
                "item_sku": primary_item.sku,
                "passed": quality_outcome.passed,
                "violations": quality_outcome.violations,
                "measurements": quality_outcome.measurements,
            }
            quality_failed = not quality_outcome.passed

        # Step 3: 3-Way Match Rule + Duplicate / Over-Invoicing Guard
        match_outcome = ThreeWayMatchOutcome(passed=True)
        if po and doc.doc_type in (OCRDocType.DELIVERY_NOTE, OCRDocType.INVOICE):
            match_outcome = self.evaluate_three_way_match(po, extracted, doc.doc_type, rules)

            # Duplicate Invoice Number & Cumulative Over-Invoicing Check (Gap #4)
            if doc.doc_type == OCRDocType.INVOICE:
                inv_num = str(extracted.get("document_number") or f"INV-{doc.id}")
                dup_res = await self.db.execute(
                    select(SupplierInvoice).where(
                        SupplierInvoice.invoice_number == inv_num,
                        SupplierInvoice.ocr_document_id != doc.id,
                    )
                )
                if dup_res.scalars().first() is not None:
                    match_outcome.passed = False
                    match_outcome.discrepancies.append(
                        {
                            "field": "invoice_number",
                            "expected": 0,
                            "actual": 1,
                            "variance_pct": 100.0,
                            "message": f"Duplicate supplier invoice number '{inv_num}' already exists in Finance",
                        }
                    )
                else:
                    # Check cumulative billed subtotal across OTHER invoices on this PO
                    other_invs = (
                        await self.db.execute(
                            select(SupplierInvoice).where(
                                SupplierInvoice.po_id == po.id,
                                SupplierInvoice.ocr_document_id != doc.id,
                            )
                        )
                    ).scalars().all()
                    already_billed = sum(i.subtotal_amount for i in other_invs)
                    cur_sub = float(extracted.get("subtotal_amount", 0.0))
                    if already_billed > 0 and po.total_amount > 0:
                        cum_total = round(already_billed + cur_sub, 2)
                        over_pct = round(max(0.0, (cum_total - po.total_amount) / po.total_amount * 100.0), 2)
                        if over_pct > rules.price_tolerance_pct:
                            match_outcome.passed = False
                            match_outcome.discrepancies.append(
                                {
                                    "field": "cumulative_invoice_amount",
                                    "expected": po.total_amount,
                                    "actual": cum_total,
                                    "variance_pct": over_pct,
                                    "message": f"Cumulative PO billing ({cum_total}) exceeds PO total ({po.total_amount}) by {over_pct}%",
                                }
                            )

            evaluation["three_way_match"] = {
                "evaluated": True,
                "po_number": po.po_number,
                "passed": match_outcome.passed or force_override_discrepancy,
                "qty_variance_pct": match_outcome.qty_variance_pct,
                "price_variance_pct": match_outcome.price_variance_pct,
                "discrepancies": match_outcome.discrepancies,
            }

        # Step 4: Execute Automated Routing & ERP Postings
        lot_number = extracted.get("lot_number") or f"LOT-{date.today().strftime('%Y%m%d')}-{doc.id}"
        expiry_raw = extracted.get("expiry_date")
        try:
            expiry_date = date.fromisoformat(str(expiry_raw)) if expiry_raw else date.today() + timedelta(
                days=primary_item.shelf_life_days if primary_item else 180
            )
        except ValueError:
            expiry_date = date.today() + timedelta(days=primary_item.shelf_life_days if primary_item else 180)

        qty = float(primary_line.get("quantity", 0.0))
        if qty <= 0 and po and po.items:
            qty = po.items[0].ordered_quantity

        # CASE A: Quality Gate Failed -> Auto-block batch & route to BLOCKING_ZONE
        if quality_failed and primary_item:
            blocking_wh = await self._get_warehouse(WarehouseType.BLOCKING_ZONE)
            violation_summary = "; ".join(
                f"{v['parameter'].upper()}={v['measured']} (spec: {v['min']}..{v['max']})"
                for v in quality_outcome.violations
            )
            batch = await self._upsert_stock_batch(
                lot_number=lot_number,
                item_id=primary_item.id,
                warehouse_id=blocking_wh.id,
                po_id=po.id if po else None,
                ocr_document_id=doc.id,
                quantity=qty or 1.0,
                expiry_date=expiry_date,
                conformity_status=ConformityStatus.BLOCKED,
                block_reason=f"COA Quality Gate Violation: {violation_summary}",
            )
            self.db.add(
                StockTransfer(
                    batch_id=batch.id,
                    from_warehouse_id=None,
                    to_warehouse_id=blocking_wh.id,
                    quantity=batch.quantity,
                    reason=TransferReason.QUALITY_BLOCK,
                    performed_by="RULES_ENGINE" if not is_hitl_approved else (doc.reviewed_by or "QA Operator"),
                    notes=f"Auto-routed to Blocking Zone: {violation_summary}",
                )
            )
            await self._record_lab_results(doc.id, batch.id, primary_item.id, quality_outcome.measurements)

            if po:
                po.status = POStatus.DISCREPANCY

            doc.status = OCRStatus.APPROVED if is_hitl_approved else OCRStatus.NEEDS_REVIEW
            evaluation["routing_decision"] = "BLOCKED_IN_QUARANTINE_ZONE"
            evaluation["batch_id"] = batch.id
            evaluation["actions_taken"].append(
                f"Created BLOCKED batch {batch.lot_number} ({batch.quantity} {primary_item.unit_of_measure}) in {blocking_wh.name}"
            )
            evaluation["actions_taken"].append(f"Logged StockTransfer -> {blocking_wh.code} (QUALITY_BLOCK)")
            self.db.add(
                AuditLog(
                    actor_name="RULES_ENGINE",
                    actor_role="SYSTEM",
                    department="Automation",
                    action="QUALITY_GATE_BLOCK",
                    entity_type="StockBatch",
                    entity_id=batch.lot_number,
                    summary=f"Auto-quarantined {batch.lot_number} into {blocking_wh.code}: {violation_summary}",
                    details={"ocr_document_id": doc.id, "violations": quality_outcome.violations},
                )
            )

        # CASE B: 3-Way Match Failed (and not overridden) -> Hold & Flag for HITL Review
        elif not match_outcome.passed and not force_override_discrepancy:
            if doc.doc_type == OCRDocType.INVOICE and po:
                inv = await self._upsert_invoice(
                    po=po,
                    doc=doc,
                    extracted=extracted,
                    match_status=InvoiceMatchStatus.DISCREPANCY,
                    payment_status=PaymentStatus.ON_HOLD,
                    discrepancy_details={"discrepancies": match_outcome.discrepancies},
                )
                evaluation["invoice_id"] = inv.id
                evaluation["actions_taken"].append(
                    f"Created SupplierInvoice {inv.invoice_number} with status DISCREPANCY / ON_HOLD"
                )
            if po:
                po.status = POStatus.DISCREPANCY
            doc.status = OCRStatus.NEEDS_REVIEW
            evaluation["routing_decision"] = "NEEDS_HUMAN_REVIEW_DISCREPANCY"
            evaluation["actions_taken"].append("Flagged document for HITL verification due to 3-way match discrepancy")

        # CASE C: Conforming & Matched -> Stock MAIN warehouse (FEFO, Multi-Line & Partial Delivery) & Approve Invoice
        else:
            main_wh = await self._get_warehouse(WarehouseType.MAIN)

            # Stock movement for Delivery Note or Conforming COA (supports multi-line POs & partial deliveries!)
            if doc.doc_type in (OCRDocType.DELIVERY_NOTE, OCRDocType.COA) and rules.auto_post_conforming_stock:
                lines_to_stock = extracted_lines if extracted_lines else ([primary_line] if primary_item else [])
                created_batch_ids: list[int] = []
                for idx, line in enumerate(lines_to_stock):
                    line_item = await self._resolve_item(line, po)
                    if not line_item:
                        continue
                    line_qty = float(line.get("quantity", 0.0))
                    if line_qty <= 0 and po:
                        match_pi = next((pi for pi in po.items if pi.item_id == line_item.id), None)
                        line_qty = match_pi.ordered_quantity if match_pi else 1.0
                    line_lot = (
                        line.get("lot_number")
                        or (lot_number if idx == 0 else f"{lot_number}-{idx + 1}")
                    )
                    line_exp_raw = line.get("expiry_date") or expiry_raw
                    try:
                        line_exp = date.fromisoformat(str(line_exp_raw)) if line_exp_raw else date.today() + timedelta(
                            days=line_item.shelf_life_days
                        )
                    except ValueError:
                        line_exp = date.today() + timedelta(days=line_item.shelf_life_days)

                    # Check if this exact OCR doc already stocked this lot (avoid double-counting on HITL re-run)
                    existing_for_doc = (
                        await self.db.execute(
                            select(StockBatch).where(
                                StockBatch.ocr_document_id == doc.id,
                                StockBatch.item_id == line_item.id,
                            )
                        )
                    ).scalars().first()
                    prev_doc_qty = existing_for_doc.quantity if existing_for_doc else 0.0

                    batch = await self._upsert_stock_batch(
                        lot_number=line_lot,
                        item_id=line_item.id,
                        warehouse_id=main_wh.id,
                        po_id=po.id if po else None,
                        ocr_document_id=doc.id,
                        quantity=line_qty or 1.0,
                        expiry_date=line_exp,
                        conformity_status=ConformityStatus.CONFORMING,
                        block_reason=None,
                    )
                    created_batch_ids.append(batch.id)
                    self.db.add(
                        StockTransfer(
                            batch_id=batch.id,
                            from_warehouse_id=None,
                            to_warehouse_id=main_wh.id,
                            quantity=batch.quantity,
                            reason=TransferReason.RECEIPT,
                            performed_by="RULES_ENGINE" if not is_hitl_approved else (doc.reviewed_by or "Operator"),
                            notes=f"Auto-stocked conforming lot {batch.lot_number} (FEFO exp: {line_exp.isoformat()})",
                        )
                    )
                    if idx == 0 and quality_outcome.measurements:
                        await self._record_lab_results(doc.id, batch.id, line_item.id, quality_outcome.measurements)

                    # Cumulative partial delivery update on POItem
                    if po:
                        for pi in po.items:
                            if pi.item_id == line_item.id:
                                delta = max(0.0, (line_qty or 0.0) - prev_doc_qty)
                                pi.received_quantity = round(pi.received_quantity + delta, 2)

                    evaluation["actions_taken"].append(
                        f"Stocked CONFORMING batch {batch.lot_number} ({batch.quantity} {line_item.unit_of_measure}) in {main_wh.name} (FEFO exp: {line_exp.isoformat()})"
                    )

                if created_batch_ids:
                    evaluation["batch_id"] = created_batch_ids[0]
                    evaluation["batch_ids"] = created_batch_ids

                if po and po.items:
                    all_fulfilled = all(pi.received_quantity >= pi.ordered_quantity * 0.98 for pi in po.items)
                    any_received = any(pi.received_quantity > 0 for pi in po.items)
                    if all_fulfilled:
                        po.status = POStatus.RECEIVED
                    elif any_received:
                        po.status = POStatus.PARTIALLY_RECEIVED

            # Finance invoice posting for INVOICE documents
            if doc.doc_type == OCRDocType.INVOICE and po:
                # Check if PO has any currently blocked batches before auto-approving
                blocked_res = await self.db.execute(
                    select(StockBatch).where(
                        StockBatch.po_id == po.id,
                        StockBatch.conformity_status == ConformityStatus.BLOCKED,
                    )
                )
                has_blocked = blocked_res.scalars().first() is not None

                pay_status = (
                    PaymentStatus.ON_HOLD
                    if has_blocked
                    else (PaymentStatus.APPROVED if rules.auto_approve_matched_invoice else PaymentStatus.PENDING)
                )
                inv = await self._upsert_invoice(
                    po=po,
                    doc=doc,
                    extracted=extracted,
                    match_status=InvoiceMatchStatus.MATCHED,
                    payment_status=pay_status,
                    discrepancy_details={"note": "Held pending blocked batch resolution"} if has_blocked else None,
                )
                evaluation["invoice_id"] = inv.id
                evaluation["actions_taken"].append(
                    f"Posted SupplierInvoice {inv.invoice_number} (MATCHED / {pay_status.value})"
                )
                if not has_blocked and po.status == POStatus.RECEIVED:
                    po.status = POStatus.CLOSED

            if doc.doc_type == OCRDocType.CUSTOMS:
                evaluation["actions_taken"].append("Archived Customs clearance document linked to PO")

            doc.status = OCRStatus.APPROVED
            evaluation["routing_decision"] = "AUTO_APPROVED_AND_POSTED" if not is_hitl_approved else "HITL_APPROVED_AND_POSTED"

        doc.rule_evaluation_json = evaluation
        doc.processed_at = datetime.utcnow()
        await self.db.flush()
        return evaluation

    async def _upsert_stock_batch(
        self,
        lot_number: str,
        item_id: int,
        warehouse_id: int,
        po_id: Optional[int],
        ocr_document_id: int,
        quantity: float,
        expiry_date: date,
        conformity_status: ConformityStatus,
        block_reason: Optional[str],
    ) -> StockBatch:
        res = await self.db.execute(
            select(StockBatch).where(StockBatch.lot_number == lot_number, StockBatch.item_id == item_id)
        )
        batch = res.scalars().first()
        if batch:
            batch.warehouse_id = warehouse_id
            batch.quantity = quantity
            batch.expiry_date = expiry_date
            batch.conformity_status = conformity_status
            batch.block_reason = block_reason
            batch.ocr_document_id = ocr_document_id
        else:
            batch = StockBatch(
                lot_number=lot_number,
                item_id=item_id,
                warehouse_id=warehouse_id,
                po_id=po_id,
                ocr_document_id=ocr_document_id,
                quantity=quantity,
                received_date=date.today(),
                expiry_date=expiry_date,
                conformity_status=conformity_status,
                block_reason=block_reason,
            )
            self.db.add(batch)
        await self.db.flush()
        return batch

    async def _record_lab_results(
        self,
        ocr_document_id: int,
        batch_id: int,
        item_id: int,
        measurements: list[dict[str, Any]],
    ) -> None:
        for m in measurements:
            self.db.add(
                LabResult(
                    ocr_document_id=ocr_document_id,
                    batch_id=batch_id,
                    item_id=item_id,
                    parameter_name=m["parameter"],
                    measured_value=float(m["measured"]),
                    min_threshold=m.get("min"),
                    max_threshold=m.get("max"),
                    is_within_spec=bool(m["is_within_spec"]),
                )
            )
        await self.db.flush()

    async def _upsert_invoice(
        self,
        po: PurchaseOrder,
        doc: OCRDocument,
        extracted: dict[str, Any],
        match_status: InvoiceMatchStatus,
        payment_status: PaymentStatus,
        discrepancy_details: Optional[dict[str, Any]],
    ) -> SupplierInvoice:
        inv_num = str(extracted.get("document_number") or f"INV-{doc.id}")
        res = await self.db.execute(select(SupplierInvoice).where(SupplierInvoice.invoice_number == inv_num))
        inv = res.scalars().first()

        subtotal = float(extracted.get("subtotal_amount", po.total_amount))
        tax = float(extracted.get("tax_amount", round(subtotal * 0.19, 2)))
        total = float(extracted.get("total_amount", round(subtotal + tax, 2)))
        terms = po.supplier.payment_terms_days if po.supplier else 30

        if inv:
            inv.subtotal_amount = subtotal
            inv.tax_amount = tax
            inv.total_amount = total
            inv.match_status = match_status
            inv.payment_status = payment_status
            inv.discrepancy_details = discrepancy_details
            inv.ocr_document_id = doc.id
        else:
            inv = SupplierInvoice(
                invoice_number=inv_num,
                po_id=po.id,
                ocr_document_id=doc.id,
                invoice_date=date.today(),
                due_date=date.today() + timedelta(days=terms),
                subtotal_amount=subtotal,
                tax_amount=tax,
                total_amount=total,
                match_status=match_status,
                payment_status=payment_status,
                discrepancy_details=discrepancy_details,
            )
            self.db.add(inv)
        await self.db.flush()
        if match_status == InvoiceMatchStatus.MATCHED:
            await post_ap_journal_entries(self.db, inv, po)
        return inv
