"""
Seed realistic industry-agnostic ERP master data, configurable rules, sample POs,
sample scanned documents (PNG images rendered via Pillow for HITL split-screen preview),
stock batches (Main + Blocking Zone), and invoices.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import (
    AuditLog,
    ConformityStatus,
    CustomFieldDefinition,
    Customer,
    CustomerInvoice,
    InvoiceMatchStatus,
    Item,
    ItemCategory,
    JournalEntry,
    LabResult,
    OCRCorrection,
    OCRDocType,
    OCRDocument,
    OCRStatus,
    POItem,
    POStatus,
    PaymentStatus,
    PurchaseOrder,
    QCWorkflowStage,
    QualitySpec,
    Role,
    StockBatch,
    StockTransfer,
    Supplier,
    SupplierInvoice,
    SystemRule,
    TransferReason,
    User,
    Warehouse,
    WarehouseBin,
    WarehouseType,
)
from app.security import hash_password


def _generate_sample_scan_png(dest: Path, title: str, lines: list[str], accent: tuple[int, int, int]) -> Path:
    """Create a realistic high-resolution scanned document preview image for the HITL viewer."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (900, 1180), color=(252, 252, 250))
    draw = ImageDraw.Draw(img)

    # Outer border & header banner
    draw.rectangle([28, 28, 872, 1152], outline=(210, 215, 224), width=2)
    draw.rectangle([28, 28, 872, 128], fill=accent)
    draw.text((54, 62), title, fill=(255, 255, 255))

    y = 165
    for line in lines:
        if line == "---":
            draw.line([(54, y + 6), (846, y + 6)], fill=(203, 213, 225), width=2)
            y += 24
        else:
            color = (185, 28, 28) if ("OUT OF SPEC" in line or "VARIANCE" in line) else (30, 41, 59)
            draw.text((54, y), line, fill=color)
            y += 32

    # Simulated stamp at bottom right
    draw.rectangle([580, 990, 835, 1085], outline=accent, width=3)
    draw.text((605, 1018), "VERIFIED SCAN", fill=accent)
    draw.text((605, 1044), f"DATE: {date.today().isoformat()}", fill=(100, 116, 139))

    img.save(dest)
    return dest


async def seed_database(db: AsyncSession) -> None:
    existing_rule = (await db.execute(select(SystemRule))).scalars().first()
    if existing_rule:
        return  # Already seeded

    today = date.today()

    # 1. Roles & Users (Full Department RBAC)
    roles = [
        Role(
            name="ADMIN",
            description="System Administrator — full access across all departments, rules engine, audit logs, and user privileges.",
            permissions={
                "*": True,
                "view_all": True,
                "dashboard": True,
                "dock_upload": True,
                "procurement": True,
                "ocr_review": True,
                "ocr_doc_types": ["PURCHASE_ORDER", "DELIVERY_NOTE", "INVOICE", "COA", "CUSTOMS"],
                "inventory": True,
                "quality_disposition": True,
                "finance": True,
                "ai_insights": True,
                "rules_manage": True,
                "schema_manage": True,
                "audit_view": True,
                "users_manage": True,
            },
        ),
        Role(
            name="DEPARTMENT_HEAD",
            description="Chef de Département — cross-department oversight across all operational modules & audit logs.",
            permissions={
                "view_all": True,
                "dashboard": True,
                "dock_upload": True,
                "procurement": True,
                "ocr_review": True,
                "ocr_doc_types": ["PURCHASE_ORDER", "DELIVERY_NOTE", "INVOICE", "COA", "CUSTOMS"],
                "inventory": True,
                "quality_disposition": True,
                "finance": True,
                "ai_insights": True,
                "rules_manage": False,
                "schema_manage": False,
                "audit_view": True,
                "users_manage": False,
            },
        ),
        Role(
            name="PROCUREMENT",
            description="Procurement & Loading Dock — POs, Delivery Note/Customs scans, and dock OCR verification.",
            permissions={
                "view_all": False,
                "dashboard": False,
                "dock_upload": True,
                "procurement": True,
                "ocr_review": True,
                "ocr_doc_types": ["PURCHASE_ORDER", "DELIVERY_NOTE", "CUSTOMS"],
                "inventory": False,
                "quality_disposition": False,
                "finance": False,
                "rules_manage": False,
                "audit_view": False,
                "users_manage": False,
            },
        ),
        Role(
            name="QUALITY_LAB",
            description="Quality Control & Lab — COA scans, lab OCR verification, FEFO inventory & Blocking Zone disposition.",
            permissions={
                "view_all": False,
                "dashboard": False,
                "dock_upload": True,
                "procurement": False,
                "ocr_review": True,
                "ocr_doc_types": ["COA"],
                "inventory": True,
                "quality_disposition": True,
                "finance": False,
                "rules_manage": False,
                "audit_view": False,
                "users_manage": False,
            },
        ),
        Role(
            name="FINANCE",
            description="Finance & Accounts Payable — Supplier invoice scan/upload, HITL review, 3-way match resolution & payment approval.",
            permissions={
                "view_all": False,
                "dashboard": False,
                "dock_upload": True,
                "procurement": False,
                "ocr_review": True,
                "ocr_doc_types": ["INVOICE"],
                "inventory": False,
                "quality_disposition": False,
                "finance": True,
                "ai_insights": True,
                "rules_manage": False,
                "audit_view": False,
                "users_manage": False,
            },
        ),
    ]
    db.add_all(roles)
    await db.flush()

    users = [
        User(
            email="admin@erp-holistic.io",
            full_name="Nadia Mansour",
            department="Administration",
            hashed_password=hash_password("admin123"),
            role_id=roles[0].id,
        ),
        User(
            email="chef@erp-holistic.io",
            full_name="Youssef El Amrani",
            department="Direction / Chef de Département",
            hashed_password=hash_password("chef123"),
            role_id=roles[1].id,
        ),
        User(
            email="dock@erp-holistic.io",
            full_name="Karim Benali",
            department="Procurement & Dock",
            hashed_password=hash_password("dock123"),
            role_id=roles[2].id,
        ),
        User(
            email="qa@erp-holistic.io",
            full_name="Dr. Claire Moreau",
            department="Quality & Lab",
            hashed_password=hash_password("qa123"),
            role_id=roles[3].id,
        ),
        User(
            email="finance@erp-holistic.io",
            full_name="Thomas Weber",
            department="Finance & AP",
            hashed_password=hash_password("finance123"),
            role_id=roles[4].id,
        ),
    ]
    db.add_all(users)
    await db.flush()

    # 2. Configurable Management Rules (Industry-Agnostic)
    db.add_all(
        [
            SystemRule(
                rule_key="qty_tolerance_pct",
                category="MATCHING",
                label="3-Way Match Quantity Tolerance (%)",
                value="2.0",
                value_type="float",
                description="Maximum allowed percentage variance between PO ordered qty, Delivery Note qty, and Invoice qty.",
            ),
            SystemRule(
                rule_key="price_tolerance_pct",
                category="MATCHING",
                label="3-Way Match Price Tolerance (%)",
                value="2.0",
                value_type="float",
                description="Maximum allowed percentage variance between PO unit price/subtotal and Supplier Invoice.",
            ),
            SystemRule(
                rule_key="ocr_confidence_threshold",
                category="OCR",
                label="Minimum Auto-Approve OCR Confidence",
                value="0.85",
                value_type="float",
                description="Documents below this confidence score (0.0-1.0) are routed to the Human-in-the-Loop review queue.",
            ),
            SystemRule(
                rule_key="auto_post_conforming_stock",
                category="INVENTORY",
                label="Auto-Stock Conforming Receipts (FEFO)",
                value="true",
                value_type="bool",
                description="Automatically create MAIN warehouse batches when Delivery Notes/COAs pass all gates.",
            ),
            SystemRule(
                rule_key="auto_approve_matched_invoice",
                category="MATCHING",
                label="Auto-Approve 3-Way Matched Invoices",
                value="true",
                value_type="bool",
                description="Automatically set matched supplier invoices to APPROVED in Finance when no batch is blocked.",
            ),
            SystemRule(
                rule_key="industry_profile",
                category="SCHEMA",
                label="Active Industry Template Profile",
                value="FOOD_BEVERAGE",
                value_type="string",
                description="Active multi-industry template (FOOD_BEVERAGE, PHARMACEUTICAL, MANUFACTURING_ELECTRONICS, COSMETICS_CHEMICALS).",
            ),
            SystemRule(
                rule_key="company_name",
                category="SCHEMA",
                label="Organization Display Name",
                value="MRIGLA Industrial Group",
                value_type="string",
                description="Customizable company name displayed across reports and industry templates.",
            ),
        ]
    )

    # 3. Warehouses
    wh_main = Warehouse(
        code="WH-MAIN-01",
        name="Main Climate-Controlled Warehouse",
        warehouse_type=WarehouseType.MAIN,
        location="Building A — Bays 1-12",
        capacity_units=50000,
    )
    wh_buffer = Warehouse(
        code="WH-BUF-01",
        name="Inbound Receiving Buffer Depot",
        warehouse_type=WarehouseType.BUFFER,
        location="Loading Dock North",
        capacity_units=12000,
    )
    wh_block = Warehouse(
        code="WH-BLK-99",
        name="Quality Quarantine & Blocking Zone",
        warehouse_type=WarehouseType.BLOCKING_ZONE,
        location="Isolated Cage Z — Locked Access",
        capacity_units=8000,
    )
    db.add_all([wh_main, wh_buffer, wh_block])
    await db.flush()

    # 3b. Physical Warehouse Bins (Zones / Aisles / Slots for Storage Optimization)
    bin_dock = WarehouseBin(
        warehouse_id=wh_main.id,
        code="A1-DOCK",
        zone_name="Fast-Pick Dock Bay",
        aisle="A1",
        rack="R1",
        level="L1",
        storage_condition="DRY_15_20C",
        max_capacity_units=2500.0,
        dock_distance_score=1,
    )
    bin_cold = WarehouseBin(
        warehouse_id=wh_main.id,
        code="A2-COLD",
        zone_name="Cold-Chain Chamber (2–8°C)",
        aisle="A2",
        rack="R1",
        level="L1",
        storage_condition="COLD_2_8C",
        max_capacity_units=2200.0,
        dock_distance_score=2,
    )
    bin_ambient = WarehouseBin(
        warehouse_id=wh_main.id,
        code="B1-AMB",
        zone_name="Ambient Pallet Rack",
        aisle="B1",
        rack="R2",
        level="L1",
        storage_condition="AMBIENT",
        max_capacity_units=3000.0,
        dock_distance_score=4,
    )
    bin_deep = WarehouseBin(
        warehouse_id=wh_main.id,
        code="C1-DEEP",
        zone_name="Deep Bulk Reserve Rack",
        aisle="C1",
        rack="R4",
        level="L3",
        storage_condition="DRY_15_20C",
        max_capacity_units=4000.0,
        dock_distance_score=9,
    )
    bin_buf = WarehouseBin(
        warehouse_id=wh_buffer.id,
        code="BUF-01",
        zone_name="Inbound Receiving Staging",
        aisle="D0",
        rack="S1",
        level="L1",
        storage_condition="AMBIENT",
        max_capacity_units=1500.0,
        dock_distance_score=1,
    )
    bin_blk = WarehouseBin(
        warehouse_id=wh_block.id,
        code="BLK-Q1",
        zone_name="Locked Quarantine Cage",
        aisle="Z9",
        rack="Q1",
        level="L1",
        storage_condition="QUARANTINE",
        max_capacity_units=5000.0,
        dock_distance_score=10,
    )
    db.add_all([bin_dock, bin_cold, bin_ambient, bin_deep, bin_buf, bin_blk])
    await db.flush()

    # 4. Suppliers
    sup_agro = Supplier(
        code="SUP-001",
        name="Atlas Agro Ingredients SAS",
        tax_id="FR-845129034",
        email="orders@atlas-agro.eu",
        phone="+33 1 42 88 19 00",
        country="France",
        payment_terms_days=30,
        custom_attributes={"iso_certification": "ISO 22000 / FSSC", "cold_chain_ready": True},
    )
    sup_bio = Supplier(
        code="SUP-002",
        name="Nordic BioExtract GmbH",
        tax_id="DE-298441022",
        email="qa-supply@nordicbio.de",
        phone="+49 40 7781 200",
        country="Germany",
        payment_terms_days=45,
    )
    sup_pack = Supplier(
        code="SUP-003",
        name="MedPack Industrial Solutions",
        tax_id="ES-B66201944",
        email="sales@medpack.es",
        phone="+34 93 512 4401",
        country="Spain",
        payment_terms_days=30,
    )
    db.add_all([sup_agro, sup_bio, sup_pack])
    await db.flush()

    # 5. Items & Quality Specs
    item_cocoa = Item(
        sku="RM-COCOA-01",
        name="Organic Alkalized Cocoa Powder (10-12% Fat)",
        category=ItemCategory.RAW_MATERIAL,
        unit_of_measure="kg",
        standard_unit_price=1250.0,
        min_brix=None,
        max_brix=None,
        min_ph=6.8,
        max_ph=7.4,
        max_moisture=5.0,
        custom_attributes={"storage_temp": "15–20°C Dry", "allergen_class": "None", "halal_cert": "HAL-DZ-2026-104"},
        shelf_life_days=365,
        min_stock_level=300.0,
        requires_coa=True,
    )
    item_syrup = Item(
        sku="RM-GLUC-02",
        name="High-Purity Glucose Syrup DE42",
        category=ItemCategory.RAW_MATERIAL,
        unit_of_measure="kg",
        standard_unit_price=280.0,
        min_brix=78.0,
        max_brix=82.0,
        min_ph=4.5,
        max_ph=5.5,
        max_moisture=20.0,
        shelf_life_days=180,
        min_stock_level=1000.0,
        requires_coa=True,
    )
    item_fruit = Item(
        sku="RM-CITRUS-03",
        name="Concentrated Citrus Puree 65°Bx",
        category=ItemCategory.RAW_MATERIAL,
        unit_of_measure="kg",
        standard_unit_price=620.0,
        min_brix=63.0,
        max_brix=67.0,
        min_ph=2.8,
        max_ph=3.6,
        max_moisture=38.0,
        shelf_life_days=90,
        min_stock_level=500.0,
        requires_coa=True,
    )
    item_foil = Item(
        sku="PK-FOIL-10",
        name="Barrier Laminate Packaging Film (420mm)",
        category=ItemCategory.PACKAGING,
        unit_of_measure="roll",
        standard_unit_price=21500.0,
        max_moisture=2.0,
        shelf_life_days=730,
        min_stock_level=50.0,
        requires_coa=False,
    )
    item_semi = Item(
        sku="SF-COCOA-MIX",
        name="Semi-Finished Blended Cocoa Base (IPC Bulk)",
        category=ItemCategory.SEMI_FINISHED,
        unit_of_measure="kg",
        standard_unit_price=1650.0,
        min_ph=6.5,
        max_ph=7.3,
        max_moisture=6.0,
        shelf_life_days=90,
        min_stock_level=150.0,
        requires_coa=True,
        custom_attributes={"storage_temp": "15–20°C Dry"},
    )
    item_final = Item(
        sku="FG-CHOC-BAR",
        name="MRIGLA Finished Agro-Food Lot (Packaged)",
        category=ItemCategory.FINISHED_GOOD,
        unit_of_measure="units",
        standard_unit_price=420.0,
        min_ph=6.2,
        max_ph=7.2,
        max_moisture=4.5,
        shelf_life_days=365,
        min_stock_level=500.0,
        requires_coa=True,
        custom_attributes={"storage_temp": "15–20°C Dry"},
    )
    db.add_all([item_cocoa, item_syrup, item_fruit, item_foil, item_semi, item_final])
    await db.flush()

    db.add_all(
        [
            QualitySpec(item_id=item_cocoa.id, parameter_name="fat_content", unit="%", min_value=10.0, max_value=12.0),
            QualitySpec(item_id=item_syrup.id, parameter_name="viscosity", unit="cP", min_value=1200.0, max_value=1800.0),
        ]
    )

    # 6. Purchase Orders (Algerian Dinar — DZD / DA)
    po1 = PurchaseOrder(
        po_number="PO-2026-001",
        supplier_id=sup_agro.id,
        order_date=today - timedelta(days=5),
        expected_delivery_date=today,
        currency="DZD",
        total_amount=625000.00,
        status=POStatus.RECEIVED,
        notes="Priority production batch — Cocoa Powder",
    )
    po2 = PurchaseOrder(
        po_number="PO-2026-002",
        supplier_id=sup_bio.id,
        order_date=today - timedelta(days=4),
        expected_delivery_date=today,
        currency="DZD",
        total_amount=840000.00,
        status=POStatus.DISCREPANCY,
        notes="Glucose Syrup delivery — COA moisture & Brix check flagged",
    )
    po3 = PurchaseOrder(
        po_number="PO-2026-003",
        supplier_id=sup_agro.id,
        order_date=today - timedelta(days=2),
        expected_delivery_date=today + timedelta(days=1),
        currency="DZD",
        total_amount=930000.00,
        status=POStatus.DISCREPANCY,
        notes="Citrus Puree — Invoice quantity variance under HITL review",
    )
    po4 = PurchaseOrder(
        po_number="PO-2026-004",
        supplier_id=sup_pack.id,
        order_date=today - timedelta(days=1),
        expected_delivery_date=today + timedelta(days=3),
        currency="DZD",
        total_amount=430000.00,
        status=POStatus.ISSUED,
        notes="Open PO ready for dock scanning & upload testing",
    )
    db.add_all([po1, po2, po3, po4])
    await db.flush()

    db.add_all(
        [
            POItem(po_id=po1.id, item_id=item_cocoa.id, ordered_quantity=500, received_quantity=500, unit_price=1250.0),
            POItem(po_id=po2.id, item_id=item_syrup.id, ordered_quantity=3000, received_quantity=0, unit_price=280.0),
            POItem(po_id=po3.id, item_id=item_fruit.id, ordered_quantity=1500, received_quantity=1500, unit_price=620.0),
            POItem(po_id=po4.id, item_id=item_foil.id, ordered_quantity=20, received_quantity=0, unit_price=21500.0),
        ]
    )

    # 7. Sample Scanned Document Files for Split-Screen HITL Review
    upload_dir = Path(settings.UPLOAD_DIR)
    img_dn1 = _generate_sample_scan_png(
        upload_dir / "sample_dn_po2026_001.png",
        "DELIVERY NOTE — ATLAS AGRO INGREDIENTS SAS",
        [
            "Document Number: DN-2026-0841",
            "Purchase Order:  PO-2026-001",
            f"Delivery Date:   {(today - timedelta(days=1)).isoformat()}",
            "---",
            "Item SKU:        RM-COCOA-01",
            "Description:     Organic Alkalized Cocoa Powder (10-12% Fat)",
            "Delivered Qty:   500.0 kg  (Matches PO: 500.0 kg)",
            "Lot Number:      LOT-COCOA-2601",
            f"Best Before:     {(today + timedelta(days=240)).isoformat()}",
            "---",
            "COA Summary:     pH 7.1 | Moisture 3.6% | Fat 11.2%",
            "Dock Inspection: Seal Intact, Temperature 18.4 C",
        ],
        accent=(15, 118, 110),
    )
    img_coa2 = _generate_sample_scan_png(
        upload_dir / "sample_coa_blocked_po2026_002.png",
        "CERTIFICATE OF ANALYSIS (COA) — NORDIC BIOEXTRACT GMBH",
        [
            "COA Number:      COA-2026-9914",
            "Purchase Order:  PO-2026-002",
            f"Analysis Date:   {today.isoformat()}",
            "---",
            "Material:        RM-GLUC-02 — High-Purity Glucose Syrup DE42",
            "Batch / Lot:     LOT-GLUC-8821",
            "Quantity:        3000.0 kg",
            f"Expiry Date:     {(today + timedelta(days=165)).isoformat()}",
            "---",
            "LAB TEST RESULTS:",
            "  Brix (°Bx):    74.2   [Spec: 78.0 - 82.0]  --> OUT OF SPEC",
            "  pH Value:      5.1    [Spec: 4.5 - 5.5]    --> PASS",
            "  Moisture (%):  24.8   [Spec: max 20.0%]    --> OUT OF SPEC",
            "---",
            "Lab Note: Elevated moisture detected during refractometry.",
        ],
        accent=(185, 28, 28),
    )
    img_inv3 = _generate_sample_scan_png(
        upload_dir / "sample_inv_discrepancy_po2026_003.png",
        "SUPPLIER INVOICE — ATLAS AGRO INGREDIENTS SAS",
        [
            "Invoice Number:  INV-2026-4410",
            "Purchase Order:  PO-2026-003",
            f"Invoice Date:    {today.isoformat()}",
            "---",
            "Item SKU:        RM-CITRUS-03",
            "Description:     Concentrated Citrus Puree 65°Bx",
            "Billed Qty:      1620.0 kg  (PO Ordered: 1500.0 kg -> +8.0% VARIANCE)",
            "Unit Price:      670.00 DA  (PO Price: 620.00 DA -> +8.1% VARIANCE)",
            "---",
            "Subtotal:        1,085,400.00 DA  (PO Total: 930,000.00 DA)",
            "TVA (19%):       206,226.00 DA",
            "TOTAL DUE:       1,291,626.00 DA",
            "---",
            "OCR Note: Right-margin smudge near quantity column (Confidence: 79%).",
        ],
        accent=(217, 119, 6),
    )

    doc1 = OCRDocument(
        po_id=po1.id,
        doc_type=OCRDocType.DELIVERY_NOTE,
        original_filename=img_dn1.name,
        file_path=str(img_dn1),
        mime_type="image/png",
        ocr_provider="hybrid_local",
        confidence_score=0.96,
        status=OCRStatus.APPROVED,
        uploaded_by="Karim Benali",
        processed_at=datetime.utcnow() - timedelta(hours=5),
        raw_extracted_json={
            "document_number": "INV-2026-4410",
            "doc_type": "INVOICE",
            "po_number": "PO-2026-003",
            "supplier_name": sup_agro.name,
            "document_date": today.isoformat(),
            "currency": "DZD",
            "subtotal_amount": 1085400.0,
            "tax_amount": 206226.0,
            "total_amount": 1291626.0,
            "lot_number": "LOT-CIT-5502",
            "expiry_date": (today + timedelta(days=21)).isoformat(),
            "line_items": [
                {"item_id": item_fruit.id, "sku": "RM-CITRUS-03", "name": item_fruit.name, "quantity": 1620.0, "unit": "kg", "unit_price": 670.0}
            ],
            "coa_metrics": {},
        },
        extracted_json={
            "document_number": "DN-2026-0841",
            "doc_type": "DELIVERY_NOTE",
            "po_number": "PO-2026-001",
            "supplier_name": sup_agro.name,
            "document_date": (today - timedelta(days=1)).isoformat(),
            "currency": "DZD",
            "subtotal_amount": 625000.0,
            "tax_amount": 118750.0,
            "total_amount": 743750.0,
            "lot_number": "LOT-COCOA-2601",
            "expiry_date": (today + timedelta(days=240)).isoformat(),
            "line_items": [
                {"item_id": item_cocoa.id, "sku": "RM-COCOA-01", "name": item_cocoa.name, "quantity": 500.0, "unit": "kg", "unit_price": 1250.0}
            ],
            "coa_metrics": {"ph": 7.1, "moisture": 3.6},
        },
        rule_evaluation_json={
            "confidence_ok": True,
            "quality_gate": {"evaluated": True, "passed": True, "violations": []},
            "three_way_match": {"evaluated": True, "passed": True, "qty_variance_pct": 0.0, "price_variance_pct": 0.0, "discrepancies": []},
            "routing_decision": "AUTO_APPROVED_AND_POSTED",
            "actions_taken": ["Stocked CONFORMING batch LOT-COCOA-2601 in Main Climate-Controlled Warehouse"],
        },
    )

    doc2 = OCRDocument(
        po_id=po2.id,
        doc_type=OCRDocType.COA,
        original_filename=img_coa2.name,
        file_path=str(img_coa2),
        mime_type="image/png",
        ocr_provider="hybrid_local",
        confidence_score=0.93,
        status=OCRStatus.NEEDS_REVIEW,
        uploaded_by="Dr. Claire Moreau",
        processed_at=datetime.utcnow() - timedelta(hours=2),
        raw_extracted_json={
            "document_number": "INV-2026-4410",
            "doc_type": "INVOICE",
            "po_number": "PO-2026-003",
            "supplier_name": sup_agro.name,
            "document_date": today.isoformat(),
            "currency": "DZD",
            "subtotal_amount": 1085400.0,
            "tax_amount": 206226.0,
            "total_amount": 1291626.0,
            "lot_number": "LOT-CIT-5502",
            "expiry_date": (today + timedelta(days=21)).isoformat(),
            "line_items": [
                {"item_id": item_fruit.id, "sku": "RM-CITRUS-03", "name": item_fruit.name, "quantity": 1620.0, "unit": "kg", "unit_price": 670.0}
            ],
            "coa_metrics": {},
        },
        extracted_json={
            "document_number": "COA-2026-9914",
            "doc_type": "COA",
            "po_number": "PO-2026-002",
            "supplier_name": sup_bio.name,
            "document_date": today.isoformat(),
            "currency": "DZD",
            "subtotal_amount": 840000.0,
            "tax_amount": 159600.0,
            "total_amount": 999600.0,
            "lot_number": "LOT-GLUC-8821",
            "expiry_date": (today + timedelta(days=165)).isoformat(),
            "line_items": [
                {"item_id": item_syrup.id, "sku": "RM-GLUC-02", "name": item_syrup.name, "quantity": 3000.0, "unit": "kg", "unit_price": 280.0}
            ],
            "coa_metrics": {"brix": 74.2, "ph": 5.1, "moisture": 24.8},
        },
        rule_evaluation_json={
            "confidence_ok": True,
            "quality_gate": {
                "evaluated": True,
                "item_sku": "RM-GLUC-02",
                "passed": False,
                "violations": [
                    {"parameter": "brix", "measured": 74.2, "min": 78.0, "max": 82.0, "is_within_spec": False},
                    {"parameter": "moisture", "measured": 24.8, "min": 0.0, "max": 20.0, "is_within_spec": False},
                ],
                "measurements": [
                    {"parameter": "brix", "measured": 74.2, "min": 78.0, "max": 82.0, "is_within_spec": False},
                    {"parameter": "ph", "measured": 5.1, "min": 4.5, "max": 5.5, "is_within_spec": True},
                    {"parameter": "moisture", "measured": 24.8, "min": 0.0, "max": 20.0, "is_within_spec": False},
                ],
            },
            "routing_decision": "BLOCKED_IN_QUARANTINE_ZONE",
            "actions_taken": [
                "Created BLOCKED batch LOT-GLUC-8821 (3000.0 kg) in Quality Quarantine & Blocking Zone",
                "Logged StockTransfer -> WH-BLK-99 (QUALITY_BLOCK)",
            ],
        },
    )

    doc3 = OCRDocument(
        po_id=po3.id,
        doc_type=OCRDocType.INVOICE,
        original_filename=img_inv3.name,
        file_path=str(img_inv3),
        mime_type="image/png",
        ocr_provider="hybrid_local",
        confidence_score=0.79,
        status=OCRStatus.NEEDS_REVIEW,
        uploaded_by="Thomas Weber",
        processed_at=datetime.utcnow() - timedelta(minutes=45),
        raw_extracted_json={
            "document_number": "INV-2026-4410",
            "doc_type": "INVOICE",
            "po_number": "PO-2026-003",
            "supplier_name": sup_agro.name,
            "document_date": today.isoformat(),
            "currency": "DZD",
            "subtotal_amount": 1085400.0,
            "tax_amount": 206226.0,
            "total_amount": 1291626.0,
            "lot_number": "LOT-CIT-5502",
            "expiry_date": (today + timedelta(days=21)).isoformat(),
            "line_items": [
                {"item_id": item_fruit.id, "sku": "RM-CITRUS-03", "name": item_fruit.name, "quantity": 1620.0, "unit": "kg", "unit_price": 670.0}
            ],
            "coa_metrics": {},
        },
        extracted_json={
            "document_number": "INV-2026-4410",
            "doc_type": "INVOICE",
            "po_number": "PO-2026-003",
            "supplier_name": sup_agro.name,
            "document_date": today.isoformat(),
            "currency": "DZD",
            "subtotal_amount": 1085400.0,
            "tax_amount": 206226.0,
            "total_amount": 1291626.0,
            "lot_number": "LOT-CIT-5502",
            "expiry_date": (today + timedelta(days=21)).isoformat(),
            "line_items": [
                {"item_id": item_fruit.id, "sku": "RM-CITRUS-03", "name": item_fruit.name, "quantity": 1620.0, "unit": "kg", "unit_price": 670.0}
            ],
            "coa_metrics": {},
        },
        rule_evaluation_json={
            "confidence_ok": False,
            "three_way_match": {
                "evaluated": True,
                "po_number": "PO-2026-003",
                "passed": False,
                "qty_variance_pct": 8.0,
                "price_variance_pct": 8.33,
                "discrepancies": [
                    {"field": "quantity", "sku": "RM-CITRUS-03", "expected": 1500.0, "actual": 1620.0, "variance_pct": 8.0, "tolerance_pct": 2.0, "message": "Quantity variance 8.0% exceeds ±2.0% tolerance"},
                    {"field": "unit_price", "sku": "RM-CITRUS-03", "expected": 620.0, "actual": 670.0, "variance_pct": 8.06, "tolerance_pct": 2.0, "message": "Unit price variance 8.06% exceeds ±2.0% tolerance"},
                ],
            },
            "routing_decision": "NEEDS_HUMAN_REVIEW_DISCREPANCY",
            "actions_taken": [
                "Flagged for HITL review: OCR confidence 79% < 85% and 3-way match exceeded ±2% tolerance",
                "Held SupplierInvoice INV-2026-4410 (ON_HOLD)",
            ],
        },
    )
    db.add_all([doc1, doc2, doc3])
    await db.flush()

    # 8. Stock Batches (FEFO + Blocking Zone + Physical Bins)
    batch_cocoa = StockBatch(
        lot_number="LOT-COCOA-2601",
        item_id=item_cocoa.id,
        warehouse_id=wh_main.id,
        bin_id=bin_deep.id,  # Placed in deep rack so Storage Optimizer flags Class-A Velocity Rebalance!
        po_id=po1.id,
        ocr_document_id=doc1.id,
        qc_stage_code="INCOMING_RAW",
        quantity=500.0,
        received_date=today - timedelta(days=1),
        expiry_date=today + timedelta(days=240),
        conformity_status=ConformityStatus.CONFORMING,
    )
    batch_citrus_fefo = StockBatch(
        lot_number="LOT-CIT-5502",
        item_id=item_fruit.id,
        warehouse_id=wh_main.id,
        bin_id=bin_cold.id,
        po_id=po3.id,
        qc_stage_code="INCOMING_RAW",
        quantity=1500.0,
        received_date=today - timedelta(days=2),
        expiry_date=today + timedelta(days=18),  # Expiring soon (FEFO top priority!)
        conformity_status=ConformityStatus.CONFORMING,
    )
    batch_foil_buf = StockBatch(
        lot_number="LOT-FOIL-902",
        item_id=item_foil.id,
        warehouse_id=wh_buffer.id,
        bin_id=bin_buf.id,
        qc_stage_code="INCOMING_RAW",
        quantity=35.0,
        received_date=today - timedelta(days=10),
        expiry_date=today + timedelta(days=520),
        conformity_status=ConformityStatus.CONFORMING,
    )
    batch_blocked = StockBatch(
        lot_number="LOT-GLUC-8821",
        item_id=item_syrup.id,
        warehouse_id=wh_block.id,
        bin_id=bin_blk.id,
        po_id=po2.id,
        ocr_document_id=doc2.id,
        qc_stage_code="INCOMING_RAW",
        quantity=3000.0,
        received_date=today,
        expiry_date=today + timedelta(days=165),
        conformity_status=ConformityStatus.BLOCKED,
        block_reason="COA Quality Gate Violation: BRIX=74.2 (spec: 78.0..82.0); MOISTURE=24.8 (spec: 0.0..20.0)",
    )
    db.add_all([batch_cocoa, batch_citrus_fefo, batch_foil_buf, batch_blocked])
    await db.flush()

    # 8b. Multi-Stage GMP Genealogy Chain: Raw (LOT-COCOA-2601) -> Semi-Finished (LOT-SF-2601) -> Final Product (LOT-FG-2601) -> AR Invoice (AR-2026-1001)
    batch_semi = StockBatch(
        lot_number="LOT-SF-2601",
        item_id=item_semi.id,
        warehouse_id=wh_main.id,
        bin_id=bin_dock.id,
        qc_stage_code="SEMI_FINISHED",
        parent_batch_ids=[batch_cocoa.id],
        quantity=320.0,
        received_date=today - timedelta(days=1),
        expiry_date=today + timedelta(days=88),
        conformity_status=ConformityStatus.CONFORMING,
    )
    db.add(batch_semi)
    await db.flush()

    batch_final = StockBatch(
        lot_number="LOT-FG-2601",
        item_id=item_final.id,
        warehouse_id=wh_main.id,
        bin_id=bin_ambient.id,
        qc_stage_code="FINAL_RELEASE",
        parent_batch_ids=[batch_semi.id],
        quantity=1200.0,
        received_date=today,
        expiry_date=today + timedelta(days=360),
        conformity_status=ConformityStatus.CONFORMING,
    )
    db.add(batch_final)
    await db.flush()

    db.add_all(
        [
            StockTransfer(
                batch_id=batch_cocoa.id,
                from_warehouse_id=None,
                to_warehouse_id=wh_main.id,
                quantity=500.0,
                reason=TransferReason.RECEIPT,
                performed_by="RULES_ENGINE",
                notes="Auto-stocked conforming Cocoa lot (FEFO)",
            ),
            StockTransfer(
                batch_id=batch_blocked.id,
                from_warehouse_id=None,
                to_warehouse_id=wh_block.id,
                quantity=3000.0,
                reason=TransferReason.QUALITY_BLOCK,
                performed_by="RULES_ENGINE",
                notes="Auto-routed to Blocking Zone: BRIX & MOISTURE out of spec",
            ),
            LabResult(
                ocr_document_id=doc2.id,
                batch_id=batch_blocked.id,
                item_id=item_syrup.id,
                parameter_name="brix",
                measured_value=74.2,
                min_threshold=78.0,
                max_threshold=82.0,
                is_within_spec=False,
            ),
            LabResult(
                ocr_document_id=doc2.id,
                batch_id=batch_blocked.id,
                item_id=item_syrup.id,
                parameter_name="ph",
                measured_value=5.1,
                min_threshold=4.5,
                max_threshold=5.5,
                is_within_spec=True,
            ),
            LabResult(
                ocr_document_id=doc2.id,
                batch_id=batch_blocked.id,
                item_id=item_syrup.id,
                parameter_name="moisture",
                measured_value=24.8,
                min_threshold=0.0,
                max_threshold=20.0,
                is_within_spec=False,
            ),
        ]
    )

    # 9. Supplier Invoices
    db.add_all(
        [
            SupplierInvoice(
                invoice_number="INV-2026-4399",
                po_id=po1.id,
                ocr_document_id=doc1.id,
                invoice_date=today - timedelta(days=1),
                due_date=today + timedelta(days=29),
                subtotal_amount=625000.0,
                tax_amount=118750.0,
                total_amount=743750.0,
                match_status=InvoiceMatchStatus.MATCHED,
                payment_status=PaymentStatus.APPROVED,
            ),
            SupplierInvoice(
                invoice_number="INV-2026-4410",
                po_id=po3.id,
                ocr_document_id=doc3.id,
                invoice_date=today,
                due_date=today + timedelta(days=30),
                subtotal_amount=1085400.0,
                tax_amount=206226.0,
                total_amount=1291626.0,
                match_status=InvoiceMatchStatus.DISCREPANCY,
                payment_status=PaymentStatus.ON_HOLD,
                discrepancy_details={
                    "discrepancies": [
                        {"field": "quantity", "expected": 1500.0, "actual": 1620.0, "variance_pct": 8.0},
                        {"field": "unit_price", "expected": 620.0, "actual": 670.0, "variance_pct": 8.06},
                    ]
                },
            ),
        ]
    )

    # 10. Historical 6-Month Consumption Data (for Predictive Demand & Seasonality Forecasting)
    seasonal_profiles = [
        (batch_cocoa.id, [340, 360, 410, 460, 490, 520]),
        (batch_citrus_fefo.id, [920, 980, 1150, 1320, 1480, 1550]),
        (batch_foil_buf.id, [18, 22, 24, 28, 30, 34]),
    ]
    for b_id, monthly_qtys in seasonal_profiles:
        for months_ago, qty_used in zip(range(6, 0, -1), monthly_qtys):
            db.add(
                StockTransfer(
                    batch_id=b_id,
                    from_warehouse_id=wh_main.id,
                    to_warehouse_id=None,
                    quantity=float(qty_used),
                    reason=TransferReason.CONSUMPTION,
                    performed_by="PRODUCTION_LINE",
                    notes=f"Historical production consumption ({months_ago}m ago)",
                    created_at=datetime.utcnow() - timedelta(days=months_ago * 30),
                )
            )

    # 11. B2B Customers (AR) & Receivables for Cash-Flow & Credit Limit Forecasting
    cust1 = Customer(
        code="CUST-001",
        name="Cevital Agro Distribution SPA",
        email="finance@cevital-dist.dz",
        city="Alger",
        credit_limit=3500000.0,
        payment_terms_days=30,
        avg_payment_delay_days=3,
    )
    cust2 = Customer(
        code="CUST-002",
        name="Numidia Food Retail SARL",
        email="compta@numidiafood.dz",
        city="Oran",
        credit_limit=1800000.0,
        payment_terms_days=45,
        avg_payment_delay_days=14,
    )
    cust3 = Customer(
        code="CUST-003",
        name="Maghreb Supermarchés EURL",
        email="ap@maghreb-market.dz",
        city="Constantine",
        credit_limit=2200000.0,
        payment_terms_days=30,
        avg_payment_delay_days=0,
    )
    db.add_all([cust1, cust2, cust3])
    await db.flush()

    db.add_all(
        [
            CustomerInvoice(
                invoice_number="AR-2026-1001",
                customer_id=cust1.id,
                invoice_date=today - timedelta(days=10),
                due_date=today + timedelta(days=18),
                subtotal_amount=1450000.0,
                tax_amount=275500.0,
                total_amount=1725500.0,
                payment_status=PaymentStatus.PENDING,
                scf_account_code="700",
                shipped_batch_ids=[batch_final.id],
                notes="Monthly finished chocolate base delivery (Lot LOT-FG-2601)",
            ),
            CustomerInvoice(
                invoice_number="AR-2026-1002",
                customer_id=cust2.id,
                invoice_date=today - timedelta(days=5),
                due_date=today + timedelta(days=38),
                subtotal_amount=1380000.0,
                tax_amount=262200.0,
                total_amount=1642200.0,
                payment_status=PaymentStatus.PENDING,
                scf_account_code="700",
                notes="Citrus concentrate retail order (near credit limit)",
            ),
            CustomerInvoice(
                invoice_number="AR-2026-1003",
                customer_id=cust3.id,
                invoice_date=today,
                due_date=today + timedelta(days=65),
                subtotal_amount=950000.0,
                tax_amount=180500.0,
                total_amount=1130500.0,
                payment_status=PaymentStatus.PENDING,
                scf_account_code="700",
                notes="Q1 packaged beverage stock",
            ),
        ]
    )

    # 12. Initial Algerian SCF Double-Entry Journal Entries & Learned OCR Correction
    db.add_all(
        [
            JournalEntry(
                entry_ref="JE-AP-4399",
                entry_date=today - timedelta(days=1),
                source_type="AP_INVOICE",
                source_id=1,
                scf_account="601 — Achats de matières premières",
                description="INV-2026-4399 / PO-2026-001 (Organic Cocoa Powder)",
                debit_amount=625000.0,
                credit_amount=0.0,
            ),
            JournalEntry(
                entry_ref="JE-AP-4399",
                entry_date=today - timedelta(days=1),
                source_type="AP_INVOICE",
                source_id=1,
                scf_account="44566 — TVA déductible (19%)",
                description="TVA sur INV-2026-4399",
                debit_amount=118750.0,
                credit_amount=0.0,
            ),
            JournalEntry(
                entry_ref="JE-AP-4399",
                entry_date=today - timedelta(days=1),
                source_type="AP_INVOICE",
                source_id=1,
                scf_account="401 — Fournisseurs de stocks et services",
                description="Atlas Agro Ingredients SAS — INV-2026-4399",
                debit_amount=0.0,
                credit_amount=743750.0,
            ),
            JournalEntry(
                entry_ref="JE-AR-1001",
                entry_date=today - timedelta(days=10),
                source_type="AR_INVOICE",
                source_id=1,
                scf_account="411 — Clients",
                description="Cevital Agro Distribution SPA — AR-2026-1001",
                debit_amount=1725500.0,
                credit_amount=0.0,
            ),
            JournalEntry(
                entry_ref="JE-AR-1001",
                entry_date=today - timedelta(days=10),
                source_type="AR_INVOICE",
                source_id=1,
                scf_account="700 — Ventes de produits finis",
                description="Chiffre d'affaires HT — AR-2026-1001",
                debit_amount=0.0,
                credit_amount=1450000.0,
            ),
            JournalEntry(
                entry_ref="JE-AR-1001",
                entry_date=today - timedelta(days=10),
                source_type="AR_INVOICE",
                source_id=1,
                scf_account="44571 — TVA collectée (19%)",
                description="TVA collectée — AR-2026-1001",
                debit_amount=0.0,
                credit_amount=275500.0,
            ),
            OCRCorrection(
                ocr_document_id=doc1.id,
                supplier_id=sup_agro.id,
                doc_type="DELIVERY_NOTE",
                field_name="supplier_name",
                raw_value="ATLAS AGRO ING. SAS",
                corrected_value="Atlas Agro Ingredients SAS",
                corrected_by="Karim Benali",
                times_applied=3,
            ),
        ]
    )

    # 13. Initial Multi-Industry Custom Table Attributes (Default: Food & Beverage Profile)
    db.add_all(
        [
            CustomFieldDefinition(
                entity_type="ITEM",
                field_key="storage_temp",
                label="Storage Condition",
                field_type="SELECT",
                options=["Ambient", "15–20°C Dry", "2–8°C Cold Chain", "-18°C Frozen"],
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT", "QUALITY_LAB"],
                display_order=1,
            ),
            CustomFieldDefinition(
                entity_type="ITEM",
                field_key="allergen_class",
                label="Allergen / Hazard Class",
                field_type="TEXT",
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "QUALITY_LAB"],
                display_order=2,
            ),
            CustomFieldDefinition(
                entity_type="ITEM",
                field_key="halal_cert",
                label="Compliance / Halal Cert #",
                field_type="TEXT",
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "QUALITY_LAB"],
                display_order=3,
            ),
            CustomFieldDefinition(
                entity_type="SUPPLIER",
                field_key="iso_certification",
                label="Quality Certification (ISO/GMP)",
                field_type="TEXT",
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT", "QUALITY_LAB"],
                display_order=1,
            ),
            CustomFieldDefinition(
                entity_type="SUPPLIER",
                field_key="cold_chain_ready",
                label="Cold-Chain Approved",
                field_type="BOOLEAN",
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "QUALITY_LAB"],
                display_order=2,
            ),
            CustomFieldDefinition(
                entity_type="STOCK_BATCH",
                field_key="storage_bay",
                label="Cold-Room / Bay Location",
                field_type="TEXT",
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "DEPARTMENT_HEAD", "QUALITY_LAB"],
                display_order=1,
            ),
            CustomFieldDefinition(
                entity_type="PURCHASE_ORDER",
                field_key="incoterm",
                label="Incoterm",
                field_type="SELECT",
                options=["EXW", "FOB", "CIF", "DDP", "Local Delivery"],
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT"],
                display_order=1,
            ),
            CustomFieldDefinition(
                entity_type="CUSTOMER",
                field_key="distribution_channel",
                label="Distribution Channel",
                field_type="SELECT",
                options=["Wholesale", "Retail Chain", "Hospital / Clinic", "Industrial B2B"],
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "DEPARTMENT_HEAD", "FINANCE"],
                display_order=1,
            ),
            CustomFieldDefinition(
                entity_type="WAREHOUSE",
                field_key="temp_monitoring_system",
                label="Environmental Sensor / BMS ID",
                field_type="TEXT",
                is_required=False,
                show_in_table=True,
                allowed_edit_roles=["ADMIN", "QUALITY_LAB"],
                display_order=1,
            ),
        ]
    )

    # 13b. Admin-Customizable Multi-Stage Quality Control & Production Workflow
    db.add_all(
        [
            QCWorkflowStage(
                stage_code="INCOMING_RAW",
                stage_name="1. Incoming Raw Material QC (Matière Première)",
                stage_order=1,
                applies_to_category="RAW_MATERIAL",
                auto_quarantine=False,
                requires_lab_test=True,
                allowed_signoff_roles=["ADMIN", "QUALITY_LAB"],
                required_parameters=["ph", "moisture"],
                description="Supplier COA / dock inspection before releasing raw material to Main Warehouse.",
            ),
            QCWorkflowStage(
                stage_code="SEMI_FINISHED",
                stage_name="2. In-Process Semi-Finished QC (Produit Semi-Fini / IPC)",
                stage_order=2,
                applies_to_category="SEMI_FINISHED",
                auto_quarantine=True,
                requires_lab_test=True,
                allowed_signoff_roles=["ADMIN", "QUALITY_LAB"],
                required_parameters=["ph", "moisture"],
                description="Bulk / intermediate batch held in Quarantine until internal lab clears IPC metrics.",
            ),
            QCWorkflowStage(
                stage_code="FINAL_RELEASE",
                stage_name="3. Finished Product Release (Produit Fini / Libération de Lot)",
                stage_order=3,
                applies_to_category="FINISHED_GOOD",
                auto_quarantine=True,
                requires_lab_test=True,
                allowed_signoff_roles=["ADMIN", "QUALITY_LAB"],
                required_parameters=["ph", "moisture"],
                description="Final quality sign-off before packaged lot is released for customer dispatch.",
            ),
        ]
    )

    # 14. Initial Audit Trail History
    db.add_all(
        [
            AuditLog(
                user_id=users[2].id,
                actor_name=users[2].full_name,
                actor_role="PROCUREMENT",
                department=users[2].department,
                action="OCR_UPLOAD",
                entity_type="OCRDocument",
                entity_id=str(doc1.id),
                summary="Uploaded Delivery Note DN-2026-0841 for PO-2026-001 (500 kg Cocoa Powder)",
                details={"po_number": "PO-2026-001", "confidence": 0.96, "routing": "AUTO_APPROVED_AND_POSTED"},
            ),
            AuditLog(
                user_id=None,
                actor_name="RULES_ENGINE",
                actor_role="SYSTEM",
                department="Automation",
                action="QUALITY_GATE_BLOCK",
                entity_type="StockBatch",
                entity_id=str(batch_blocked.id),
                summary="Auto-quarantined LOT-GLUC-8821 into BLOCKING_ZONE (Brix 74.2, Moisture 24.8%)",
                details={"lot_number": "LOT-GLUC-8821", "warehouse": "WH-BLK-99", "po_number": "PO-2026-002"},
            ),
            AuditLog(
                user_id=users[4].id,
                actor_name=users[4].full_name,
                actor_role="FINANCE",
                department=users[4].department,
                action="INVOICE_HOLD",
                entity_type="SupplierInvoice",
                entity_id="INV-2026-4410",
                summary="Held INV-2026-4410 pending +8% quantity & +8.3% unit price discrepancy resolution",
                details={"po_number": "PO-2026-003", "variance_qty_pct": 8.0, "variance_price_pct": 8.33},
            ),
        ]
    )

    await db.commit()
