from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.models import Item, OCRDocType, QualitySpec, Supplier, SystemRule, User, Warehouse
from app.schemas import (
    ItemCreate,
    ItemRead,
    ItemUpdate,
    OCRConfigRead,
    OCRConfigUpdate,
    OCRSelfTestResult,
    QualitySpecCreate,
    QualitySpecRead,
    SupplierCreate,
    SupplierRead,
    SupplierUpdate,
    SystemRuleRead,
    SystemRuleUpdate,
    WarehouseCreate,
    WarehouseRead,
    WarehouseUpdate,
)
from app.security import get_current_user, record_audit, require_permission
from app.services.custom_fields import validate_custom_attributes_write
from app.services.ocr_service import OCRService, check_provider_readiness
from app.tasks.ocr_tasks import load_ocr_runtime_config

router = APIRouter(prefix="/api/master", tags=["Master Data & Rules"])


@router.get("/suppliers", response_model=list[SupplierRead])
async def list_suppliers(
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Supplier).order_by(Supplier.name))
    return list(res.scalars().all())


@router.post("/suppliers", response_model=SupplierRead, status_code=201)
async def create_supplier(
    payload: SupplierCreate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    data = payload.model_dump()
    data["custom_attributes"] = await validate_custom_attributes_write(
        db, current_user, "SUPPLIER", data.get("custom_attributes"), {}
    )
    sup = Supplier(**data)
    db.add(sup)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="SUPPLIER_CREATE",
        entity_type="Supplier",
        entity_id=sup.code,
        summary=f"Added supplier {sup.name} ({sup.code})",
    )
    await db.commit()
    await db.refresh(sup)
    return sup


@router.patch("/suppliers/{supplier_id}", response_model=SupplierRead)
async def update_supplier(
    supplier_id: int,
    payload: SupplierUpdate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    sup = (await db.execute(select(Supplier).where(Supplier.id == supplier_id))).scalars().first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    changes = payload.model_dump(exclude_unset=True)
    if "custom_attributes" in changes:
        changes["custom_attributes"] = await validate_custom_attributes_write(
            db, current_user, "SUPPLIER", changes["custom_attributes"], sup.custom_attributes
        )
    for k, v in changes.items():
        setattr(sup, k, v)
    await record_audit(
        db,
        user=current_user,
        action="SUPPLIER_UPDATE",
        entity_type="Supplier",
        entity_id=sup.code,
        summary=f"Updated supplier {sup.name} ({sup.code})",
        details=changes,
    )
    await db.commit()
    await db.refresh(sup)
    return sup


@router.get("/items", response_model=list[ItemRead])
async def list_items(
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Item).options(selectinload(Item.quality_specs)).order_by(Item.sku)
    )
    return list(res.scalars().all())


@router.post("/items", response_model=ItemRead, status_code=201)
async def create_item(
    payload: ItemCreate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    data = payload.model_dump()
    data["custom_attributes"] = await validate_custom_attributes_write(
        db, current_user, "ITEM", data.get("custom_attributes"), {}
    )
    item = Item(**data)
    db.add(item)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="ITEM_CREATE",
        entity_type="Item",
        entity_id=item.sku,
        summary=f"Created master item {item.sku} — {item.name}",
    )
    await db.commit()
    res = await db.execute(
        select(Item).options(selectinload(Item.quality_specs)).where(Item.id == item.id)
    )
    return res.scalars().one()


@router.patch("/items/{item_id}", response_model=ItemRead)
async def update_item(
    item_id: int,
    payload: ItemUpdate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    item = (await db.execute(select(Item).where(Item.id == item_id))).scalars().first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    changes = payload.model_dump(exclude_unset=True)
    if "custom_attributes" in changes:
        changes["custom_attributes"] = await validate_custom_attributes_write(
            db, current_user, "ITEM", changes["custom_attributes"], item.custom_attributes
        )
    for k, v in changes.items():
        setattr(item, k, v)
    await record_audit(
        db,
        user=current_user,
        action="ITEM_UPDATE",
        entity_type="Item",
        entity_id=item.sku,
        summary=f"Updated item master/specs for {item.sku} — {item.name}",
        details={k: str(v) for k, v in changes.items()},
    )
    await db.commit()
    res = await db.execute(
        select(Item)
        .execution_options(populate_existing=True)
        .options(selectinload(Item.quality_specs))
        .where(Item.id == item_id)
    )
    return res.scalars().one()


@router.post("/items/{item_id}/quality-specs", response_model=QualitySpecRead, status_code=201)
async def add_quality_spec(
    item_id: int,
    payload: QualitySpecCreate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    spec = QualitySpec(item_id=item_id, **payload.model_dump())
    db.add(spec)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="QUALITY_SPEC_ADD",
        entity_type="QualitySpec",
        entity_id=spec.id,
        summary=f"Added custom quality spec '{spec.parameter_name}' on item #{item_id}",
        details=payload.model_dump(),
    )
    await db.commit()
    await db.refresh(spec)
    return spec


@router.delete("/quality-specs/{spec_id}", status_code=204)
async def delete_quality_spec(
    spec_id: int,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    spec = (await db.execute(select(QualitySpec).where(QualitySpec.id == spec_id))).scalars().first()
    if not spec:
        raise HTTPException(status_code=404, detail="Quality spec not found")
    param = spec.parameter_name
    item_id = spec.item_id
    await db.delete(spec)
    await record_audit(
        db,
        user=current_user,
        action="QUALITY_SPEC_DELETE",
        entity_type="QualitySpec",
        entity_id=spec_id,
        summary=f"Removed custom quality spec '{param}' from item #{item_id}",
    )
    await db.commit()


@router.get("/warehouses", response_model=list[WarehouseRead])
async def list_master_warehouses(
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Warehouse).order_by(Warehouse.id))
    return list(res.scalars().all())


@router.post("/warehouses", response_model=WarehouseRead, status_code=201)
async def create_warehouse(
    payload: WarehouseCreate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    data = payload.model_dump()
    data["custom_attributes"] = await validate_custom_attributes_write(
        db, current_user, "WAREHOUSE", data.get("custom_attributes"), {}
    )
    wh = Warehouse(**data)
    db.add(wh)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="WAREHOUSE_CREATE",
        entity_type="Warehouse",
        entity_id=wh.code,
        summary=f"Created warehouse {wh.code} — {wh.name} ({wh.warehouse_type.value})",
    )
    await db.commit()
    await db.refresh(wh)
    return wh


@router.patch("/warehouses/{warehouse_id}", response_model=WarehouseRead)
async def update_warehouse(
    warehouse_id: int,
    payload: WarehouseUpdate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    wh = (await db.execute(select(Warehouse).where(Warehouse.id == warehouse_id))).scalars().first()
    if not wh:
        raise HTTPException(status_code=404, detail="Warehouse not found")
    changes = payload.model_dump(exclude_unset=True)
    if "custom_attributes" in changes:
        changes["custom_attributes"] = await validate_custom_attributes_write(
            db, current_user, "WAREHOUSE", changes["custom_attributes"], wh.custom_attributes
        )
    for k, v in changes.items():
        setattr(wh, k, v)
    await record_audit(
        db,
        user=current_user,
        action="WAREHOUSE_UPDATE",
        entity_type="Warehouse",
        entity_id=wh.code,
        summary=f"Updated warehouse {wh.code} ({wh.name})",
        details=changes,
    )
    await db.commit()
    await db.refresh(wh)
    return wh


@router.get("/rules", response_model=list[SystemRuleRead])
async def list_system_rules(
    _user: User = Depends(require_permission("rules_manage")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(SystemRule)
        .where(SystemRule.category != "OCR_ENGINE")
        .order_by(SystemRule.category, SystemRule.id)
    )
    return list(res.scalars().all())


def _mask_key(key: str) -> Optional[str]:
    if not key:
        return None
    if len(key) <= 8:
        return "****"
    return f"{key[:4]}...{key[-4:]}"


async def _upsert_ocr_rule(db: AsyncSession, key: str, label: str, value: str) -> None:
    res = await db.execute(select(SystemRule).where(SystemRule.rule_key == key))
    row = res.scalars().first()
    if row:
        row.value = value
        row.is_active = True
    else:
        db.add(
            SystemRule(
                rule_key=key,
                category="OCR_ENGINE",
                label=label,
                value=value,
                value_type="string",
                is_active=True,
            )
        )


@router.get("/ocr-config", response_model=OCRConfigRead)
async def get_ocr_config(
    _user: User = Depends(require_permission("rules_manage")),
    db: AsyncSession = Depends(get_db),
):
    cfg = await load_ocr_runtime_config(db)
    return OCRConfigRead(
        provider=cfg.provider,
        model=cfg.model,
        base_url=cfg.base_url,
        has_api_key=bool(cfg.api_key),
        api_key_masked=_mask_key(cfg.api_key),
        readiness=check_provider_readiness(cfg),
    )


@router.put("/ocr-config", response_model=OCRConfigRead)
async def update_ocr_config(
    payload: OCRConfigUpdate,
    current_user: User = Depends(require_permission("rules_manage")),
    db: AsyncSession = Depends(get_db),
):
    valid_providers = {"hybrid", "gemini_vision", "vision_llm", "paddleocr", "docling"}
    prov = payload.provider.strip().lower()
    if prov not in valid_providers:
        raise HTTPException(status_code=400, detail=f"Invalid provider. Choose from: {sorted(valid_providers)}")

    await _upsert_ocr_rule(db, "ocr_provider", "Active OCR Provider", prov)
    if payload.model is not None and payload.model.strip():
        await _upsert_ocr_rule(db, "vision_llm_model", "Vision AI Model", payload.model.strip())
    if payload.base_url is not None and payload.base_url.strip():
        await _upsert_ocr_rule(db, "vision_llm_base_url", "Vision-LLM Base URL", payload.base_url.strip())

    key_changed = False
    if payload.api_key == "__CLEAR__":
        await _upsert_ocr_rule(db, "vision_llm_api_key", "Vision AI API Key", "")
        key_changed = True
    elif payload.api_key is not None and payload.api_key.strip():
        await _upsert_ocr_rule(db, "vision_llm_api_key", "Vision AI API Key", payload.api_key.strip())
        key_changed = True

    await record_audit(
        db,
        user=current_user,
        action="OCR_CONFIG_UPDATE",
        entity_type="SystemRule",
        entity_id="ocr_provider",
        summary=f"Configured OCR engine provider='{prov}', model='{payload.model or 'unchanged'}'",
        details={"provider": prov, "model": payload.model, "api_key_updated": key_changed},
    )
    await db.commit()

    cfg = await load_ocr_runtime_config(db)
    return OCRConfigRead(
        provider=cfg.provider,
        model=cfg.model,
        base_url=cfg.base_url,
        has_api_key=bool(cfg.api_key),
        api_key_masked=_mask_key(cfg.api_key),
        readiness=check_provider_readiness(cfg),
    )


@router.post("/ocr-config/test", response_model=OCRSelfTestResult)
async def test_ocr_config(
    _user: User = Depends(require_permission("rules_manage")),
    db: AsyncSession = Depends(get_db),
):
    cfg = await load_ocr_runtime_config(db)
    upload_dir = Path(settings.UPLOAD_DIR)
    sample = upload_dir / "sample_coa_blocked_po2026_002.png"
    if not sample.exists():
        # Pick any image/file in uploads or create a quick sample text file
        candidates = list(upload_dir.glob("*.png"))
        sample = candidates[0] if candidates else (upload_dir / "self_test_sample.txt")
        if not sample.exists():
            sample.write_text("COA-TEST-01\nPO-2026-002\nBrix: 74.2\npH: 5.1\nMoisture: 24.8", encoding="utf-8")

    service = OCRService(cfg)
    result = service.run_extraction(
        file_path=sample,
        doc_type=OCRDocType.COA,
        po_context={"po_number": "PO-2026-002", "supplier_name": "Nordic BioExtract GmbH"},
    )
    return OCRSelfTestResult(
        provider_used=result.provider_name,
        extraction_mode=result.extraction_mode,
        confidence_score=result.confidence_score,
        latency_ms=result.latency_ms,
        warnings=result.warnings or [],
        sample_file=sample.name,
        extracted_preview=result.extracted_json,
    )


@router.patch("/rules/{rule_id}", response_model=SystemRuleRead)
async def update_system_rule(
    rule_id: int,
    payload: SystemRuleUpdate,
    current_user: User = Depends(require_permission("rules_manage")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(SystemRule).where(SystemRule.id == rule_id))
    rule = res.scalars().first()
    if not rule:
        raise HTTPException(status_code=404, detail="System rule not found")
    old_val = rule.value
    rule.value = payload.value
    if payload.is_active is not None:
        rule.is_active = payload.is_active
    await record_audit(
        db,
        user=current_user,
        action="RULE_UPDATE",
        entity_type="SystemRule",
        entity_id=rule.rule_key,
        summary=f"Updated rule '{rule.rule_key}' from '{old_val}' to '{rule.value}'",
        details={"old_value": old_val, "new_value": rule.value, "is_active": rule.is_active},
    )
    await db.commit()
    await db.refresh(rule)
    return rule
