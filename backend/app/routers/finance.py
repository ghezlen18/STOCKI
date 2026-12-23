from __future__ import annotations

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import (
    Customer,
    CustomerInvoice,
    InvoiceMatchStatus,
    JournalEntry,
    PaymentStatus,
    PurchaseOrder,
    SupplierInvoice,
    User,
)
from app.schemas import (
    CustomerCreate,
    CustomerInvoiceCreate,
    CustomerInvoiceRead,
    CustomerRead,
    DraftAccrualRead,
    InvoicePaymentAction,
    JournalEntryRead,
    PostAccrualsRequest,
    PostAccrualsResponse,
    SupplierInvoiceRead,
)
from app.security import record_audit, require_permission
from app.services.ai_intelligence import (
    post_ar_journal_entries,
    post_scf_408_accruals,
    preview_scf_408_accruals,
)
from app.services.custom_fields import validate_custom_attributes_write

router = APIRouter(prefix="/api/finance", tags=["Finance, AP/AR & SCF Subledger"])


def _serialize_invoice(inv: SupplierInvoice) -> SupplierInvoiceRead:
    po = inv.purchase_order
    return SupplierInvoiceRead(
        id=inv.id,
        invoice_number=inv.invoice_number,
        po_id=inv.po_id,
        po_number=po.po_number if po else None,
        supplier_name=po.supplier.name if (po and po.supplier) else None,
        ocr_document_id=inv.ocr_document_id,
        invoice_date=inv.invoice_date,
        due_date=inv.due_date,
        subtotal_amount=inv.subtotal_amount,
        tax_amount=inv.tax_amount,
        total_amount=inv.total_amount,
        match_status=inv.match_status,
        payment_status=inv.payment_status,
        discrepancy_details=inv.discrepancy_details,
        scf_account_code=inv.scf_account_code or "601",
        created_at=inv.created_at,
    )


def _serialize_ar(ar: CustomerInvoice) -> CustomerInvoiceRead:
    return CustomerInvoiceRead(
        id=ar.id,
        invoice_number=ar.invoice_number,
        customer_id=ar.customer_id,
        customer_name=ar.customer.name if ar.customer else None,
        invoice_date=ar.invoice_date,
        due_date=ar.due_date,
        subtotal_amount=ar.subtotal_amount,
        tax_amount=ar.tax_amount,
        total_amount=ar.total_amount,
        payment_status=ar.payment_status,
        scf_account_code=ar.scf_account_code or "700",
        shipped_batch_ids=list(ar.shipped_batch_ids or []),
        notes=ar.notes,
        created_at=ar.created_at,
    )


# ---------------------------------------------------------------------------
# Accounts Payable (AP) — Supplier Invoices
# ---------------------------------------------------------------------------

@router.get("/invoices", response_model=list[SupplierInvoiceRead])
async def list_invoices(
    match_status: Optional[InvoiceMatchStatus] = None,
    payment_status: Optional[PaymentStatus] = None,
    _user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(SupplierInvoice)
        .options(selectinload(SupplierInvoice.purchase_order).selectinload(PurchaseOrder.supplier))
        .order_by(desc(SupplierInvoice.created_at))
    )
    if match_status:
        stmt = stmt.where(SupplierInvoice.match_status == match_status)
    if payment_status:
        stmt = stmt.where(SupplierInvoice.payment_status == payment_status)
    res = await db.execute(stmt)
    return [_serialize_invoice(i) for i in res.scalars().all()]


@router.patch("/invoices/{invoice_id}/payment", response_model=SupplierInvoiceRead)
async def update_invoice_payment_status(
    invoice_id: int,
    payload: InvoicePaymentAction,
    current_user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(SupplierInvoice)
        .options(selectinload(SupplierInvoice.purchase_order).selectinload(PurchaseOrder.supplier))
        .where(SupplierInvoice.id == invoice_id)
    )
    inv = res.scalars().first()
    if not inv:
        raise HTTPException(status_code=404, detail="Supplier invoice not found")

    prev_status = inv.payment_status.value
    inv.payment_status = payload.payment_status
    if payload.notes:
        details = dict(inv.discrepancy_details or {})
        details["accounting_note"] = payload.notes
        inv.discrepancy_details = details
    await record_audit(
        db,
        user=current_user,
        action=f"INVOICE_{payload.payment_status.value}",
        entity_type="SupplierInvoice",
        entity_id=inv.invoice_number,
        summary=f"Changed invoice {inv.invoice_number} payment status from {prev_status} to {payload.payment_status.value}",
        details={"total_amount": inv.total_amount, "notes": payload.notes},
    )
    await db.commit()
    await db.refresh(inv)
    return _serialize_invoice(inv)


# ---------------------------------------------------------------------------
# Accounts Receivable (AR) — Customers & Customer Invoices
# ---------------------------------------------------------------------------

@router.get("/customers", response_model=list[CustomerRead])
async def list_customers(
    _user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Customer).order_by(Customer.name))
    return list(res.scalars().all())


@router.post("/customers", response_model=CustomerRead, status_code=201)
async def create_customer(
    payload: CustomerCreate,
    current_user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    existing = (await db.execute(select(Customer).where(Customer.code == payload.code))).scalars().first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Customer code '{payload.code}' already exists")
    data = payload.model_dump()
    data["custom_attributes"] = await validate_custom_attributes_write(
        db, current_user, "CUSTOMER", data.get("custom_attributes"), {}
    )
    cust = Customer(**data)
    db.add(cust)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="CUSTOMER_CREATE",
        entity_type="Customer",
        entity_id=cust.code,
        summary=f"Created B2B customer {cust.name} (credit limit {cust.credit_limit:,.2f} DA)",
        details={"credit_limit": cust.credit_limit, "payment_terms_days": cust.payment_terms_days},
    )
    await db.commit()
    await db.refresh(cust)
    return cust


@router.get("/receivables", response_model=list[CustomerInvoiceRead])
async def list_receivables(
    payment_status: Optional[PaymentStatus] = None,
    _user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(CustomerInvoice)
        .options(selectinload(CustomerInvoice.customer))
        .order_by(desc(CustomerInvoice.created_at))
    )
    if payment_status:
        stmt = stmt.where(CustomerInvoice.payment_status == payment_status)
    res = await db.execute(stmt)
    return [_serialize_ar(ar) for ar in res.scalars().all()]


@router.post("/receivables", response_model=CustomerInvoiceRead, status_code=201)
async def create_receivable(
    payload: CustomerInvoiceCreate,
    current_user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    cust = (await db.execute(select(Customer).where(Customer.id == payload.customer_id))).scalars().first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    dup = (
        await db.execute(select(CustomerInvoice).where(CustomerInvoice.invoice_number == payload.invoice_number))
    ).scalars().first()
    if dup:
        raise HTTPException(status_code=409, detail=f"AR Invoice '{payload.invoice_number}' already exists")

    tax = round(payload.subtotal_amount * 0.19, 2)
    total = round(payload.subtotal_amount + tax, 2)
    ar = CustomerInvoice(
        invoice_number=payload.invoice_number,
        customer_id=cust.id,
        invoice_date=date.today(),
        due_date=payload.due_date,
        subtotal_amount=round(payload.subtotal_amount, 2),
        tax_amount=tax,
        total_amount=total,
        payment_status=PaymentStatus.PENDING,
        scf_account_code="700",
        shipped_batch_ids=payload.shipped_batch_ids,
        notes=payload.notes,
    )
    db.add(ar)
    await db.flush()
    await post_ar_journal_entries(db, ar, cust)
    await record_audit(
        db,
        user=current_user,
        action="AR_INVOICE_CREATE",
        entity_type="CustomerInvoice",
        entity_id=ar.invoice_number,
        summary=f"Issued AR invoice {ar.invoice_number} to {cust.name} ({total:,.2f} DA incl. 19% TVA) & posted SCF entries",
        details={"customer_id": cust.id, "total_amount": total},
    )
    await db.commit()
    ar_id = ar.id
    refreshed = (
        await db.execute(
            select(CustomerInvoice)
            .execution_options(populate_existing=True)
            .options(selectinload(CustomerInvoice.customer))
            .where(CustomerInvoice.id == ar_id)
        )
    ).scalars().one()
    return _serialize_ar(refreshed)


@router.patch("/receivables/{invoice_id}/payment", response_model=CustomerInvoiceRead)
async def update_receivable_payment_status(
    invoice_id: int,
    payload: InvoicePaymentAction,
    current_user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(CustomerInvoice)
        .options(selectinload(CustomerInvoice.customer))
        .where(CustomerInvoice.id == invoice_id)
    )
    ar = res.scalars().first()
    if not ar:
        raise HTTPException(status_code=404, detail="Customer receivable invoice not found")

    prev = ar.payment_status.value
    ar.payment_status = payload.payment_status
    if payload.notes:
        ar.notes = payload.notes
    await record_audit(
        db,
        user=current_user,
        action=f"AR_INVOICE_{payload.payment_status.value}",
        entity_type="CustomerInvoice",
        entity_id=ar.invoice_number,
        summary=f"Changed AR invoice {ar.invoice_number} from {prev} to {payload.payment_status.value}",
        details={"total_amount": ar.total_amount, "notes": payload.notes},
    )
    await db.commit()
    ar_id = ar.id
    refreshed = (
        await db.execute(
            select(CustomerInvoice)
            .execution_options(populate_existing=True)
            .options(selectinload(CustomerInvoice.customer))
            .where(CustomerInvoice.id == ar_id)
        )
    ).scalars().one()
    return _serialize_ar(refreshed)


# ---------------------------------------------------------------------------
# Algerian SCF Double-Entry Subledger Journal
# ---------------------------------------------------------------------------

@router.get("/journal", response_model=list[JournalEntryRead])
async def list_journal_entries(
    source_type: Optional[str] = None,
    _user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(JournalEntry).order_by(desc(JournalEntry.entry_date), desc(JournalEntry.id))
    if source_type:
        stmt = stmt.where(JournalEntry.source_type == source_type)
    res = await db.execute(stmt)
    return list(res.scalars().all())


# ---------------------------------------------------------------------------
# Month-End Draft Accruals — Algerian SCF 408 (Factures Non Parvenues / GRNI)
# ---------------------------------------------------------------------------

@router.get("/accruals/preview", response_model=list[DraftAccrualRead])
async def get_draft_accruals_preview(
    _user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    """Preview uninvoiced received deliveries eligible for Algerian SCF 408 month-end accrual."""
    return await preview_scf_408_accruals(db)


@router.post("/accruals/post", response_model=PostAccrualsResponse)
async def post_draft_accruals(
    payload: PostAccrualsRequest,
    current_user: User = Depends(require_permission("finance")),
    db: AsyncSession = Depends(get_db),
):
    """Post balanced Algerian SCF 408 (601/6026 + 44586 TVA FNP / 408 Fournisseurs FNP) journal entries."""
    result = await post_scf_408_accruals(db, payload.po_ids)
    if result.posted_count > 0:
        await record_audit(
            db,
            user=current_user,
            action="SCF_408_ACCRUAL_POST",
            entity_type="JournalEntry",
            entity_id=",".join(result.posted_refs),
            summary=f"Posted {result.posted_count} Algerian SCF 408 month-end accrual(s) totaling {result.total_accrued_ttc:,.2f} DA",
            details={"refs": result.posted_refs, "total_ttc": result.total_accrued_ttc},
        )
        await db.commit()
    return result
