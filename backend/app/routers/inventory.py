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
from app.schemas import (
    BatchAttributesUpdate,
    BatchDispositionRequest,
    BatchTransferRequest,
    FEFOConsumeAllocation,
    FEFOConsumeRequest,
    FEFOConsumeResponse,
    LowStockAlert,
    StockBatchRead,
    WarehouseRead,
)
from app.security import record_audit, require_permission
from app.services.custom_fields import validate_custom_attributes_write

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
        custom_attributes=batch.custom_attributes or {},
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


@router.patch("/batches/{batch_id}/attributes", response_model=StockBatchRead)
async def update_batch_custom_attributes(
    batch_id: int,
    payload: BatchAttributesUpdate,
    current_user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """Update custom attributes on a StockBatch respecting field-level edit roles."""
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

    batch.custom_attributes = await validate_custom_attributes_write(
        db, current_user, "STOCK_BATCH", payload.custom_attributes, batch.custom_attributes
    )
    await record_audit(
        db,
        user=current_user,
        action="BATCH_ATTRIBUTES_UPDATE",
        entity_type="StockBatch",
        entity_id=batch.lot_number,
        summary=f"Updated custom attributes on lot {batch.lot_number}",
        details=batch.custom_attributes,
    )
    await db.commit()
    refreshed = (
        await db.execute(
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
    ).scalars().one()
    return _serialize_batch(refreshed)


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


@router.post("/batches/{batch_id}/transfer", response_model=StockBatchRead)
async def transfer_stock_batch(
    batch_id: int,
    payload: BatchTransferRequest,
    current_user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """
    Transfer a CONFORMING batch (or partial quantity) between warehouses
    (e.g., BUFFER Depot -> MAIN Warehouse). Blocked batches must use /disposition.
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
    if batch.conformity_status != ConformityStatus.CONFORMING:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot transfer batch with status '{batch.conformity_status.value}'. Use Quality Disposition for blocked lots.",
        )

    dest_wh = (await db.execute(select(Warehouse).where(Warehouse.id == payload.to_warehouse_id))).scalars().first()
    if not dest_wh:
        raise HTTPException(status_code=404, detail="Destination warehouse not found")
    if dest_wh.id == batch.warehouse_id:
        raise HTTPException(status_code=400, detail="Batch is already in this warehouse")

    transfer_qty = payload.quantity if payload.quantity is not None else batch.quantity
    if transfer_qty <= 0 or transfer_qty > batch.quantity:
        raise HTTPException(status_code=400, detail=f"Transfer quantity must be between 0 and {batch.quantity}")

    from_wh_id = batch.warehouse_id
    from_code = batch.warehouse.code if batch.warehouse else str(from_wh_id)

    if abs(transfer_qty - batch.quantity) < 1e-6:
        batch.warehouse_id = dest_wh.id
        batch.warehouse = dest_wh
        target_batch = batch
    else:
        batch.quantity = round(batch.quantity - transfer_qty, 2)
        target_batch = StockBatch(
            lot_number=f"{batch.lot_number}-TR",
            item_id=batch.item_id,
            warehouse_id=dest_wh.id,
            po_id=batch.po_id,
            ocr_document_id=batch.ocr_document_id,
            quantity=round(transfer_qty, 2),
            received_date=batch.received_date,
            expiry_date=batch.expiry_date,
            conformity_status=ConformityStatus.CONFORMING,
        )
        db.add(target_batch)
        await db.flush()

    db.add(
        StockTransfer(
            batch_id=target_batch.id,
            from_warehouse_id=from_wh_id,
            to_warehouse_id=dest_wh.id,
            quantity=round(transfer_qty, 2),
            reason=TransferReason.INTERNAL_MOVE,
            performed_by=current_user.full_name,
            notes=payload.notes or f"Transferred {transfer_qty} from {from_code} to {dest_wh.code}",
        )
    )
    await record_audit(
        db,
        user=current_user,
        action="BATCH_TRANSFER",
        entity_type="StockBatch",
        entity_id=target_batch.lot_number,
        summary=f"Transferred {transfer_qty} of {batch.lot_number} from {from_code} -> {dest_wh.code}",
        details={"from_warehouse_id": from_wh_id, "to_warehouse_id": dest_wh.id, "quantity": transfer_qty},
    )
    await db.commit()
    target_id = target_batch.id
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
        .where(StockBatch.id == target_id)
    )
    return _serialize_batch(refreshed.scalars().one())


@router.post("/consume", response_model=FEFOConsumeResponse)
async def consume_stock_fefo(
    payload: FEFOConsumeRequest,
    current_user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """
    Issue / consume raw material or packaging for production using strict FEFO
    (First Expired, First Out) auto-picking from CONFORMING MAIN/BUFFER batches.
    """
    item = (await db.execute(select(Item).where(Item.id == payload.item_id))).scalars().first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")

    stmt = (
        select(StockBatch)
        .join(Warehouse, StockBatch.warehouse_id == Warehouse.id)
        .where(
            StockBatch.item_id == payload.item_id,
            StockBatch.conformity_status == ConformityStatus.CONFORMING,
            StockBatch.quantity > 0,
            Warehouse.warehouse_type.in_([WarehouseType.MAIN, WarehouseType.BUFFER]),
        )
        .order_by(asc(StockBatch.expiry_date), asc(StockBatch.id))
    )
    batches = list((await db.execute(stmt)).scalars().all())
    available = round(sum(b.quantity for b in batches), 2)
    if available < payload.quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient conforming stock for {item.sku}: requested {payload.quantity}, available {available} {item.unit_of_measure}",
        )

    remaining_to_pick = payload.quantity
    allocations: list[FEFOConsumeAllocation] = []

    for b in batches:
        if remaining_to_pick <= 0:
            break
        take = round(min(b.quantity, remaining_to_pick), 2)
        b.quantity = round(b.quantity - take, 2)
        remaining_to_pick = round(remaining_to_pick - take, 2)

        db.add(
            StockTransfer(
                batch_id=b.id,
                from_warehouse_id=b.warehouse_id,
                to_warehouse_id=None,
                quantity=take,
                reason=TransferReason.CONSUMPTION,
                performed_by=current_user.full_name,
                notes=f"FEFO Production Issue{f' ({payload.production_ref})' if payload.production_ref else ''}: {payload.notes or 'Auto-picked'}",
            )
        )
        allocations.append(
            FEFOConsumeAllocation(
                batch_id=b.id,
                lot_number=b.lot_number,
                expiry_date=b.expiry_date,
                consumed_quantity=take,
                remaining_quantity=b.quantity,
            )
        )

    await record_audit(
        db,
        user=current_user,
        action="STOCK_CONSUME_FEFO",
        entity_type="Item",
        entity_id=item.sku,
        summary=f"Issued {payload.quantity} {item.unit_of_measure} of {item.sku} via FEFO across {len(allocations)} lot(s)",
        details={
            "production_ref": payload.production_ref,
            "lots": [{"lot": a.lot_number, "qty": a.consumed_quantity} for a in allocations],
        },
    )
    await db.commit()
    return FEFOConsumeResponse(
        item_id=item.id,
        sku=item.sku,
        item_name=item.name,
        requested_quantity=payload.quantity,
        consumed_quantity=round(payload.quantity - remaining_to_pick, 2),
        allocations=allocations,
    )


@router.get("/low-stock", response_model=list[LowStockAlert])
async def get_low_stock_alerts(
    _user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """Returns items whose total CONFORMING stock is below their configured `min_stock_level`."""
    items = (await db.execute(select(Item).order_by(Item.sku))).scalars().all()
    batches = (
        await db.execute(
            select(StockBatch).where(StockBatch.conformity_status == ConformityStatus.CONFORMING)
        )
    ).scalars().all()

    qty_by_item: dict[int, float] = {}
    for b in batches:
        qty_by_item[b.item_id] = round(qty_by_item.get(b.item_id, 0.0) + b.quantity, 2)

    alerts: list[LowStockAlert] = []
    for it in items:
        cur = qty_by_item.get(it.id, 0.0)
        if cur < it.min_stock_level:
            alerts.append(
                LowStockAlert(
                    item_id=it.id,
                    sku=it.sku,
                    name=it.name,
                    unit_of_measure=it.unit_of_measure,
                    current_conforming_qty=cur,
                    min_stock_level=it.min_stock_level,
                    shortfall_qty=round(it.min_stock_level - cur, 2),
                    standard_unit_price=it.standard_unit_price,
                )
            )
    return alerts
