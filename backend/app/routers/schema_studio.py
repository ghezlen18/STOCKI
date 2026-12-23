"""
Multi-Industry Schema Studio Router (`/api/schema`).

- Read endpoints (`GET /api/schema/fields`, `GET /api/schema/profile`) are accessible to all
  authenticated users so every department's UI dynamically renders the right columns & forms.
- Write endpoints (`POST/PATCH/DELETE /api/schema/fields`, `POST /api/schema/apply-preset`,
  `PATCH /api/schema/profile`) require `schema_manage` permission (ADMIN only — 403 Forbidden
  for all other roles) and log every schema mutation in the immutable Audit Trail.
"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import asc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import CustomFieldDefinition, QCWorkflowStage, SystemRule, User
from app.schemas import (
    ApplyPresetRequest,
    CompanyProfileRead,
    CustomFieldCreate,
    CustomFieldRead,
    CustomFieldUpdate,
    IndustryPresetRead,
    QCWorkflowStageCreate,
    QCWorkflowStageRead,
    QCWorkflowStageUpdate,
)
from app.security import get_current_user, record_audit, require_permission
from app.services.custom_fields import INDUSTRY_PRESETS

router = APIRouter(prefix="/api/schema", tags=["Schema Studio & Multi-Industry Customization"])


@router.get("/fields", response_model=list[CustomFieldRead])
async def list_custom_fields(
    entity_type: Optional[str] = None,
    include_inactive: bool = False,
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List dynamic custom table attributes (optionally filtered by entity_type)."""
    stmt = select(CustomFieldDefinition).order_by(
        asc(CustomFieldDefinition.entity_type),
        asc(CustomFieldDefinition.display_order),
        asc(CustomFieldDefinition.id),
    )
    if entity_type:
        stmt = stmt.where(CustomFieldDefinition.entity_type == entity_type.upper())
    if not include_inactive:
        stmt = stmt.where(CustomFieldDefinition.is_active == True)  # noqa: E712
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post("/fields", response_model=CustomFieldRead, status_code=201)
async def create_custom_field(
    payload: CustomFieldCreate,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: Add a new custom attribute column to any ERP entity table."""
    dup = (
        await db.execute(
            select(CustomFieldDefinition).where(
                CustomFieldDefinition.entity_type == payload.entity_type,
                CustomFieldDefinition.field_key == payload.field_key,
            )
        )
    ).scalars().first()
    if dup:
        raise HTTPException(
            status_code=409,
            detail=f"Attribute '{payload.field_key}' already exists on {payload.entity_type}",
        )

    roles = list(dict.fromkeys(["ADMIN", *(payload.allowed_edit_roles or [])]))
    field = CustomFieldDefinition(
        entity_type=payload.entity_type,
        field_key=payload.field_key,
        label=payload.label,
        field_type=payload.field_type,
        options=payload.options,
        unit=payload.unit,
        is_required=payload.is_required,
        show_in_table=payload.show_in_table,
        allowed_edit_roles=roles,
        display_order=payload.display_order,
        is_active=True,
    )
    db.add(field)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="SCHEMA_FIELD_CREATE",
        entity_type="CustomFieldDefinition",
        entity_id=f"{field.entity_type}.{field.field_key}",
        summary=f"Added custom attribute '{field.label}' ({field.field_type}) to {field.entity_type} table",
        details={"allowed_edit_roles": roles, "show_in_table": field.show_in_table},
    )
    await db.commit()
    await db.refresh(field)
    return field


@router.patch("/fields/{field_id}", response_model=CustomFieldRead)
async def update_custom_field(
    field_id: int,
    payload: CustomFieldUpdate,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: Update label, options, table visibility, or field-level edit roles."""
    field = (
        await db.execute(select(CustomFieldDefinition).where(CustomFieldDefinition.id == field_id))
    ).scalars().first()
    if not field:
        raise HTTPException(status_code=404, detail="Custom field definition not found")

    changes = payload.model_dump(exclude_unset=True)
    if "allowed_edit_roles" in changes and changes["allowed_edit_roles"] is not None:
        changes["allowed_edit_roles"] = list(dict.fromkeys(["ADMIN", *changes["allowed_edit_roles"]]))

    for k, v in changes.items():
        setattr(field, k, v)

    await record_audit(
        db,
        user=current_user,
        action="SCHEMA_FIELD_UPDATE",
        entity_type="CustomFieldDefinition",
        entity_id=f"{field.entity_type}.{field.field_key}",
        summary=f"Updated custom attribute '{field.label}' on {field.entity_type}",
        details=changes,
    )
    await db.commit()
    await db.refresh(field)
    return field


@router.delete("/fields/{field_id}", status_code=204)
async def delete_custom_field(
    field_id: int,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: Permanently remove a custom attribute definition."""
    field = (
        await db.execute(select(CustomFieldDefinition).where(CustomFieldDefinition.id == field_id))
    ).scalars().first()
    if not field:
        raise HTTPException(status_code=404, detail="Custom field definition not found")

    ref = f"{field.entity_type}.{field.field_key}"
    label = field.label
    await db.delete(field)
    await record_audit(
        db,
        user=current_user,
        action="SCHEMA_FIELD_DELETE",
        entity_type="CustomFieldDefinition",
        entity_id=ref,
        summary=f"Deleted custom attribute '{label}' ({ref})",
    )
    await db.commit()


@router.get("/profile", response_model=CompanyProfileRead)
async def get_company_profile(
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return active industry profile, organization name, and available multi-industry presets."""
    rules = (
        await db.execute(
            select(SystemRule).where(SystemRule.rule_key.in_(["industry_profile", "company_name"]))
        )
    ).scalars().all()
    rmap = {r.rule_key: r.value for r in rules}
    presets = [
        IndustryPresetRead(
            key=k,
            name=v["name"],
            description=v["description"],
            badge=v["badge"],
            field_count=len(v["fields"]),
            sample_fields=[f"{f['entity_type']}: {f['label']}" for f in v["fields"][:4]],
        )
        for k, v in INDUSTRY_PRESETS.items()
    ]
    return CompanyProfileRead(
        industry_profile=rmap.get("industry_profile", "FOOD_BEVERAGE"),
        company_name=rmap.get("company_name", "MRIGLA Industrial Group"),
        presets=presets,
    )


@router.post("/apply-preset", response_model=list[CustomFieldRead])
async def apply_industry_preset(
    payload: ApplyPresetRequest,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: One-click adapt MRIGLA's table attributes to Food, Pharma, Industrial, or Cosmetics."""
    preset = INDUSTRY_PRESETS.get(payload.preset_key)
    if not preset:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown industry preset '{payload.preset_key}'. Available: {list(INDUSTRY_PRESETS.keys())}",
        )

    if payload.replace_existing:
        existing_all = (await db.execute(select(CustomFieldDefinition))).scalars().all()
        for f in existing_all:
            f.is_active = False

    added = 0
    for idx, fdef in enumerate(preset["fields"]):
        existing = (
            await db.execute(
                select(CustomFieldDefinition).where(
                    CustomFieldDefinition.entity_type == fdef["entity_type"],
                    CustomFieldDefinition.field_key == fdef["field_key"],
                )
            )
        ).scalars().first()
        if existing:
            existing.label = fdef["label"]
            existing.field_type = fdef["field_type"]
            existing.options = fdef.get("options", [])
            existing.show_in_table = fdef.get("show_in_table", True)
            existing.allowed_edit_roles = fdef.get("allowed_edit_roles", ["ADMIN"])
            existing.is_active = True
            existing.display_order = idx + 1
        else:
            db.add(
                CustomFieldDefinition(
                    entity_type=fdef["entity_type"],
                    field_key=fdef["field_key"],
                    label=fdef["label"],
                    field_type=fdef["field_type"],
                    options=fdef.get("options", []),
                    unit=fdef.get("unit"),
                    is_required=fdef.get("is_required", False),
                    show_in_table=fdef.get("show_in_table", True),
                    allowed_edit_roles=fdef.get("allowed_edit_roles", ["ADMIN"]),
                    display_order=idx + 1,
                    is_active=True,
                )
            )
            added += 1

    # Sync customizable QC Workflow Stages from the selected industry preset
    if payload.replace_existing:
        existing_stages = (await db.execute(select(QCWorkflowStage))).scalars().all()
        for st in existing_stages:
            st.is_active = False

    for st_def in preset.get("qc_stages") or []:
        ex_st = (
            await db.execute(
                select(QCWorkflowStage).where(QCWorkflowStage.stage_code == st_def["stage_code"])
            )
        ).scalars().first()
        if ex_st:
            ex_st.stage_name = st_def["stage_name"]
            ex_st.stage_order = st_def["stage_order"]
            ex_st.applies_to_category = st_def["applies_to_category"]
            ex_st.auto_quarantine = st_def["auto_quarantine"]
            ex_st.allowed_signoff_roles = st_def["allowed_signoff_roles"]
            ex_st.required_parameters = st_def.get("required_parameters", [])
            ex_st.is_active = True
        else:
            db.add(
                QCWorkflowStage(
                    stage_code=st_def["stage_code"],
                    stage_name=st_def["stage_name"],
                    stage_order=st_def["stage_order"],
                    applies_to_category=st_def["applies_to_category"],
                    auto_quarantine=st_def["auto_quarantine"],
                    requires_lab_test=True,
                    allowed_signoff_roles=st_def["allowed_signoff_roles"],
                    required_parameters=st_def.get("required_parameters", []),
                    is_active=True,
                )
            )

    # Update industry_profile rule
    prof_rule = (
        await db.execute(select(SystemRule).where(SystemRule.rule_key == "industry_profile"))
    ).scalars().first()
    if prof_rule:
        prof_rule.value = payload.preset_key
    else:
        db.add(
            SystemRule(
                rule_key="industry_profile",
                category="SCHEMA",
                label="Active Industry Template Profile",
                value=payload.preset_key,
                value_type="string",
            )
        )

    await record_audit(
        db,
        user=current_user,
        action="SCHEMA_PRESET_APPLIED",
        entity_type="SystemRule",
        entity_id=payload.preset_key,
        summary=f"Applied '{preset['name']}' industry schema preset ({added} new attributes, replace={payload.replace_existing})",
        details={"preset_key": payload.preset_key, "replace_existing": payload.replace_existing},
    )
    await db.commit()

    res = await db.execute(
        select(CustomFieldDefinition)
        .where(CustomFieldDefinition.is_active == True)  # noqa: E712
        .order_by(asc(CustomFieldDefinition.entity_type), asc(CustomFieldDefinition.display_order))
    )
    return list(res.scalars().all())


# ---------------------------------------------------------------------------
# Admin-Customizable Multi-Stage QC & Production Workflow Stages
# ---------------------------------------------------------------------------

@router.get("/qc-stages", response_model=list[QCWorkflowStageRead])
async def list_qc_stages(
    include_inactive: bool = False,
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List configured Quality Control workflow stages (ordered by stage_order)."""
    stmt = select(QCWorkflowStage).order_by(asc(QCWorkflowStage.stage_order), asc(QCWorkflowStage.id))
    if not include_inactive:
        stmt = stmt.where(QCWorkflowStage.is_active == True)  # noqa: E712
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post("/qc-stages", response_model=QCWorkflowStageRead, status_code=201)
async def create_qc_stage(
    payload: QCWorkflowStageCreate,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: Define a new Quality Control / Production intervention stage."""
    dup = (
        await db.execute(select(QCWorkflowStage).where(QCWorkflowStage.stage_code == payload.stage_code))
    ).scalars().first()
    if dup:
        raise HTTPException(status_code=409, detail=f"QC stage '{payload.stage_code}' already exists")

    roles = list(dict.fromkeys(["ADMIN", *(payload.allowed_signoff_roles or ["QUALITY_LAB"])]))
    stage = QCWorkflowStage(
        stage_code=payload.stage_code,
        stage_name=payload.stage_name,
        stage_order=payload.stage_order,
        applies_to_category=payload.applies_to_category,
        auto_quarantine=payload.auto_quarantine,
        requires_lab_test=payload.requires_lab_test,
        allowed_signoff_roles=roles,
        required_parameters=payload.required_parameters,
        description=payload.description,
        is_active=True,
    )
    db.add(stage)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="QC_STAGE_CREATE",
        entity_type="QCWorkflowStage",
        entity_id=stage.stage_code,
        summary=f"Created QC workflow stage '{stage.stage_name}' (order {stage.stage_order}, auto_quarantine={stage.auto_quarantine})",
        details={"allowed_signoff_roles": roles, "required_parameters": stage.required_parameters},
    )
    await db.commit()
    await db.refresh(stage)
    return stage


@router.patch("/qc-stages/{stage_id}", response_model=QCWorkflowStageRead)
async def update_qc_stage(
    stage_id: int,
    payload: QCWorkflowStageUpdate,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: Edit a QC stage's name, order, auto-quarantine flag, sign-off roles, or required metrics."""
    stage = (await db.execute(select(QCWorkflowStage).where(QCWorkflowStage.id == stage_id))).scalars().first()
    if not stage:
        raise HTTPException(status_code=404, detail="QC workflow stage not found")

    changes = payload.model_dump(exclude_unset=True)
    if "allowed_signoff_roles" in changes and changes["allowed_signoff_roles"] is not None:
        changes["allowed_signoff_roles"] = list(dict.fromkeys(["ADMIN", *changes["allowed_signoff_roles"]]))
    for k, v in changes.items():
        setattr(stage, k, v)

    await record_audit(
        db,
        user=current_user,
        action="QC_STAGE_UPDATE",
        entity_type="QCWorkflowStage",
        entity_id=stage.stage_code,
        summary=f"Updated QC workflow stage '{stage.stage_name}'",
        details=changes,
    )
    await db.commit()
    await db.refresh(stage)
    return stage


@router.delete("/qc-stages/{stage_id}", status_code=204)
async def delete_qc_stage(
    stage_id: int,
    current_user: User = Depends(require_permission("schema_manage")),
    db: AsyncSession = Depends(get_db),
):
    """ADMIN ONLY: Delete a QC workflow stage."""
    stage = (await db.execute(select(QCWorkflowStage).where(QCWorkflowStage.id == stage_id))).scalars().first()
    if not stage:
        raise HTTPException(status_code=404, detail="QC workflow stage not found")
    code, name = stage.stage_code, stage.stage_name
    await db.delete(stage)
    await record_audit(
        db,
        user=current_user,
        action="QC_STAGE_DELETE",
        entity_type="QCWorkflowStage",
        entity_id=code,
        summary=f"Deleted QC workflow stage '{name}' ({code})",
    )
    await db.commit()
