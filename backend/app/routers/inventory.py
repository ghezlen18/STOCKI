from __future__ import annotations

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import asc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import (
    ConformityStatus,
    Item,
    StockBatch,
    StockTransfer,
    TransferReason,
    User,
    Warehouse,
    WarehouseType,
)
from app.schemas import BatchDispositionRequest, StockBatchRead, WarehouseRead
from app.security import record_audit, require_permission

router = APIRouter(prefix="/api/inventory", tags=["Inventory & Traceability"])


def _serialize_batch(batch: StockBatch) -> StockBatchRead:
    today = date.today()
    days_left = (batch.expiry_date - today).days
    return StockBatchRead(
        id=batch.id,
        lot_number=batch.lot_number,
        item_id=batch.item_id,
        warehouse_id=batch.warehouse_id,
        po_id=batch.po_id,
        ocr_document_id=batch.ocr_document_id,
        quantity=batch.quantity,
        received_date=batch.received_date,
        expiry_date=batch.expiry_date,
        days_until_expiry=days_left,
        conformity_status=batch.conformity_status,
        block_reason=batch.block_reason,
        item=batch.item,
        warehouse=batch.warehouse,
        lab_results=batch.lab_results,
        transfers=batch.transfers,
    )


@router.get("/warehouses", response_model=list[WarehouseRead])
async def list_warehouses(
    _user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Warehouse).order_by(Warehouse.id))
    return list(res.scalars().all())


@router.get("/batches", response_model=list[StockBatchRead])
async def list_stock_batches(
    warehouse_type: Optional[WarehouseType] = None,
    conformity_status: Optional[ConformityStatus] = None,
    _user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """Returns stock batches sorted by FEFO (First Expired, First Out)."""
    stmt = (
        select(StockBatch)
        .join(Warehouse, StockBatch.warehouse_id == Warehouse.id)
        .options(
            selectinload(StockBatch.item).selectinload(Item.quality_specs),
            selectinload(StockBatch.warehouse),
            selectinload(StockBatch.lab_results),
            selectinload(StockBatch.transfers),
        )
        .order_by(asc(StockBatch.expiry_date), asc(StockBatch.id))
    )
    if warehouse_type:
        stmt = stmt.where(Warehouse.warehouse_type == warehouse_type)
    if conformity_status:
        stmt = stmt.where(StockBatch.conformity_status == conformity_status)

    res = await db.execute(stmt)
    return [_serialize_batch(b) for b in res.scalars().all()]


@router.post("/batches/{batch_id}/disposition", response_model=StockBatchRead)
async def apply_batch_disposition(
    batch_id: int,
    payload: BatchDispositionRequest,
    current_user: User = Depends(require_permission("quality_disposition")),
    db: AsyncSession = Depends(get_db),
):
    """
    Execute Blocking Zone quality actions on a batch:
    - RELEASE: Move batch from BLOCKING_ZONE -> MAIN warehouse and set CONFORMING
    - RECYCLE: Mark batch RECYCLED and log StockTransfer
    - DESTROY: Mark batch DESTROYED (zero usable qty) and log StockTransfer
    """
    res = await db.execute(
        select(StockBatch)
        .options(
            selectinload(StockBatch.item).selectinload(Item.quality_specs),
            selectinload(StockBatch.warehouse),
            selectinload(StockBatch.lab_results),
            selectinload(StockBatch.transfers),
        )
        .where(StockBatch.id == batch_id)
    )
    batch = res.scalars().first()
    if not batch:
        raise HTTPException(status_code=404, detail="Stock batch not found")

    from_wh_id = batch.warehouse_id

    if payload.action == "RELEASE":
        main_wh_res = await db.execute(
            select(Warehouse).where(Warehouse.warehouse_type == WarehouseType.MAIN)
        )
        main_wh = main_wh_res.scalars().first()
        if not main_wh:
            raise HTTPException(status_code=400, detail="No MAIN warehouse configured")
        batch.warehouse_id = main_wh.id
        batch.warehouse = main_wh
        batch.conformity_status = ConformityStatus.CONFORMING
        batch.block_reason = None
        transfer = StockTransfer(
            batch_id=batch.id,
            from_warehouse_id=from_wh_id,
            to_warehouse_id=main_wh.id,
            quantity=batch.quantity,
            reason=TransferReason.QUALITY_RELEASE,
            performed_by=payload.performed_by,
            notes=payload.notes or "Released from Blocking Zone to Main Warehouse after QA review",
        )
        db.add(transfer)

    elif payload.action == "RECYCLE":
        batch.conformity_status = ConformityStatus.RECYCLED
        transfer = StockTransfer(
            batch_id=batch.id,
            from_warehouse_id=from_wh_id,
            to_warehouse_id=None,
            quantity=batch.quantity,
            reason=TransferReason.RECYCLE,
            performed_by=payload.performed_by,
            notes=payload.notes or "Routed for recycling / secondary reprocessing",
        )
        db.add(transfer)

    elif payload.action == "DESTROY":
        batch.conformity_status = ConformityStatus.DESTROYED
        transfer = StockTransfer(
            batch_id=batch.id,
            from_warehouse_id=from_wh_id,
            to_warehouse_id=None,
            quantity=batch.quantity,
            reason=TransferReason.DESTROY,
            performed_by=payload.performed_by,
            notes=payload.notes or "Batch scrapped / destroyed per quality non-conformity",
        )
        db.add(transfer)

    await record_audit(
        db,
        user=current_user,
        action=f"BATCH_{payload.action}",
        entity_type="StockBatch",
        entity_id=batch.lot_number,
        summary=f"Executed {payload.action} on quarantined lot {batch.lot_number} ({batch.quantity} units)",
        details={"batch_id": batch.id, "notes": payload.notes, "new_status": batch.conformity_status.value},
    )
    await db.commit()
    db.expire_all()

    refreshed = await db.execute(
        select(StockBatch)
        .execution_options(populate_existing=True)
        .options(
            selectinload(StockBatch.item).selectinload(Item.quality_specs),
            selectinload(StockBatch.warehouse),
            selectinload(StockBatch.lab_results),
            selectinload(StockBatch.transfers),
        )
        .where(StockBatch.id == batch_id)
    )
    return _serialize_batch(refreshed.scalars().one())
