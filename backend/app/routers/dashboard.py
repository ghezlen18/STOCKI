from __future__ import annotations

from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import (
    ConformityStatus,
    InvoiceMatchStatus,
    Item,
    OCRDocType,
    OCRDocument,
    OCRStatus,
    POStatus,
    PaymentStatus,
    PurchaseOrder,
    StockBatch,
    Supplier,
    SupplierInvoice,
    User,
    Warehouse,
    WarehouseType,
)
from app.routers.inventory import _serialize_batch
from app.routers.procurement import _serialize_doc
from app.schemas import (
    AnalyticsSummary,
    DashboardSummary,
    NavBadgeCounts,
    OCRTypeStat,
    SupplierScorecard,
    WarehouseZoneStat,
)
from app.security import get_allowed_doc_types, get_current_user, require_permission, user_has_permission

router = APIRouter(prefix="/api/dashboard", tags=["Executive Dashboard"])


@router.get("/badges", response_model=NavBadgeCounts)
async def get_nav_badges(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lightweight real-time alert counts scoped to the signed-in user's department."""
    counts = NavBadgeCounts()

    if user_has_permission(current_user, "ocr_review"):
        stmt = select(OCRDocument).where(OCRDocument.status == OCRStatus.NEEDS_REVIEW)
        allowed_types = get_allowed_doc_types(current_user)
        if allowed_types is not None:
            enum_vals = [OCRDocType(t) for t in allowed_types if t in OCRDocType._value2member_map_]
            stmt = stmt.where(OCRDocument.doc_type.in_(enum_vals))
        counts.ocr_needs_review = len((await db.execute(stmt)).scalars().all())

    if user_has_permission(current_user, "inventory"):
        blocked = (
            await db.execute(
                select(StockBatch).where(StockBatch.conformity_status == ConformityStatus.BLOCKED)
            )
        ).scalars().all()
        counts.blocked_batches = len(blocked)

        items = (await db.execute(select(Item))).scalars().all()
        conforming = (
            await db.execute(
                select(StockBatch).where(StockBatch.conformity_status == ConformityStatus.CONFORMING)
            )
        ).scalars().all()
        qty_map: dict[int, float] = {}
        for b in conforming:
            qty_map[b.item_id] = qty_map.get(b.item_id, 0.0) + b.quantity
        counts.low_stock_items = sum(1 for it in items if qty_map.get(it.id, 0.0) < it.min_stock_level)

    if user_has_permission(current_user, "finance"):
        pending_inv = (
            await db.execute(
                select(SupplierInvoice).where(
                    SupplierInvoice.payment_status.in_([PaymentStatus.PENDING, PaymentStatus.ON_HOLD])
                )
            )
        ).scalars().all()
        counts.invoices_pending = len(pending_inv)

    return counts


@router.get("/summary", response_model=DashboardSummary)
async def get_dashboard_summary(
    _user=Depends(require_permission("dashboard")),
    db: AsyncSession = Depends(get_db),
):
    pos = (await db.execute(select(PurchaseOrder))).scalars().all()
    pending_pos = sum(
        1 for p in pos if p.status in (POStatus.ISSUED, POStatus.PARTIALLY_RECEIVED, POStatus.DISCREPANCY)
    )

    batches = (
        await db.execute(
            select(StockBatch)
            .options(
                selectinload(StockBatch.item).selectinload(Item.quality_specs),
                selectinload(StockBatch.warehouse),
                selectinload(StockBatch.bin),
                selectinload(StockBatch.lab_results),
                selectinload(StockBatch.transfers),
            )
            .order_by(asc(StockBatch.expiry_date))
        )
    ).scalars().all()

    active_batches = [
        b for b in batches if b.conformity_status in (ConformityStatus.CONFORMING, ConformityStatus.BLOCKED)
    ]
    blocked_batches = [b for b in batches if b.conformity_status == ConformityStatus.BLOCKED]
    cutoff = date.today() + timedelta(days=30)
    expiring_soon = [
        b for b in active_batches if b.conformity_status == ConformityStatus.CONFORMING and b.expiry_date <= cutoff
    ]

    total_inv_value = round(
        sum(
            b.quantity * (b.item.standard_unit_price if b.item else 0.0)
            for b in active_batches
            if b.conformity_status == ConformityStatus.CONFORMING
        ),
        2,
    )

    docs = (
        await db.execute(
            select(OCRDocument)
            .options(selectinload(OCRDocument.purchase_order))
            .order_by(desc(OCRDocument.created_at))
        )
    ).scalars().all()

    total_docs = len(docs)
    needs_review = sum(1 for d in docs if d.status == OCRStatus.NEEDS_REVIEW)
    auto_approved = sum(1 for d in docs if d.status == OCRStatus.APPROVED and not d.reviewed_by)
    automation_rate = round((auto_approved / total_docs) * 100.0, 1) if total_docs else 0.0
    avg_conf = round((sum(d.confidence_score for d in docs) / total_docs) * 100.0, 1) if total_docs else 0.0

    invoices = (await db.execute(select(SupplierInvoice))).scalars().all()
    inv_pending = sum(
        1 for i in invoices if i.payment_status in (PaymentStatus.PENDING, PaymentStatus.ON_HOLD)
    )
    inv_matched = sum(1 for i in invoices if i.match_status == InvoiceMatchStatus.MATCHED)
    inv_disc = sum(1 for i in invoices if i.match_status == InvoiceMatchStatus.DISCREPANCY)

    return DashboardSummary(
        pending_pos=pending_pos,
        total_pos=len(pos),
        blocked_batches=len(blocked_batches),
        total_active_batches=len(active_batches),
        expiring_soon_batches=len(expiring_soon),
        ocr_total_documents=total_docs,
        ocr_needs_review=needs_review,
        ocr_automation_rate=automation_rate,
        avg_ocr_confidence=avg_conf,
        invoices_pending_approval=inv_pending,
        invoices_matched=inv_matched,
        invoices_discrepancy=inv_disc,
        total_inventory_value=total_inv_value,
        recent_documents=[_serialize_doc(d) for d in docs[:6]],
        blocked_batch_alerts=[_serialize_batch(b) for b in blocked_batches[:5]],
    )


@router.get("/analytics", response_model=AnalyticsSummary)
async def get_executive_analytics(
    _user: User = Depends(require_permission("dashboard")),
    db: AsyncSession = Depends(get_db),
):
    """
    Computes Supplier Quality & Compliance Scorecards, OCR performance breakdown by
    document type, and Warehouse Zone inventory distribution.
    """
    suppliers = (await db.execute(select(Supplier).order_by(Supplier.name))).scalars().all()
    pos = (await db.execute(select(PurchaseOrder))).scalars().all()
    batches = (
        await db.execute(
            select(StockBatch).options(selectinload(StockBatch.item), selectinload(StockBatch.warehouse))
        )
    ).scalars().all()
    invoices = (await db.execute(select(SupplierInvoice))).scalars().all()
    docs = (await db.execute(select(OCRDocument))).scalars().all()

    po_to_supplier = {p.id: p.supplier_id for p in pos}

    # 1. Supplier Scorecards
    scorecards: list[SupplierScorecard] = []
    for sup in suppliers:
        sup_pos = [p for p in pos if p.supplier_id == sup.id]
        sup_po_ids = {p.id for p in sup_pos}
        total_spend = round(sum(p.total_amount for p in sup_pos), 2)

        sup_batches = [b for b in batches if b.po_id in sup_po_ids]
        conforming_b = sum(1 for b in sup_batches if b.conformity_status == ConformityStatus.CONFORMING)
        blocked_b = sum(
            1
            for b in sup_batches
            if b.conformity_status in (ConformityStatus.BLOCKED, ConformityStatus.DESTROYED, ConformityStatus.RECYCLED)
        )
        total_b = len(sup_batches)
        quality_rate = round((conforming_b / total_b) * 100.0, 1) if total_b > 0 else 100.0

        sup_invs = [i for i in invoices if i.po_id in sup_po_ids or po_to_supplier.get(i.po_id) == sup.id]
        matched_i = sum(1 for i in sup_invs if i.match_status == InvoiceMatchStatus.MATCHED)
        disc_i = sum(1 for i in sup_invs if i.match_status == InvoiceMatchStatus.DISCREPANCY)
        total_i = len(sup_invs)
        inv_acc = round((matched_i / total_i) * 100.0, 1) if total_i > 0 else 100.0

        overall = round(quality_rate * 0.55 + inv_acc * 0.45, 1)
        grade = "A" if overall >= 90 else ("B" if overall >= 75 else ("C" if overall >= 60 else "D"))

        scorecards.append(
            SupplierScorecard(
                supplier_id=sup.id,
                supplier_code=sup.code,
                supplier_name=sup.name,
                country=sup.country,
                total_pos=len(sup_pos),
                total_spend=total_spend,
                total_batches=total_b,
                conforming_batches=conforming_b,
                blocked_batches=blocked_b,
                quality_pass_rate=quality_rate,
                total_invoices=total_i,
                matched_invoices=matched_i,
                discrepancy_invoices=disc_i,
                invoice_accuracy_rate=inv_acc,
                overall_score=overall,
                grade=grade,
            )
        )

    scorecards.sort(key=lambda s: (-s.overall_score, -s.total_spend))

    # 2. OCR Breakdown by Document Type
    ocr_by_type: list[OCRTypeStat] = []
    for dt in OCRDocType:
        subset = [d for d in docs if d.doc_type == dt]
        total = len(subset)
        avg_c = round((sum(d.confidence_score for d in subset) / total) * 100.0, 1) if total else 0.0
        ocr_by_type.append(
            OCRTypeStat(
                doc_type=dt.value,
                total=total,
                approved=sum(1 for d in subset if d.status == OCRStatus.APPROVED),
                needs_review=sum(1 for d in subset if d.status == OCRStatus.NEEDS_REVIEW),
                rejected=sum(1 for d in subset if d.status == OCRStatus.REJECTED),
                avg_confidence=avg_c,
            )
        )

    # 3. Warehouse Zone Inventory Distribution
    warehouse_zones: list[WarehouseZoneStat] = []
    for wt in WarehouseType:
        zone_batches = [
            b
            for b in batches
            if b.warehouse
            and b.warehouse.warehouse_type == wt
            and b.conformity_status in (ConformityStatus.CONFORMING, ConformityStatus.BLOCKED)
        ]
        units = round(sum(b.quantity for b in zone_batches), 2)
        val = round(sum(b.quantity * (b.item.standard_unit_price if b.item else 0.0) for b in zone_batches), 2)
        warehouse_zones.append(
            WarehouseZoneStat(
                warehouse_type=wt.value,
                batch_count=len(zone_batches),
                total_units=units,
                estimated_value=val,
            )
        )

    return AnalyticsSummary(
        supplier_scorecards=scorecards,
        ocr_by_type=ocr_by_type,
        warehouse_zones=warehouse_zones,
    )
