"""
Multi-Industry Dynamic Schema Service & Field-Level RBAC Enforcement.

Enforces two layers of security:
1. Schema-Definition Privilege: Only ADMIN (`schema_manage`) can create, modify, delete,
   or apply Industry Presets to custom table attributes.
2. Field-Level Value Edit Privilege: On record create/update, every custom attribute key is
   checked against `CustomFieldDefinition.allowed_edit_roles`. If a department role tries to
   modify a field it does not own (e.g., Procurement editing a Quality-Lab-only field like
   `amm_number` or `sterility_class`), FastAPI raises HTTP 403 Forbidden.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CustomFieldDefinition, User


INDUSTRY_PRESETS: dict[str, dict[str, Any]] = {
    "FOOD_BEVERAGE": {
        "name": "Food, Beverage & Agro-Industrial",
        "description": "Tailored for food factories: storage temperature, allergen tracking, Halal/ISO 22000 certs, cold-chain bays, and Incoterms.",
        "badge": "Agro-Food",
        "qc_stages": [
            {"stage_code": "INCOMING_RAW", "stage_name": "1. Incoming Raw Material QC (Matière Première)", "stage_order": 1, "applies_to_category": "RAW_MATERIAL", "auto_quarantine": False, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["brix", "ph", "moisture"]},
            {"stage_code": "SEMI_FINISHED", "stage_name": "2. In-Process Semi-Finished QC (Produit Semi-Fini)", "stage_order": 2, "applies_to_category": "SEMI_FINISHED", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["ph", "moisture"]},
            {"stage_code": "FINAL_RELEASE", "stage_name": "3. Finished Product Release (Produit Fini)", "stage_order": 3, "applies_to_category": "FINISHED_GOOD", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["ph", "moisture"]},
        ],
        "fields": [
            {
                "entity_type": "ITEM",
                "field_key": "storage_temp",
                "label": "Storage Condition",
                "field_type": "SELECT",
                "options": ["Ambient", "15–20°C Dry", "2–8°C Cold Chain", "-18°C Frozen"],
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT", "QUALITY_LAB"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "allergen_class",
                "label": "Allergen / Hazard Class",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "halal_cert",
                "label": "Compliance / Halal Cert #",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "SUPPLIER",
                "field_key": "iso_certification",
                "label": "Quality Certification (ISO/FSSC)",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT", "QUALITY_LAB"],
            },
            {
                "entity_type": "STOCK_BATCH",
                "field_key": "storage_bay",
                "label": "Cold-Room / Bay Location",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "DEPARTMENT_HEAD", "QUALITY_LAB"],
            },
            {
                "entity_type": "PURCHASE_ORDER",
                "field_key": "incoterm",
                "label": "Incoterm",
                "field_type": "SELECT",
                "options": ["EXW", "FOB", "CIF", "DDP", "Local Delivery"],
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT"],
            },
        ],
    },
    "PHARMACEUTICAL": {
        "name": "Pharmaceutical & Biotech (GMP)",
        "description": "Tailored for pharma labs & manufacturers: AMM registration, API active molecule, 2–8°C cold-chain loggers, sterility class, and GMP audits.",
        "badge": "Pharma GMP",
        "qc_stages": [
            {"stage_code": "INCOMING_RAW", "stage_name": "1. API & Excipient Reception QC (Matière Première)", "stage_order": 1, "applies_to_category": "RAW_MATERIAL", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["purity", "moisture", "ph"]},
            {"stage_code": "SEMI_FINISHED", "stage_name": "2. Bulk / Granulation IPC (Produit Semi-Fini)", "stage_order": 2, "applies_to_category": "SEMI_FINISHED", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["assay", "dissolution", "ph"]},
            {"stage_code": "PACKAGING_QC", "stage_name": "3. Blister & Primary Packaging Control", "stage_order": 3, "applies_to_category": "PACKAGING", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["seal_integrity"]},
            {"stage_code": "FINAL_RELEASE", "stage_name": "4. Final Product QP Release (Libération de Lot)", "stage_order": 4, "applies_to_category": "FINISHED_GOOD", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["assay", "sterility"]},
        ],
        "fields": [
            {
                "entity_type": "ITEM",
                "field_key": "amm_registration",
                "label": "AMM / Regulatory License #",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "active_ingredient",
                "label": "Active Molecule (API)",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB", "PROCUREMENT"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "pharma_storage_zone",
                "label": "GMP Storage Zone",
                "field_type": "SELECT",
                "options": ["Controlled Ambient (15–25°C)", "Cold Chain (2–8°C)", "Ultra-Cold (-20°C)", "Narcotics Vault"],
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "SUPPLIER",
                "field_key": "gmp_certificate_no",
                "label": "EU/ANPP GMP Certificate #",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "STOCK_BATCH",
                "field_key": "sterility_class",
                "label": "Sterility / Cleanroom Class",
                "field_type": "SELECT",
                "options": ["Grade A Sterile", "Grade B", "Grade C", "Non-Sterile Oral"],
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "STOCK_BATCH",
                "field_key": "temp_logger_id",
                "label": "Cold-Chain Temp Logger ID",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "PURCHASE_ORDER",
                "field_key": "import_quota_ref",
                "label": "Ministry Import Program Ref",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT"],
            },
            {
                "entity_type": "CUSTOMER",
                "field_key": "pharmacy_license",
                "label": "Distributor / Hospital License #",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "FINANCE"],
            },
        ],
    },
    "MANUFACTURING_ELECTRONICS": {
        "name": "Industrial Manufacturing & Electronics",
        "description": "Tailored for discrete manufacturing & assembly: HS customs codes, RoHS/CE compliance, alloy/voltage specs, and calibration certificates.",
        "badge": "Industrial",
        "qc_stages": [
            {"stage_code": "INCOMING_RAW", "stage_name": "1. Incoming Components IQC", "stage_order": 1, "applies_to_category": "RAW_MATERIAL", "auto_quarantine": False, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["tolerance"]},
            {"stage_code": "SEMI_FINISHED", "stage_name": "2. Sub-Assembly Bench Test", "stage_order": 2, "applies_to_category": "SEMI_FINISHED", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["voltage"]},
            {"stage_code": "FINAL_RELEASE", "stage_name": "3. Final Calibration & QA Sign-off", "stage_order": 3, "applies_to_category": "FINISHED_GOOD", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["calibration"]},
        ],
        "fields": [
            {
                "entity_type": "ITEM",
                "field_key": "hs_tariff_code",
                "label": "HS Customs Tariff Code",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "PROCUREMENT"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "rohs_ce_compliant",
                "label": "RoHS / CE Certified",
                "field_type": "BOOLEAN",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "tolerance_grade",
                "label": "ISO Tolerance Grade",
                "field_type": "SELECT",
                "options": ["IT6 Precision", "IT7 Standard", "IT8 General", "IPC-A-610 Class 3"],
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "SUPPLIER",
                "field_key": "iso9001_status",
                "label": "ISO 9001 / IATF 16949",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "PROCUREMENT", "QUALITY_LAB"],
            },
            {
                "entity_type": "STOCK_BATCH",
                "field_key": "calibration_cert",
                "label": "Mill / Calibration Cert #",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "PURCHASE_ORDER",
                "field_key": "cost_center",
                "label": "Factory Cost Center",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT", "FINANCE"],
            },
        ],
    },
    "COSMETICS_CHEMICALS": {
        "name": "Cosmetics, Detergents & Chemicals",
        "description": "Tailored for chemical & cosmetic plants: INCI/CAS registry numbers, UN hazard / SDS classes, and dermatological test refs.",
        "badge": "Chem / Cosm",
        "qc_stages": [
            {"stage_code": "INCOMING_RAW", "stage_name": "1. Chemical Raw Material IQC", "stage_order": 1, "applies_to_category": "RAW_MATERIAL", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["ph", "viscosity"]},
            {"stage_code": "SEMI_FINISHED", "stage_name": "2. Bulk Formulation QC (Vrac)", "stage_order": 2, "applies_to_category": "SEMI_FINISHED", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["ph", "viscosity"]},
            {"stage_code": "FINAL_RELEASE", "stage_name": "3. Final Batch Microbiological Release", "stage_order": 3, "applies_to_category": "FINISHED_GOOD", "auto_quarantine": True, "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"], "required_parameters": ["ph", "stability"]},
        ],
        "fields": [
            {
                "entity_type": "ITEM",
                "field_key": "cas_number",
                "label": "CAS / INCI Registry #",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB", "PROCUREMENT"],
            },
            {
                "entity_type": "ITEM",
                "field_key": "sds_hazard_class",
                "label": "GHS / SDS Hazard Class",
                "field_type": "SELECT",
                "options": ["Non-Hazardous", "Flammable (Class 3)", "Corrosive (Class 8)", "Irritant"],
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "STOCK_BATCH",
                "field_key": "sds_doc_ref",
                "label": "Safety Data Sheet (FDS) Ref",
                "field_type": "TEXT",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
            {
                "entity_type": "SUPPLIER",
                "field_key": "reach_compliant",
                "label": "REACH / ISO 22716 GMP",
                "field_type": "BOOLEAN",
                "show_in_table": True,
                "allowed_edit_roles": ["ADMIN", "QUALITY_LAB"],
            },
        ],
    },
}


async def validate_custom_attributes_write(
    db: AsyncSession,
    user: User,
    entity_type: str,
    incoming: dict[str, Any] | None,
    existing: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Validate and merge `custom_attributes` respecting field-level `allowed_edit_roles`.
    Raises HTTP 403 if the user modifies a custom attribute their role is not allowed to edit.
    """
    existing_map = dict(existing or {})
    if incoming is None:
        return existing_map

    role_name = user.role.name if user.role else "NONE"
    is_admin = role_name == "ADMIN" or bool((user.role.permissions or {}).get("*") if user.role else False)

    defs = (
        await db.execute(
            select(CustomFieldDefinition).where(
                CustomFieldDefinition.entity_type == entity_type,
                CustomFieldDefinition.is_active == True,  # noqa: E712
            )
        )
    ).scalars().all()
    defs_by_key = {d.field_key: d for d in defs}

    merged = dict(existing_map)
    for key, new_val in incoming.items():
        old_val = existing_map.get(key)
        if new_val == old_val:
            continue

        field_def = defs_by_key.get(key)
        if field_def is None:
            if not is_admin:
                raise HTTPException(
                    status_code=403,
                    detail=f"Unknown custom attribute '{key}' on {entity_type}. Only ADMIN can define new table attributes.",
                )
            merged[key] = new_val
            continue

        allowed_roles = list(field_def.allowed_edit_roles or ["ADMIN"])
        if not is_admin and role_name not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Role '{role_name}' does not have privilege to edit attribute '{field_def.label}' ({key}). Allowed roles: {', '.join(allowed_roles)}",
            )

        # Light type coercion
        if new_val is None or new_val == "":
            merged.pop(key, None)
        elif field_def.field_type == "NUMBER":
            try:
                merged[key] = float(new_val)
            except (TypeError, ValueError) as exc:
                raise HTTPException(
                    status_code=400, detail=f"Attribute '{field_def.label}' expects a numeric value"
                ) from exc
        elif field_def.field_type == "BOOLEAN":
            merged[key] = bool(new_val) if isinstance(new_val, bool) else str(new_val).lower() in ("true", "1", "yes")
        else:
            merged[key] = str(new_val)

    return merged
