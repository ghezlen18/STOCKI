"""
Physical Warehouse Storage Optimization & Smart Slotting Engine.

1. ABC Velocity Classification from historical `StockTransfer(CONSUMPTION)`
2. Storage Condition Matching (`AMBIENT`, `DRY_15_20C`, `COLD_2_8C`, `FROZEN`, `HAZMAT`, `QUARANTINE`)
3. Smart Automated Put-Away (`pick_optimal_bin`) used on receipt and internal QC release
4. Warehouse Floor Map Occupancy & Actionable Recommendations (`analyze_storage_optimization`):
   - BUFFER_PUTAWAY: Conforming lot sitting in Buffer Depot -> Main optimal bin
   - VELOCITY_REBALANCE: Fast-moving Class A item sitting in deep back rack -> Dock pick bin
   - CONDITION_MISMATCH: Item storage requirement mismatches current bin condition
   - EXPIRY_WASTE_RISK: Remaining shelf life < projected days of cover
   - OVER_CAPACITY: Bin exceeds 85% max capacity
"""

from __future__ import annotations

from datetime import date
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    ConformityStatus,
    Item,
    StockBatch,
    StockTransfer,
    TransferReason,
    Warehouse,
    WarehouseBin,
    WarehouseType,
)
from app.schemas import (
    BinOccupancyRead,
    StorageOptimizationSummary,
    StorageRecommendation,
)


def infer_item_storage_condition(item: Optional[Item]) -> str:
    """Infer required storage condition from item custom attributes or category."""
    if not item:
        return "AMBIENT"
    attrs = item.custom_attributes or {}
    raw = str(
        attrs.get("pharma_storage_zone")
        or attrs.get("storage_temp")
        or attrs.get("sds_hazard_class")
        or ""
    ).lower()
    if "2–8" in raw or "2-8" in raw or "cold" in raw:
        return "COLD_2_8C"
    if "-18" in raw or "-20" in raw or "frozen" in raw or "ultra-cold" in raw:
        return "FROZEN"
    if "flammable" in raw or "corrosive" in raw or "hazard" in raw or "narcotic" in raw:
        return "HAZMAT"
    if "dry" in raw or "15–20" in raw or "15-20" in raw:
        return "DRY_15_20C"
    # Fruit / sensitive purees benefit from cold chain
    if "puree" in (item.name or "").lower() or "citrus" in (item.name or "").lower():
        return "COLD_2_8C"
    return "AMBIENT"


async def compute_abc_classes(db: AsyncSession) -> tuple[dict[int, str], dict[int, float]]:
    """Classify items into A (top 50% volume), B (next 35%), C (slowest 15%) and return daily demand."""
    batches = (await db.execute(select(StockBatch))).scalars().all()
    transfers = (
        await db.execute(select(StockTransfer).where(StockTransfer.reason == TransferReason.CONSUMPTION))
    ).scalars().all()

    batch_to_item = {b.id: b.item_id for b in batches}
    vol_by_item: dict[int, float] = {}
    for tr in transfers:
        iid = batch_to_item.get(tr.batch_id)
        if iid is not None:
            vol_by_item[iid] = vol_by_item.get(iid, 0.0) + tr.quantity

    total_vol = sum(vol_by_item.values()) or 1.0
    sorted_items = sorted(vol_by_item.items(), key=lambda x: -x[1])
    abc: dict[int, str] = {}
    daily: dict[int, float] = {}
    cum = 0.0
    for idx, (iid, vol) in enumerate(sorted_items):
        daily[iid] = round(vol / 180.0, 2)  # 6 months window
        if idx == 0 or (cum / total_vol) < 0.50:
            abc[iid] = "A"
        elif (cum / total_vol) < 0.85:
            abc[iid] = "B"
        else:
            abc[iid] = "C"
        cum += vol
    return abc, daily


async def pick_optimal_bin(
    db: AsyncSession,
    item: Optional[Item],
    warehouse_type: WarehouseType,
    quantity: float,
    abc_class: str = "B",
) -> Optional[WarehouseBin]:
    """Select the optimal physical bin inside a target warehouse type."""
    bins = (
        await db.execute(
            select(WarehouseBin)
            .join(Warehouse, WarehouseBin.warehouse_id == Warehouse.id)
            .where(
                Warehouse.warehouse_type == warehouse_type,
                WarehouseBin.is_active == True,  # noqa: E712
            )
            .options(selectinload(WarehouseBin.stock_batches))
        )
    ).scalars().all()
    if not bins:
        return None

    desired_cond = (
        "QUARANTINE"
        if warehouse_type == WarehouseType.BLOCKING_ZONE
        else infer_item_storage_condition(item)
    )

    best_bin: Optional[WarehouseBin] = None
    best_score = -1e9
    for b in bins:
        used = sum(
            sb.quantity
            for sb in (b.stock_batches or [])
            if sb.conformity_status in (ConformityStatus.CONFORMING, ConformityStatus.BLOCKED)
        )
        free = b.max_capacity_units - used
        cond_match = (
            100.0
            if b.storage_condition == desired_cond
            else (35.0 if desired_cond in ("AMBIENT", "DRY_15_20C") and b.storage_condition in ("AMBIENT", "DRY_15_20C") else -60.0)
        )
        cap_score = 40.0 if free >= quantity else -50.0
        # Fast movers (A) strongly prefer lowest dock_distance_score (1..3)
        if abc_class == "A":
            dist_score = (11 - b.dock_distance_score) * 5.0
        elif abc_class == "B":
            dist_score = (11 - abs(b.dock_distance_score - 5)) * 2.0
        else:
            dist_score = b.dock_distance_score * 2.0
        score = cond_match + cap_score + dist_score
        if score > best_score:
            best_score = score
            best_bin = b

    return best_bin


async def analyze_storage_optimization(db: AsyncSession) -> StorageOptimizationSummary:
    """Compute live warehouse floor-map occupancy and actionable slotting recommendations."""
    bins = (
        await db.execute(
            select(WarehouseBin)
            .options(
                selectinload(WarehouseBin.warehouse),
                selectinload(WarehouseBin.stock_batches).selectinload(StockBatch.item),
            )
            .where(WarehouseBin.is_active == True)  # noqa: E712
            .order_by(WarehouseBin.warehouse_id, WarehouseBin.dock_distance_score, WarehouseBin.code)
        )
    ).scalars().all()

    batches = (
        await db.execute(
            select(StockBatch)
            .options(
                selectinload(StockBatch.item),
                selectinload(StockBatch.warehouse),
                selectinload(StockBatch.bin),
            )
            .where(StockBatch.quantity > 0)
        )
    ).scalars().all()

    abc_map, daily_map = await compute_abc_classes(db)
    today = date.today()

    # Build bin occupancy cards
    bin_reads: list[BinOccupancyRead] = []
    used_by_bin: dict[int, float] = {}
    for b in bins:
        active_batches = [
            sb
            for sb in (b.stock_batches or [])
            if sb.quantity > 0 and sb.conformity_status in (ConformityStatus.CONFORMING, ConformityStatus.BLOCKED)
        ]
        used = round(sum(sb.quantity for sb in active_batches), 2)
        used_by_bin[b.id] = used
        fill_pct = round((used / b.max_capacity_units) * 100.0, 1) if b.max_capacity_units > 0 else 0.0
        if used <= 0:
            st = "EMPTY"
        elif fill_pct > 85.0:
            st = "OVER_CAPACITY"
        elif fill_pct >= 60.0:
            st = "HIGH"
        else:
            st = "OPTIMAL"

        bin_reads.append(
            BinOccupancyRead(
                bin_id=b.id,
                warehouse_id=b.warehouse_id,
                warehouse_code=b.warehouse.code if b.warehouse else "",
                warehouse_name=b.warehouse.name if b.warehouse else "",
                warehouse_type=b.warehouse.warehouse_type.value if b.warehouse else "MAIN",
                code=b.code,
                zone_name=b.zone_name,
                aisle=b.aisle,
                rack=b.rack,
                level=b.level,
                storage_condition=b.storage_condition,
                dock_distance_score=b.dock_distance_score,
                max_capacity_units=b.max_capacity_units,
                used_units=used,
                fill_pct=fill_pct,
                status=st,
                batches=[
                    {
                        "id": sb.id,
                        "lot_number": sb.lot_number,
                        "sku": sb.item.sku if sb.item else "",
                        "item_name": sb.item.name if sb.item else "",
                        "quantity": sb.quantity,
                        "uom": sb.item.unit_of_measure if sb.item else "",
                        "qc_stage_code": sb.qc_stage_code,
                        "conformity_status": sb.conformity_status.value,
                        "days_until_expiry": (sb.expiry_date - today).days,
                    }
                    for sb in active_batches
                ],
            )
        )

    # Generate actionable recommendations
    recs: list[StorageRecommendation] = []
    main_bins = [b for b in bins if b.warehouse and b.warehouse.warehouse_type == WarehouseType.MAIN]

    for sb in batches:
        if sb.conformity_status != ConformityStatus.CONFORMING:
            continue
        item = sb.item
        if not item:
            continue
        abc = abc_map.get(item.id, "C")
        desired_cond = infer_item_storage_condition(item)
        cur_bin = sb.bin

        # 1. Conforming lot stuck in Inbound BUFFER -> Recommend put-away to optimal MAIN bin
        if sb.warehouse and sb.warehouse.warehouse_type == WarehouseType.BUFFER:
            target = await pick_optimal_bin(db, item, WarehouseType.MAIN, sb.quantity, abc)
            if target:
                recs.append(
                    StorageRecommendation(
                        id=f"BUF-{sb.id}",
                        rec_type="BUFFER_PUTAWAY",
                        priority="HIGH",
                        batch_id=sb.id,
                        lot_number=sb.lot_number,
                        item_sku=item.sku,
                        item_name=item.name,
                        abc_class=abc,
                        current_bin_code=cur_bin.code if cur_bin else "BUFFER",
                        recommended_bin_id=target.id,
                        recommended_bin_code=target.code,
                        title=f"Put away {sb.lot_number} from Buffer → {target.code}",
                        reason=f"Conforming stock ({sb.quantity} {item.unit_of_measure}) is occupying Inbound Receiving Buffer instead of Main Warehouse.",
                        estimated_benefit="Frees dock staging space & enables faster FEFO picking",
                    )
                )
                continue

        # 2. Storage Condition Mismatch (e.g., Cold-Chain item in Ambient rack)
        if cur_bin and desired_cond in ("COLD_2_8C", "FROZEN", "HAZMAT") and cur_bin.storage_condition != desired_cond:
            target = next((mb for mb in main_bins if mb.storage_condition == desired_cond), None)
            if target:
                recs.append(
                    StorageRecommendation(
                        id=f"COND-{sb.id}",
                        rec_type="CONDITION_MISMATCH",
                        priority="HIGH",
                        batch_id=sb.id,
                        lot_number=sb.lot_number,
                        item_sku=item.sku,
                        item_name=item.name,
                        abc_class=abc,
                        current_bin_code=cur_bin.code,
                        recommended_bin_id=target.id,
                        recommended_bin_code=target.code,
                        title=f"Condition mismatch: Move {sb.lot_number} → {target.code} ({desired_cond})",
                        reason=f"Item requires {desired_cond} storage, currently placed in {cur_bin.code} ({cur_bin.storage_condition}).",
                        estimated_benefit="Prevents thermal degradation & GMP/ISO audit non-conformity",
                    )
                )

        # 3. ABC Velocity Rebalance (Class A fast mover placed in deep back rack >= 6)
        if abc == "A" and cur_bin and cur_bin.dock_distance_score >= 6:
            closer = [
                mb
                for mb in main_bins
                if mb.dock_distance_score <= 3
                and mb.id != cur_bin.id
                and (mb.storage_condition == desired_cond or desired_cond in ("AMBIENT", "DRY_15_20C"))
                and (mb.max_capacity_units - used_by_bin.get(mb.id, 0.0)) >= sb.quantity
            ]
            if closer:
                target = sorted(closer, key=lambda x: x.dock_distance_score)[0]
                recs.append(
                    StorageRecommendation(
                        id=f"VEL-{sb.id}",
                        rec_type="VELOCITY_REBALANCE",
                        priority="MEDIUM",
                        batch_id=sb.id,
                        lot_number=sb.lot_number,
                        item_sku=item.sku,
                        item_name=item.name,
                        abc_class=abc,
                        current_bin_code=cur_bin.code,
                        recommended_bin_id=target.id,
                        recommended_bin_code=target.code,
                        title=f"Slotting boost: Move Class-A {sb.lot_number} closer to dock ({cur_bin.code} → {target.code})",
                        reason=f"{item.sku} is a Class-A high-velocity item currently in deep rack {cur_bin.code} (distance {cur_bin.dock_distance_score}/10).",
                        estimated_benefit=f"Cuts forklift picking travel ~{int((cur_bin.dock_distance_score - target.dock_distance_score) * 9)}%",
                    )
                )

        # 4. Expiry-Before-Consumption Risk
        daily = daily_map.get(item.id, 0.0)
        days_left = (sb.expiry_date - today).days
        if daily > 0:
            days_to_consume = sb.quantity / daily
            if 0 < days_left < days_to_consume:
                recs.append(
                    StorageRecommendation(
                        id=f"EXP-{sb.id}",
                        rec_type="EXPIRY_WASTE_RISK",
                        priority="HIGH" if days_left <= 30 else "MEDIUM",
                        batch_id=sb.id,
                        lot_number=sb.lot_number,
                        item_sku=item.sku,
                        item_name=item.name,
                        abc_class=abc,
                        current_bin_code=cur_bin.code if cur_bin else None,
                        recommended_bin_id=None,
                        recommended_bin_code=None,
                        title=f"Expiry risk on {sb.lot_number} ({days_left}d left vs {int(days_to_consume)}d cover)",
                        reason=f"At current burn rate ({daily} {item.unit_of_measure}/d), {round(sb.quantity - daily * days_left, 1)} {item.unit_of_measure} may expire before use.",
                        estimated_benefit="Prioritize FEFO dispatch or schedule extra production run",
                    )
                )

    avg_fill = round(sum(b.fill_pct for b in bin_reads) / len(bin_reads), 1) if bin_reads else 0.0
    overcrowded = sum(1 for b in bin_reads if b.status == "OVER_CAPACITY")
    abc_counts = {"A": 0, "B": 0, "C": 0}
    for cls in abc_map.values():
        abc_counts[cls] = abc_counts.get(cls, 0) + 1

    return StorageOptimizationSummary(
        total_bins=len(bin_reads),
        avg_fill_pct=avg_fill,
        overcrowded_bins=overcrowded,
        recommendations_count=len(recs),
        abc_breakdown=abc_counts,
        bins=bin_reads,
        recommendations=recs,
    )
