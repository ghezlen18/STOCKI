from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import InvoiceMatchStatus, PaymentStatus, PurchaseOrder, SupplierInvoice, User
from app.schemas import InvoicePaymentAction, SupplierInvoiceRead
from app.security import record_audit, require_permission

router = APIRouter(prefix="/api/finance", tags=["Finance & Accounts Payable"])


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
        created_at=inv.created_at,
    )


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
