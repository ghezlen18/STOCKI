from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import asc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import (
    ConformityStatus,
    CustomerInvoice,
    Item,
    LabResult,
    PurchaseOrder,
    QCWorkflowStage,
    StockBatch,
    StockTransfer,
    TransferReason,
    User,
    Warehouse,
    WarehouseBin,
    WarehouseType,
)
from app.schemas import (
    AssignBinRequest,
    BatchAttributesUpdate,
    BatchDispositionRequest,
    BatchGenealogyRead,
    BatchInspectRequest,
    BatchRecallRequest,
    BatchRecallResponse,
    BatchTransferRequest,
    FEFOConsumeAllocation,
    FEFOConsumeRequest,
    FEFOConsumeResponse,
    GenealogyImpactedCustomer,
    GenealogyNodeRead,
    GenealogyOriginPO,
    LowStockAlert,
    ProduceStageRequest,
    StockBatchRead,
    StorageOptimizationSummary,
    WarehouseBinCreate,
    WarehouseBinRead,
    WarehouseRead,
)
from app.security import record_audit, require_permission
from app.services.custom_fields import validate_custom_attributes_write
from app.services.rules_engine import DecisionRulesEngine
from app.services.storage_optimizer import (
    analyze_storage_optimization,
    pick_optimal_bin,
)

router = APIRouter(prefix="/api/inventory", tags=["Inventory & Traceability"])


def _serialize_batch(batch: StockBatch) -> StockBatchRead:
    today = date.today()
    days_left = (batch.expiry_date - today).days
    return StockBatchRead(
        id=batch.id,
        lot_number=batch.lot_number,
        item_id=batch.item_id,
        warehouse_id=batch.warehouse_id,
        bin_id=batch.bin_id,
        po_id=batch.po_id,
        ocr_document_id=batch.ocr_document_id,
        qc_stage_code=batch.qc_stage_code or "INCOMING_RAW",
        parent_batch_ids=list(batch.parent_batch_ids or []),
        quantity=batch.quantity,
        received_date=batch.received_date,
        expiry_date=batch.expiry_date,
        days_until_expiry=days_left,
        conformity_status=batch.conformity_status,
        block_reason=batch.block_reason,
        custom_attributes=batch.custom_attributes or {},
        item=batch.item,
        warehouse=batch.warehouse,
        bin=batch.bin,
        lab_results=batch.lab_results,
        transfers=batch.transfers,
    )


def _batch_load_options():
    return (
        selectinload(StockBatch.item).selectinload(Item.quality_specs),
        selectinload(StockBatch.warehouse),
        selectinload(StockBatch.bin),
        selectinload(StockBatch.lab_results),
        selectinload(StockBatch.transfers),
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
            selectinload(StockBatch.bin),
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
            selectinload(StockBatch.bin),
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
                selectinload(StockBatch.bin),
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
            selectinload(StockBatch.bin),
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
            selectinload(StockBatch.bin),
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
            selectinload(StockBatch.bin),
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
            selectinload(StockBatch.bin),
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


# ---------------------------------------------------------------------------
# Physical Warehouse Bins & Smart Storage Optimization
# ---------------------------------------------------------------------------

@router.get("/bins", response_model=list[WarehouseBinRead])
async def list_warehouse_bins(
    warehouse_id: Optional[int] = None,
    _user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(WarehouseBin).order_by(WarehouseBin.warehouse_id, WarehouseBin.dock_distance_score, WarehouseBin.code)
    if warehouse_id:
        stmt = stmt.where(WarehouseBin.warehouse_id == warehouse_id)
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post("/bins", response_model=WarehouseBinRead, status_code=201)
async def create_warehouse_bin(
    payload: WarehouseBinCreate,
    current_user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    wh = (await db.execute(select(Warehouse).where(Warehouse.id == payload.warehouse_id))).scalars().first()
    if not wh:
        raise HTTPException(status_code=404, detail="Warehouse not found")
    dup = (
        await db.execute(
            select(WarehouseBin).where(
                WarehouseBin.warehouse_id == payload.warehouse_id,
                WarehouseBin.code == payload.code,
            )
        )
    ).scalars().first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Bin '{payload.code}' already exists in {wh.code}")
    wb = WarehouseBin(**payload.model_dump())
    db.add(wb)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="WAREHOUSE_BIN_CREATE",
        entity_type="WarehouseBin",
        entity_id=f"{wh.code}/{wb.code}",
        summary=f"Created bin {wb.code} ({wb.storage_condition}, cap {wb.max_capacity_units}) in {wh.name}",
    )
    await db.commit()
    await db.refresh(wb)
    return wb


@router.get("/storage-optimization", response_model=StorageOptimizationSummary)
async def get_storage_optimization(
    _user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """Live warehouse floor-map occupancy, ABC velocity breakdown, and smart slotting recommendations."""
    return await analyze_storage_optimization(db)


@router.post("/bins/assign", response_model=StockBatchRead)
async def assign_batch_to_bin(
    payload: AssignBinRequest,
    current_user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """Move a CONFORMING batch into a specific physical bin (used by 1-click Storage Optimizer)."""
    batch = (
        await db.execute(select(StockBatch).options(*_batch_load_options()).where(StockBatch.id == payload.batch_id))
    ).scalars().first()
    if not batch:
        raise HTTPException(status_code=404, detail="Stock batch not found")
    if batch.conformity_status != ConformityStatus.CONFORMING:
        raise HTTPException(status_code=400, detail="Only CONFORMING batches can be re-slotted across warehouse bins")

    target_bin = (
        await db.execute(
            select(WarehouseBin).options(selectinload(WarehouseBin.warehouse)).where(WarehouseBin.id == payload.target_bin_id)
        )
    ).scalars().first()
    if not target_bin:
        raise HTTPException(status_code=404, detail="Target bin not found")

    prev_wh_id = batch.warehouse_id
    prev_bin_code = batch.bin.code if batch.bin else "UNASSIGNED"
    batch.warehouse_id = target_bin.warehouse_id
    batch.bin_id = target_bin.id

    db.add(
        StockTransfer(
            batch_id=batch.id,
            from_warehouse_id=prev_wh_id,
            to_warehouse_id=target_bin.warehouse_id,
            quantity=batch.quantity,
            reason=TransferReason.INTERNAL_MOVE,
            performed_by=current_user.full_name,
            notes=payload.notes or f"Storage optimization move: {prev_bin_code} -> {target_bin.code}",
        )
    )
    await record_audit(
        db,
        user=current_user,
        action="STORAGE_OPTIMIZE_MOVE",
        entity_type="StockBatch",
        entity_id=batch.lot_number,
        summary=f"Re-slotted {batch.lot_number} from {prev_bin_code} -> {target_bin.code} ({target_bin.zone_name})",
        details={"target_bin_id": target_bin.id, "target_bin_code": target_bin.code},
    )
    await db.commit()
    batch_id = batch.id
    db.expire_all()
    refreshed = (
        await db.execute(
            select(StockBatch)
            .execution_options(populate_existing=True)
            .options(*_batch_load_options())
            .where(StockBatch.id == batch_id)
        )
    ).scalars().one()
    return _serialize_batch(refreshed)


# ---------------------------------------------------------------------------
# Customizable Multi-Stage Production & Internal Quality Lab Inspection
# ---------------------------------------------------------------------------

@router.post("/produce-stage", response_model=StockBatchRead, status_code=201)
async def produce_next_stage_batch(
    payload: ProduceStageRequest,
    current_user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """
    Transform conforming input batches (e.g., Raw Materials -> Semi-Finished -> Finished Product)
    according to an Admin-configured `QCWorkflowStage`, preserving full `parent_batch_ids` genealogy.
    If the stage has `auto_quarantine=True`, the output batch is locked in BLOCKING_ZONE until Quality Lab releases it.
    """
    stage = (
        await db.execute(
            select(QCWorkflowStage).where(
                QCWorkflowStage.stage_code == payload.qc_stage_code,
                QCWorkflowStage.is_active == True,  # noqa: E712
            )
        )
    ).scalars().first()
    if not stage:
        raise HTTPException(status_code=404, detail=f"Active QC workflow stage '{payload.qc_stage_code}' not found")

    out_item = (
        await db.execute(select(Item).options(selectinload(Item.quality_specs)).where(Item.id == payload.output_item_id))
    ).scalars().first()
    if not out_item:
        raise HTTPException(status_code=404, detail="Output item not found")

    parent_ids: list[int] = []
    for inp in payload.inputs:
        src = (await db.execute(select(StockBatch).where(StockBatch.id == inp.batch_id))).scalars().first()
        if not src:
            raise HTTPException(status_code=404, detail=f"Input batch #{inp.batch_id} not found")
        if src.conformity_status != ConformityStatus.CONFORMING:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot consume input lot '{src.lot_number}' because status is {src.conformity_status.value} (must be CONFORMING)",
            )
        if src.quantity < inp.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock on input lot '{src.lot_number}': requested {inp.quantity}, available {src.quantity}",
            )
        src.quantity = round(src.quantity - inp.quantity, 2)
        parent_ids.append(src.id)
        db.add(
            StockTransfer(
                batch_id=src.id,
                from_warehouse_id=src.warehouse_id,
                to_warehouse_id=None,
                quantity=inp.quantity,
                reason=TransferReason.CONSUMPTION,
                performed_by=current_user.full_name,
                notes=f"Consumed into {payload.output_lot_number} (stage {stage.stage_code}, WO {payload.work_order_ref or 'N/A'})",
            )
        )

    target_wh_type = WarehouseType.BLOCKING_ZONE if stage.auto_quarantine else WarehouseType.MAIN
    target_wh = (
        await db.execute(select(Warehouse).where(Warehouse.warehouse_type == target_wh_type, Warehouse.is_active == True))  # noqa: E712
    ).scalars().first()
    if not target_wh:
        raise HTTPException(status_code=400, detail=f"No active {target_wh_type.value} warehouse configured")

    opt_bin = await pick_optimal_bin(db, out_item, target_wh_type, payload.output_quantity)

    out_batch = StockBatch(
        lot_number=payload.output_lot_number,
        item_id=out_item.id,
        warehouse_id=target_wh.id,
        bin_id=opt_bin.id if opt_bin else None,
        qc_stage_code=stage.stage_code,
        parent_batch_ids=parent_ids,
        quantity=payload.output_quantity,
        received_date=date.today(),
        expiry_date=date.today() + timedelta(days=out_item.shelf_life_days or 180),
        conformity_status=ConformityStatus.BLOCKED if stage.auto_quarantine else ConformityStatus.CONFORMING,
        block_reason=(
            f"Pending internal Quality Lab release for stage '{stage.stage_name}'"
            if stage.auto_quarantine
            else None
        ),
    )
    db.add(out_batch)
    await db.flush()

    db.add(
        StockTransfer(
            batch_id=out_batch.id,
            from_warehouse_id=None,
            to_warehouse_id=target_wh.id,
            quantity=out_batch.quantity,
            reason=TransferReason.QUALITY_BLOCK if stage.auto_quarantine else TransferReason.RECEIPT,
            performed_by=current_user.full_name,
            notes=payload.notes or f"Produced stage {stage.stage_code} lot from {len(parent_ids)} parent lot(s)",
        )
    )
    await record_audit(
        db,
        user=current_user,
        action="PRODUCTION_STAGE_CREATE",
        entity_type="StockBatch",
        entity_id=out_batch.lot_number,
        summary=f"Produced {out_batch.lot_number} ({out_batch.quantity} {out_item.unit_of_measure}) at stage '{stage.stage_code}' -> {target_wh.code}",
        details={"parent_batch_ids": parent_ids, "work_order_ref": payload.work_order_ref, "auto_quarantine": stage.auto_quarantine},
    )
    await db.commit()
    out_id = out_batch.id
    db.expire_all()
    refreshed = (
        await db.execute(
            select(StockBatch)
            .execution_options(populate_existing=True)
            .options(*_batch_load_options())
            .where(StockBatch.id == out_id)
        )
    ).scalars().one()
    return _serialize_batch(refreshed)


@router.post("/batches/{batch_id}/inspect", response_model=StockBatchRead)
async def inspect_batch_internal_qc(
    batch_id: int,
    payload: BatchInspectRequest,
    current_user: User = Depends(require_permission("quality_disposition")),
    db: AsyncSession = Depends(get_db),
):
    """
    Internal Quality Lab inspection for any stage (Raw, Semi-Finished IPC, Packaging, Final Product QP Release).
    Enforces the stage's `allowed_signoff_roles`, runs the Quality Gate Engine, logs `LabResult` rows,
    and on PASS automatically moves the lot into the optimal MAIN warehouse bin!
    """
    batch = (
        await db.execute(select(StockBatch).options(*_batch_load_options()).where(StockBatch.id == batch_id))
    ).scalars().first()
    if not batch:
        raise HTTPException(status_code=404, detail="Stock batch not found")

    # Enforce stage-level sign-off privilege!
    stage = (
        await db.execute(select(QCWorkflowStage).where(QCWorkflowStage.stage_code == batch.qc_stage_code))
    ).scalars().first()
    role_name = current_user.role.name if current_user.role else "NONE"
    if stage and role_name != "ADMIN":
        allowed = list(stage.allowed_signoff_roles or ["ADMIN", "QUALITY_LAB"])
        if role_name not in allowed:
            raise HTTPException(
                status_code=403,
                detail=f"Role '{role_name}' cannot sign off QC stage '{stage.stage_name}'. Allowed: {', '.join(allowed)}",
            )

    engine = DecisionRulesEngine(db)
    outcome = engine.evaluate_quality_gate(batch.item, payload.measurements) if batch.item else None

    for m in (outcome.measurements if outcome else []):
        db.add(
            LabResult(
                ocr_document_id=batch.ocr_document_id,
                batch_id=batch.id,
                item_id=batch.item_id,
                parameter_name=m["parameter"],
                measured_value=float(m["measured"]),
                min_threshold=m.get("min"),
                max_threshold=m.get("max"),
                is_within_spec=bool(m["is_within_spec"]),
            )
        )

    passed = (outcome.passed if outcome else True) or payload.force_release
    prev_wh_id = batch.warehouse_id

    if passed:
        main_wh = (
            await db.execute(select(Warehouse).where(Warehouse.warehouse_type == WarehouseType.MAIN, Warehouse.is_active == True))  # noqa: E712
        ).scalars().first()
        opt_bin = await pick_optimal_bin(db, batch.item, WarehouseType.MAIN, batch.quantity)
        if main_wh:
            batch.warehouse_id = main_wh.id
        if opt_bin:
            batch.bin_id = opt_bin.id
        batch.conformity_status = ConformityStatus.CONFORMING
        batch.block_reason = None
        db.add(
            StockTransfer(
                batch_id=batch.id,
                from_warehouse_id=prev_wh_id,
                to_warehouse_id=batch.warehouse_id,
                quantity=batch.quantity,
                reason=TransferReason.QUALITY_RELEASE,
                performed_by=current_user.full_name,
                notes=payload.notes or f"Internal Lab QC PASSED for stage {batch.qc_stage_code} -> {opt_bin.code if opt_bin else 'MAIN'}",
            )
        )
        action = "INTERNAL_QC_RELEASE"
        summary = f"Internal QC PASSED for {batch.lot_number} (stage {batch.qc_stage_code}) -> Released to {opt_bin.code if opt_bin else 'MAIN'}"
    else:
        viol_txt = "; ".join(
            f"{v['parameter'].upper()}={v['measured']} (spec {v['min']}..{v['max']})"
            for v in (outcome.violations if outcome else [])
        )
        batch.conformity_status = ConformityStatus.BLOCKED
        batch.block_reason = f"Internal QC Failed ({batch.qc_stage_code}): {viol_txt}"
        action = "INTERNAL_QC_FAIL"
        summary = f"Internal QC FAILED for {batch.lot_number} (stage {batch.qc_stage_code}): {viol_txt}"

    await record_audit(
        db,
        user=current_user,
        action=action,
        entity_type="StockBatch",
        entity_id=batch.lot_number,
        summary=summary,
        details={"stage": batch.qc_stage_code, "measurements": payload.measurements, "passed": passed},
    )
    await db.commit()
    db.expire_all()
    refreshed = (
        await db.execute(
            select(StockBatch)
            .execution_options(populate_existing=True)
            .options(*_batch_load_options())
            .where(StockBatch.id == batch_id)
        )
    ).scalars().one()
    return _serialize_batch(refreshed)


# ---------------------------------------------------------------------------
# GMP / ISO 22000 Batch Genealogy Tree & 1-Click Downstream Recall
# ---------------------------------------------------------------------------

def _to_genealogy_node(b: StockBatch, depth: int) -> GenealogyNodeRead:
    unit_price = b.item.standard_unit_price if b.item else 0.0
    return GenealogyNodeRead(
        batch_id=b.id,
        lot_number=b.lot_number,
        item_sku=b.item.sku if b.item else "UNKNOWN",
        item_name=b.item.name if b.item else "Item",
        item_category=b.item.category.value if b.item else "RAW_MATERIAL",
        qc_stage_code=b.qc_stage_code or "INCOMING_RAW",
        quantity=b.quantity,
        unit_of_measure=b.item.unit_of_measure if b.item else "u",
        estimated_value=round(b.quantity * unit_price, 2),
        warehouse_code=b.warehouse.code if b.warehouse else "",
        warehouse_type=b.warehouse.warehouse_type.value if b.warehouse else "MAIN",
        bin_code=b.bin.code if b.bin else None,
        conformity_status=b.conformity_status.value,
        expiry_date=b.expiry_date,
        parent_batch_ids=list(b.parent_batch_ids or []),
        depth=depth,
    )


async def _compute_genealogy(
    db: AsyncSession, batch_id: int
) -> tuple[StockBatch, BatchGenealogyRead, list[StockBatch]]:
    all_batches = (
        await db.execute(
            select(StockBatch).options(
                selectinload(StockBatch.item),
                selectinload(StockBatch.warehouse),
                selectinload(StockBatch.bin),
            )
        )
    ).scalars().all()
    by_id = {b.id: b for b in all_batches}
    focal = by_id.get(batch_id)
    if not focal:
        raise HTTPException(status_code=404, detail="Stock batch not found")

    # Build child adjacency map: parent_id -> [child batches]
    children_map: dict[int, list[StockBatch]] = {}
    for b in all_batches:
        for pid in (b.parent_batch_ids or []):
            children_map.setdefault(int(pid), []).append(b)

    # 1. BFS Upstream (Ancestors)
    upstream_nodes: list[GenealogyNodeRead] = []
    seen_up: set[int] = {focal.id}
    up_queue: list[tuple[StockBatch, int]] = [(focal, 0)]
    upstream_batches_raw: list[StockBatch] = []
    while up_queue:
        cur, d = up_queue.pop(0)
        for pid in (cur.parent_batch_ids or []):
            p = by_id.get(int(pid))
            if p and p.id not in seen_up:
                seen_up.add(p.id)
                upstream_batches_raw.append(p)
                upstream_nodes.append(_to_genealogy_node(p, d - 1))
                up_queue.append((p, d - 1))
    upstream_nodes.sort(key=lambda n: (n.depth, n.batch_id))

    # 2. BFS Downstream (Descendants)
    downstream_nodes: list[GenealogyNodeRead] = []
    downstream_batches_raw: list[StockBatch] = []
    seen_down: set[int] = {focal.id}
    down_queue: list[tuple[StockBatch, int]] = [(focal, 0)]
    while down_queue:
        cur, d = down_queue.pop(0)
        for ch in children_map.get(cur.id, []):
            if ch.id not in seen_down:
                seen_down.add(ch.id)
                downstream_batches_raw.append(ch)
                downstream_nodes.append(_to_genealogy_node(ch, d + 1))
                down_queue.append((ch, d + 1))
    downstream_nodes.sort(key=lambda n: (n.depth, n.batch_id))

    # 3. Originating Supplier Purchase Orders (from focal + all upstream raw lots)
    po_ids = {b.po_id for b in [focal, *upstream_batches_raw] if b.po_id}
    origin_pos: list[GenealogyOriginPO] = []
    if po_ids:
        pos = (
            await db.execute(
                select(PurchaseOrder)
                .options(selectinload(PurchaseOrder.supplier))
                .where(PurchaseOrder.id.in_(po_ids))
            )
        ).scalars().all()
        po_map = {p.id: p for p in pos}
        for b in [focal, *upstream_batches_raw]:
            if b.po_id and b.po_id in po_map:
                po = po_map[b.po_id]
                origin_pos.append(
                    GenealogyOriginPO(
                        po_id=po.id,
                        po_number=po.po_number,
                        supplier_name=po.supplier.name if po.supplier else "Supplier",
                        order_date=po.order_date,
                        linked_lot_number=b.lot_number,
                    )
                )

    # 4. Impacted B2B Customer AR Invoices (linked to focal or any downstream lot)
    impacted_ids = {focal.id, *(b.id for b in downstream_batches_raw)}
    ar_invs = (
        await db.execute(
            select(CustomerInvoice).options(selectinload(CustomerInvoice.customer))
        )
    ).scalars().all()
    impacted_customers: list[GenealogyImpactedCustomer] = []
    for ar in ar_invs:
        shipped = {int(x) for x in (ar.shipped_batch_ids or [])}
        overlap = shipped.intersection(impacted_ids)
        if overlap:
            impacted_customers.append(
                GenealogyImpactedCustomer(
                    invoice_id=ar.id,
                    invoice_number=ar.invoice_number,
                    customer_id=ar.customer_id,
                    customer_name=ar.customer.name if ar.customer else "Customer",
                    customer_email=ar.customer.email if ar.customer else None,
                    total_amount=ar.total_amount,
                    invoice_date=ar.invoice_date,
                    linked_lot_numbers=[by_id[bid].lot_number for bid in sorted(overlap) if bid in by_id],
                )
            )

    recall_targets = [
        b
        for b in [focal, *downstream_batches_raw]
        if b.conformity_status not in (ConformityStatus.DESTROYED, ConformityStatus.RECYCLED)
    ]
    total_exp = round(
        sum(b.quantity * (b.item.standard_unit_price if b.item else 0.0) for b in recall_targets), 2
    )

    summary = BatchGenealogyRead(
        focal_batch=_to_genealogy_node(focal, 0),
        origin_pos=origin_pos,
        upstream_batches=upstream_nodes,
        downstream_batches=downstream_nodes,
        impacted_customers=impacted_customers,
        recallable_batch_count=len(recall_targets),
        total_exposure_value=total_exp,
    )
    return focal, summary, downstream_batches_raw


@router.get("/batches/{batch_id}/genealogy", response_model=BatchGenealogyRead)
async def get_batch_genealogy(
    batch_id: int,
    _user: User = Depends(require_permission("inventory")),
    db: AsyncSession = Depends(get_db),
):
    """Full Upstream & Downstream GMP/ISO 22000 Traceability Tree (Supplier PO -> Raw -> Semi -> Final -> Customer AR)."""
    _, summary, _ = await _compute_genealogy(db, batch_id)
    return summary


@router.post("/batches/{batch_id}/recall", response_model=BatchRecallResponse)
async def execute_batch_gmp_recall(
    batch_id: int,
    payload: BatchRecallRequest,
    current_user: User = Depends(require_permission("quality_disposition")),
    db: AsyncSession = Depends(get_db),
):
    """
    1-Click GMP Recall: Immediately quarantines the focal lot AND every linked downstream
    Semi-Finished & Finished Product lot into BLOCKING_ZONE, logging transfers & compliance audit trail.
    """
    focal, summary, downstream_raw = await _compute_genealogy(db, batch_id)

    blocking_wh = (
        await db.execute(
            select(Warehouse).where(
                Warehouse.warehouse_type == WarehouseType.BLOCKING_ZONE,
                Warehouse.is_active == True,  # noqa: E712
            )
        )
    ).scalars().first()
    if not blocking_wh:
        raise HTTPException(status_code=400, detail="No active BLOCKING_ZONE warehouse configured")

    blk_bin = await pick_optimal_bin(db, focal.item, WarehouseType.BLOCKING_ZONE, 1.0)

    candidates = ([focal] if payload.include_current else []) + downstream_raw
    recalled_lots: list[str] = []
    total_val = 0.0

    for b in candidates:
        if b.conformity_status in (ConformityStatus.DESTROYED, ConformityStatus.RECYCLED):
            continue
        prev_wh_id = b.warehouse_id
        b.warehouse_id = blocking_wh.id
        if blk_bin:
            b.bin_id = blk_bin.id
        b.conformity_status = ConformityStatus.BLOCKED
        b.block_reason = f"GMP RECALL (Origin {focal.lot_number}): {payload.reason}"

        db.add(
            StockTransfer(
                batch_id=b.id,
                from_warehouse_id=prev_wh_id,
                to_warehouse_id=blocking_wh.id,
                quantity=b.quantity,
                reason=TransferReason.QUALITY_BLOCK,
                performed_by=current_user.full_name,
                notes=f"1-Click GMP Recall triggered from {focal.lot_number}: {payload.reason}",
            )
        )
        recalled_lots.append(b.lot_number)
        total_val += b.quantity * (b.item.standard_unit_price if b.item else 0.0)

    total_val = round(total_val, 2)
    await record_audit(
        db,
        user=current_user,
        action="GMP_BATCH_RECALL",
        entity_type="StockBatch",
        entity_id=focal.lot_number,
        summary=f"Executed 1-Click GMP Recall from {focal.lot_number}: quarantined {len(recalled_lots)} lot(s) ({total_val:,.2f} DA) -> {blocking_wh.code}",
        details={
            "reason": payload.reason,
            "recalled_lots": recalled_lots,
            "impacted_customers": [
                {"invoice": c.invoice_number, "customer": c.customer_name, "email": c.customer_email}
                for c in summary.impacted_customers
            ],
        },
    )
    await db.commit()

    return BatchRecallResponse(
        root_lot_number=focal.lot_number,
        reason=payload.reason,
        recalled_count=len(recalled_lots),
        recalled_lot_numbers=recalled_lots,
        total_quarantined_value=total_val,
        impacted_customers=summary.impacted_customers,
        blocking_zone_code=blocking_wh.code,
    )
