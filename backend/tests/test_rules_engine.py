import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.database import Base, get_db
from app.main import app
from app.seed import seed_database


@pytest_asyncio.fixture
async def client():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as db:
        await seed_database(db)

    async def override_get_db():
        async with session_factory() as db:
            yield db

    app.dependency_overrides[get_db] = override_get_db
    import app.tasks.ocr_tasks as ocr_tasks_mod
    original_factory = ocr_tasks_mod.AsyncSessionLocal
    ocr_tasks_mod.AsyncSessionLocal = session_factory

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    ocr_tasks_mod.AsyncSessionLocal = original_factory
    app.dependency_overrides.clear()
    await engine.dispose()


async def _login(client: AsyncClient, email: str, password: str) -> dict[str, str]:
    res = await client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_rbac_department_isolation_and_head_visibility(client: AsyncClient):
    # Unauthenticated request rejected
    unauth = await client.get("/api/dashboard/summary")
    assert unauth.status_code == 401

    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")
    chef_hdr = await _login(client, "chef@erp-holistic.io", "chef123")
    proc_hdr = await _login(client, "dock@erp-holistic.io", "dock123")
    qa_hdr = await _login(client, "qa@erp-holistic.io", "qa123")
    fin_hdr = await _login(client, "finance@erp-holistic.io", "finance123")

    # Admin & Chef de Departement can see Dashboard, Inventory, Finance, Audit Trail
    for hdr in (admin_hdr, chef_hdr):
        assert (await client.get("/api/dashboard/summary", headers=hdr)).status_code == 200
        assert (await client.get("/api/inventory/batches", headers=hdr)).status_code == 200
        assert (await client.get("/api/finance/invoices", headers=hdr)).status_code == 200
        assert (await client.get("/api/audit/logs", headers=hdr)).status_code == 200

    # Admin can manage rules & users; Chef de Departement cannot
    assert (await client.get("/api/master/rules", headers=admin_hdr)).status_code == 200
    assert (await client.get("/api/auth/users", headers=admin_hdr)).status_code == 200
    assert (await client.get("/api/master/rules", headers=chef_hdr)).status_code == 403
    assert (await client.get("/api/auth/users", headers=chef_hdr)).status_code == 403

    # Department isolation: Finance can access Finance & Invoice OCR only (blocked from Inventory, Dashboard, Audit)
    assert (await client.get("/api/finance/invoices", headers=fin_hdr)).status_code == 200
    assert (await client.get("/api/inventory/batches", headers=fin_hdr)).status_code == 403
    assert (await client.get("/api/dashboard/summary", headers=fin_hdr)).status_code == 403
    fin_docs = (await client.get("/api/procurement/documents", headers=fin_hdr)).json()
    assert all(d["doc_type"] == "INVOICE" for d in fin_docs)

    # Quality Lab sees Inventory & COA docs only (blocked from Finance & Rules)
    assert (await client.get("/api/inventory/batches", headers=qa_hdr)).status_code == 200
    assert (await client.get("/api/finance/invoices", headers=qa_hdr)).status_code == 403
    qa_docs = (await client.get("/api/procurement/documents", headers=qa_hdr)).json()
    assert all(d["doc_type"] == "COA" for d in qa_docs)

    # Procurement sees POs & Delivery Note/Customs docs only (blocked from Finance & Inventory)
    assert (await client.get("/api/inventory/batches", headers=proc_hdr)).status_code == 403
    assert (await client.get("/api/finance/invoices", headers=proc_hdr)).status_code == 403
    proc_docs = (await client.get("/api/procurement/documents", headers=proc_hdr)).json()
    assert all(d["doc_type"] in ("DELIVERY_NOTE", "CUSTOMS") for d in proc_docs)


@pytest.mark.asyncio
async def test_upload_conforming_delivery_note_auto_stocks_main(client: AsyncClient):
    proc_hdr = await _login(client, "dock@erp-holistic.io", "dock123")
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")

    pos = (await client.get("/api/procurement/purchase-orders", headers=proc_hdr)).json()
    open_po = next(p for p in pos if p["po_number"] == "PO-2026-004")

    files = {"file": ("dn_clean.txt", b"Delivery Note DN-9001\nPO-2026-004\nLot: LOT-CLEAN-01", "text/plain")}
    data = {"doc_type": "DELIVERY_NOTE", "po_id": str(open_po["id"]), "sync_mode": "true"}
    res = await client.post("/api/procurement/upload", files=files, data=data, headers=proc_hdr)
    assert res.status_code == 202
    doc = res.json()
    assert doc["status"] == "APPROVED"
    assert doc["rule_evaluation_json"]["routing_decision"] == "AUTO_APPROVED_AND_POSTED"

    batches = (await client.get("/api/inventory/batches?warehouse_type=MAIN", headers=admin_hdr)).json()
    assert any(b["lot_number"] == "LOT-CLEAN-01" and b["conformity_status"] == "CONFORMING" for b in batches)


@pytest.mark.asyncio
async def test_upload_out_of_spec_coa_blocks_into_blocking_zone_and_audits(client: AsyncClient):
    qa_hdr = await _login(client, "qa@erp-holistic.io", "qa123")
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")

    pos = (await client.get("/api/procurement/purchase-orders", headers=qa_hdr)).json()
    po = next(p for p in pos if p["po_number"] == "PO-2026-001")

    coa_text = b"COA-777\nPO-2026-001\nLot: LOT-BAD-PH\npH: 4.1\nMoisture: 11.5"
    files = {"file": ("coa_fail.txt", coa_text, "text/plain")}
    data = {"doc_type": "COA", "po_id": str(po["id"]), "sync_mode": "true"}
    res = await client.post("/api/procurement/upload", files=files, data=data, headers=qa_hdr)
    assert res.status_code == 202
    doc = res.json()
    assert doc["rule_evaluation_json"]["routing_decision"] == "BLOCKED_IN_QUARANTINE_ZONE"
    assert doc["rule_evaluation_json"]["quality_gate"]["passed"] is False

    blocked = (await client.get("/api/inventory/batches?warehouse_type=BLOCKING_ZONE", headers=qa_hdr)).json()
    target = next(b for b in blocked if b["lot_number"] == "LOT-BAD-PH")
    assert target["conformity_status"] == "BLOCKED"

    rel = await client.post(
        f"/api/inventory/batches/{target['id']}/disposition",
        json={"action": "RELEASE", "performed_by": "Dr. Claire Moreau", "notes": "Re-tested & passed"},
        headers=qa_hdr,
    )
    assert rel.status_code == 200
    assert rel.json()["conformity_status"] == "CONFORMING"
    assert rel.json()["warehouse"]["warehouse_type"] == "MAIN"

    # Confirm Audit Trail captured both QUALITY_GATE_BLOCK and BATCH_RELEASE
    logs = (await client.get("/api/audit/logs", headers=admin_hdr)).json()
    actions = {l["action"] for l in logs}
    assert "QUALITY_GATE_BLOCK" in actions
    assert "BATCH_RELEASE" in actions


@pytest.mark.asyncio
async def test_three_way_match_invoice_discrepancy_and_hitl_approval(client: AsyncClient):
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")
    fin_hdr = await _login(client, "finance@erp-holistic.io", "finance123")

    pos = (await client.get("/api/procurement/purchase-orders", headers=admin_hdr)).json()
    po = next(p for p in pos if p["po_number"] == "PO-2026-004")

    # Finance can upload INVOICE directly (202), but is blocked from uploading COA (403)
    coa_attempt = await client.post(
        "/api/procurement/upload",
        files={"file": ("coa.txt", b"COA", "text/plain")},
        data={"doc_type": "COA", "po_id": str(po["id"]), "sync_mode": "true"},
        headers=fin_hdr,
    )
    assert coa_attempt.status_code == 403

    files = {"file": ("invoice_discrepancy.txt", b"Invoice INV-5555\nPO-2026-004", "text/plain")}
    data = {"doc_type": "INVOICE", "po_id": str(po["id"]), "sync_mode": "true"}
    res = await client.post("/api/procurement/upload", files=files, data=data, headers=fin_hdr)
    assert res.status_code == 202
    doc = res.json()
    assert doc["status"] == "NEEDS_REVIEW"
    assert doc["rule_evaluation_json"]["three_way_match"]["passed"] is False

    # Finance specialist corrects quantity in HITL review (20 rolls * 21,500 DA = 430,000 DA)
    corrected = dict(doc["extracted_json"])
    corrected["line_items"][0]["quantity"] = 20.0
    corrected["subtotal_amount"] = 430000.0
    corrected["tax_amount"] = 81700.0
    corrected["total_amount"] = 511700.0

    rev = await client.post(
        f"/api/procurement/documents/{doc['id']}/review",
        json={
            "action": "APPROVE",
            "extracted_json": corrected,
            "po_id": po["id"],
            "reviewed_by": "Thomas Weber",
            "review_notes": "Corrected OCR misread qty from 21.6 to 20",
        },
        headers=fin_hdr,
    )
    assert rev.status_code == 200
    assert rev.json()["status"] == "APPROVED"
    assert rev.json()["rule_evaluation_json"]["three_way_match"]["passed"] is True


@pytest.mark.asyncio
async def test_ocr_engine_config_masking_and_self_test(client: AsyncClient):
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")
    chef_hdr = await _login(client, "chef@erp-holistic.io", "chef123")

    # Non-admin blocked from OCR engine config
    assert (await client.get("/api/master/ocr-config", headers=chef_hdr)).status_code == 403

    # Update config with a dummy key and ensure it is masked and hidden from /rules
    upd = await client.put(
        "/api/master/ocr-config",
        json={"provider": "gemini_vision", "model": "gemini-2.0-flash", "api_key": "AIzaSyTestSecretKey123456"},
        headers=admin_hdr,
    )
    assert upd.status_code == 200
    body = upd.json()
    assert body["provider"] == "gemini_vision"
    assert body["has_api_key"] is True
    assert body["api_key_masked"] == "AIza...3456"
    assert "SecretKey" not in str(body)

    rules = (await client.get("/api/master/rules", headers=admin_hdr)).json()
    assert all(r["category"] != "OCR_ENGINE" for r in rules)

    # Clear key and run live self-test (verifies fallback works cleanly)
    cleared = await client.put(
        "/api/master/ocr-config",
        json={"provider": "hybrid", "api_key": "__CLEAR__"},
        headers=admin_hdr,
    )
    assert cleared.status_code == 200
    assert cleared.json()["has_api_key"] is False

    test_res = await client.post("/api/master/ocr-config/test", headers=admin_hdr)
    assert test_res.status_code == 200
    assert test_res.json()["provider_used"] == "hybrid_local"
    assert test_res.json()["confidence_score"] > 0.5


@pytest.mark.asyncio
async def test_master_data_crud_fefo_consume_transfer_and_low_stock(client: AsyncClient):
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")

    # 1. Create custom supplier, item, custom QualitySpec, and warehouse (Gap #2)
    sup = await client.post(
        "/api/master/suppliers",
        json={"code": "SUP-TEST", "name": "Test Chem Ltd", "country": "Belgium", "payment_terms_days": 45},
        headers=admin_hdr,
    )
    assert sup.status_code == 201

    item = await client.post(
        "/api/master/items",
        json={
            "sku": "RM-PHARMA-99",
            "name": "Pharmaceutical Excipient Grade A",
            "category": "RAW_MATERIAL",
            "unit_of_measure": "kg",
            "standard_unit_price": 25.0,
            "shelf_life_days": 365,
            "min_stock_level": 200.0,
            "requires_coa": True,
        },
        headers=admin_hdr,
    )
    assert item.status_code == 201
    item_id = item.json()["id"]

    spec = await client.post(
        f"/api/master/items/{item_id}/quality-specs",
        json={"parameter_name": "purity", "unit": "%", "min_value": 99.0, "max_value": 100.0},
        headers=admin_hdr,
    )
    assert spec.status_code == 201

    # 2. Low-stock alerts detect PK-FOIL-10 (35 < 50) & RM-PHARMA-99 (0 < 200) (Gap #3)
    low = (await client.get("/api/inventory/low-stock", headers=admin_hdr)).json()
    low_skus = {x["sku"] for x in low}
    assert "PK-FOIL-10" in low_skus
    assert "RM-PHARMA-99" in low_skus

    # 3. Transfer Buffer batch LOT-FOIL-902 -> MAIN warehouse (Gap #3)
    warehouses = (await client.get("/api/inventory/warehouses", headers=admin_hdr)).json()
    main_wh = next(w for w in warehouses if w["warehouse_type"] == "MAIN")
    batches = (await client.get("/api/inventory/batches?warehouse_type=BUFFER", headers=admin_hdr)).json()
    foil_batch = next(b for b in batches if b["lot_number"] == "LOT-FOIL-902")

    tr = await client.post(
        f"/api/inventory/batches/{foil_batch['id']}/transfer",
        json={"to_warehouse_id": main_wh["id"], "notes": "Moved from receiving buffer to main"},
        headers=admin_hdr,
    )
    assert tr.status_code == 200
    assert tr.json()["warehouse"]["warehouse_type"] == "MAIN"

    # 4. FEFO Auto-Picking Stock Consumption (Gap #3)
    cocoa_id = next(i["id"] for i in (await client.get("/api/master/items", headers=admin_hdr)).json() if i["sku"] == "RM-COCOA-01")
    cons = await client.post(
        "/api/inventory/consume",
        json={"item_id": cocoa_id, "quantity": 120.0, "production_ref": "WO-100"},
        headers=admin_hdr,
    )
    assert cons.status_code == 200
    assert cons.json()["consumed_quantity"] == 120.0
    assert cons.json()["allocations"][0]["remaining_quantity"] == 380.0


@pytest.mark.asyncio
async def test_duplicate_invoice_guard_upload_security_and_badges(client: AsyncClient):
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")
    pos = (await client.get("/api/procurement/purchase-orders", headers=admin_hdr)).json()
    po1 = next(p for p in pos if p["po_number"] == "PO-2026-001")

    # Disallowed file extension rejected with 400 (Gap #6)
    bad_ext = await client.post(
        "/api/procurement/upload",
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
        data={"doc_type": "INVOICE", "po_id": str(po1["id"]), "sync_mode": "true"},
        headers=admin_hdr,
    )
    assert bad_ext.status_code == 400

    # Duplicate invoice number INV-2026-4399 (already seeded on PO-2026-001) blocked (Gap #4)
    dup_inv = await client.post(
        "/api/procurement/upload",
        files={"file": ("dup_inv.txt", b"Invoice No: INV-2026-4399\nPO-2026-001", "text/plain")},
        data={"doc_type": "INVOICE", "po_id": str(po1["id"]), "sync_mode": "true"},
        headers=admin_hdr,
    )
    assert dup_inv.status_code == 202
    assert dup_inv.json()["status"] == "NEEDS_REVIEW"
    discs = dup_inv.json()["rule_evaluation_json"]["three_way_match"]["discrepancies"]
    assert any(d["field"] == "invoice_number" for d in discs)

    # Sidebar live badges endpoint returns counts (Gap #5)
    badges = await client.get("/api/dashboard/badges", headers=admin_hdr)
    assert badges.status_code == 200
    assert badges.json()["blocked_batches"] >= 1
    assert badges.json()["ocr_needs_review"] >= 2

    # Executive Analytics & Supplier Scorecard endpoint
    analytics = await client.get("/api/dashboard/analytics", headers=admin_hdr)
    assert analytics.status_code == 200
    an_data = analytics.json()
    assert len(an_data["supplier_scorecards"]) >= 3
    assert len(an_data["ocr_by_type"]) == 5
    assert len(an_data["warehouse_zones"]) == 3


@pytest.mark.asyncio
async def test_scan_bon_achat_auto_creates_purchase_order(client: AsyncClient):
    proc_hdr = await _login(client, "dock@erp-holistic.io", "dock123")
    po_text = b"Bon d'Achat No: PO-2026-999\nSupplier: Atlas Agro Ingredients SAS\nSKU: RM-COCOA-01\nQuantity: 400\nUnit Price: 1250"
    res = await client.post(
        "/api/procurement/upload",
        files={"file": ("bon_achat_999.txt", po_text, "text/plain")},
        data={"doc_type": "PURCHASE_ORDER", "sync_mode": "true"},
        headers=proc_hdr,
    )
    assert res.status_code == 202
    doc = res.json()
    assert doc["status"] == "APPROVED"
    assert doc["rule_evaluation_json"]["routing_decision"] == "PO_AUTO_CREATED_FROM_SCAN"
    assert doc["po_number"] == "PO-2026-999"

    pos = (await client.get("/api/procurement/purchase-orders", headers=proc_hdr)).json()
    created = next(p for p in pos if p["po_number"] == "PO-2026-999")
    assert created["total_amount"] == 500000.0
    assert created["status"] == "ISSUED"


@pytest.mark.asyncio
async def test_ai_pillars_forecast_what_if_anomalies_learning_and_ar_scf(client: AsyncClient):
    fin_hdr = await _login(client, "finance@erp-holistic.io", "finance123")
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")

    # 1. Predictive Demand & Cash-Flow Forecast
    f_res = await client.get("/api/ai/forecast", headers=fin_hdr)
    assert f_res.status_code == 200
    f_data = f_res.json()
    assert len(f_data["demand_forecasts"]) >= 3
    assert len(f_data["cash_flow_buckets"]) == 3
    assert len(f_data["credit_alerts"]) >= 3

    # 2. Interactive What-If Simulation (+20% price shock & +10d delay reduces net cash)
    sim_res = await client.post(
        "/api/ai/simulate",
        json={
            "price_shift_pct": 20.0,
            "lead_time_delay_days": 10,
            "demand_surge_pct": 25.0,
            "customer_delay_days": 15,
        },
        headers=fin_hdr,
    )
    assert sim_res.status_code == 200
    sim = sim_res.json()
    assert sim["extra_procurement_cost_90d"] > 0
    assert sim["cash_delta"] <= 0

    # 3. Continuous Anomaly & Fraud Radar
    a_res = await client.get("/api/ai/anomalies", headers=admin_hdr)
    assert a_res.status_code == 200
    a_data = a_res.json()
    assert a_data["overall_risk_index"] > 0
    assert len(a_data["anomalies"]) >= 2

    # 4. AR Customer Invoice Creation + Auto-Posted Balanced Algerian SCF Journal
    custs = (await client.get("/api/finance/customers", headers=fin_hdr)).json()
    assert len(custs) >= 3
    ar_res = await client.post(
        "/api/finance/receivables",
        json={
            "invoice_number": "FAC-2026-TEST-901",
            "customer_id": custs[0]["id"],
            "due_date": "2026-12-31",
            "subtotal_amount": 500000.0,
            "notes": "Test AR delivery",
        },
        headers=fin_hdr,
    )
    assert ar_res.status_code == 201
    ar_inv = ar_res.json()
    assert ar_inv["tax_amount"] == 95000.0
    assert ar_inv["total_amount"] == 595000.0

    journal = (await client.get("/api/finance/journal", headers=fin_hdr)).json()
    assert any(j["entry_ref"] == "JE-AR-FAC-2026-TEST-901" for j in journal)
    total_debit = round(sum(j["debit_amount"] for j in journal), 2)
    total_credit = round(sum(j["credit_amount"] for j in journal), 2)
    assert abs(total_debit - total_credit) < 0.05

    # 5. Active Learning from HITL Review
    docs = (await client.get("/api/procurement/documents", headers=admin_hdr)).json()
    target = next(d for d in docs if d["status"] == "NEEDS_REVIEW")
    edited = dict(target["extracted_json"])
    edited["supplier_name"] = "Atlas Agro Ingredients Corrected"
    rev = await client.post(
        f"/api/procurement/documents/{target['id']}/review",
        json={
            "action": "APPROVE",
            "extracted_json": edited,
            "reviewed_by": "Admin Test",
            "force_override_discrepancy": True,
        },
        headers=admin_hdr,
    )
    assert rev.status_code == 200
    corrs = (await client.get("/api/ai/corrections", headers=admin_hdr)).json()
    assert any(c["corrected_value"] == "Atlas Agro Ingredients Corrected" for c in corrs)


@pytest.mark.asyncio
async def test_multi_industry_schema_studio_and_field_level_rbac(client: AsyncClient):
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")
    head_hdr = await _login(client, "chef@erp-holistic.io", "chef123")
    proc_hdr = await _login(client, "dock@erp-holistic.io", "dock123")
    qa_hdr = await _login(client, "qa@erp-holistic.io", "qa123")

    # 1. Non-Admin (even Department Head & Procurement) CANNOT create custom fields or apply presets (403)
    for hdr in (head_hdr, proc_hdr, qa_hdr):
        deny_create = await client.post(
            "/api/schema/fields",
            json={
                "entity_type": "ITEM",
                "field_key": "unauthorized_field",
                "label": "Unauthorized",
                "field_type": "TEXT",
                "allowed_edit_roles": ["ADMIN"],
            },
            headers=hdr,
        )
        assert deny_create.status_code == 403

        deny_preset = await client.post(
            "/api/schema/apply-preset",
            json={"preset_key": "PHARMACEUTICAL", "replace_existing": False},
            headers=hdr,
        )
        assert deny_preset.status_code == 403

    # 2. Admin applies PHARMACEUTICAL GMP industry preset in 1 click
    preset_res = await client.post(
        "/api/schema/apply-preset",
        json={"preset_key": "PHARMACEUTICAL", "replace_existing": False},
        headers=admin_hdr,
    )
    assert preset_res.status_code == 200
    field_keys = {(f["entity_type"], f["field_key"]) for f in preset_res.json()}
    assert ("ITEM", "amm_registration") in field_keys
    assert ("STOCK_BATCH", "sterility_class") in field_keys

    # 3. Field-level privilege enforcement:
    # `amm_registration` on ITEM allows ONLY ["ADMIN", "QUALITY_LAB"].
    # Procurement trying to set `amm_registration` when creating an item MUST be rejected with 403!
    items = (await client.get("/api/master/items", headers=admin_hdr)).json()
    cocoa_id = items[0]["id"]

    proc_forbidden = await client.patch(
        f"/api/master/items/{cocoa_id}",
        json={"custom_attributes": {"amm_registration": "AMM-DZ-9999"}},
        headers=proc_hdr,
    )
    assert proc_forbidden.status_code == 403

    # Meanwhile Procurement CAN edit `active_ingredient` (allowed for ADMIN, QUALITY_LAB, PROCUREMENT)
    proc_allowed = await client.patch(
        f"/api/master/items/{cocoa_id}",
        json={"custom_attributes": {"active_ingredient": "Paracetamol USP"}},
        headers=proc_hdr,
    )
    assert proc_allowed.status_code == 200
    assert proc_allowed.json()["custom_attributes"]["active_ingredient"] == "Paracetamol USP"

    # And Admin CAN edit `amm_registration`
    admin_allowed = await client.patch(
        f"/api/master/items/{cocoa_id}",
        json={"custom_attributes": {"amm_registration": "AMM-DZ-2026-088"}},
        headers=admin_hdr,
    )
    assert admin_allowed.status_code == 200
    assert admin_allowed.json()["custom_attributes"]["amm_registration"] == "AMM-DZ-2026-088"

    # 4. Quality Lab CAN edit `sterility_class` on a StockBatch
    batches = (await client.get("/api/inventory/batches", headers=qa_hdr)).json()
    b_res = await client.patch(
        f"/api/inventory/batches/{batches[0]['id']}/attributes",
        json={"custom_attributes": {"sterility_class": "Grade A Sterile"}},
        headers=qa_hdr,
    )
    assert b_res.status_code == 200
    assert b_res.json()["custom_attributes"]["sterility_class"] == "Grade A Sterile"


@pytest.mark.asyncio
async def test_custom_qc_stages_and_warehouse_storage_optimizer(client: AsyncClient):
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")
    qa_hdr = await _login(client, "qa@erp-holistic.io", "qa123")
    chef_hdr = await _login(client, "chef@erp-holistic.io", "chef123")

    # 1. Non-Admin (Chef / Quality Lab) CANNOT create custom QC stages (403)
    deny = await client.post(
        "/api/schema/qc-stages",
        json={
            "stage_code": "HACK_STAGE",
            "stage_name": "Unauthorized Stage",
            "stage_order": 9,
            "applies_to_category": "ANY",
            "auto_quarantine": True,
            "allowed_signoff_roles": ["ADMIN"],
        },
        headers=chef_hdr,
    )
    assert deny.status_code == 403

    # 2. Admin creates a custom Pharma IPC stage (e.g. STERILITY_IPC)
    st_res = await client.post(
        "/api/schema/qc-stages",
        json={
            "stage_code": "STERILITY_IPC",
            "stage_name": "2b. Sterility & Bulk Filtration QC",
            "stage_order": 2,
            "applies_to_category": "SEMI_FINISHED",
            "auto_quarantine": True,
            "requires_lab_test": True,
            "allowed_signoff_roles": ["ADMIN", "QUALITY_LAB"],
            "required_parameters": ["ph", "moisture"],
        },
        headers=admin_hdr,
    )
    assert st_res.status_code == 201

    # 3. Produce a Semi-Finished batch consuming conforming Cocoa raw lot -> auto-quarantined with parent genealogy!
    items = (await client.get("/api/master/items", headers=admin_hdr)).json()
    sf_item = next(i for i in items if i["category"] == "SEMI_FINISHED")
    batches = (await client.get("/api/inventory/batches", headers=admin_hdr)).json()
    cocoa_lot = next(b for b in batches if b["lot_number"] == "LOT-COCOA-2601")

    prod_res = await client.post(
        "/api/inventory/produce-stage",
        json={
            "output_item_id": sf_item["id"],
            "output_lot_number": "LOT-SF-TEST-01",
            "output_quantity": 180.0,
            "qc_stage_code": "STERILITY_IPC",
            "work_order_ref": "OF-2026-99",
            "inputs": [{"batch_id": cocoa_lot["id"], "quantity": 100.0}],
        },
        headers=admin_hdr,
    )
    assert prod_res.status_code == 201
    sf_batch = prod_res.json()
    assert sf_batch["conformity_status"] == "BLOCKED"
    assert sf_batch["qc_stage_code"] == "STERILITY_IPC"
    assert cocoa_lot["id"] in sf_batch["parent_batch_ids"]

    # 4. Internal Quality Lab inspects the Semi-Finished batch:
    #    First with failing moisture (9.5% > 6.0%) -> stays BLOCKED
    fail_qc = await client.post(
        f"/api/inventory/batches/{sf_batch['id']}/inspect",
        json={"measurements": {"ph": 6.9, "moisture": 9.5}},
        headers=qa_hdr,
    )
    assert fail_qc.status_code == 200
    assert fail_qc.json()["conformity_status"] == "BLOCKED"

    #    Then with passing specs (pH 6.9, moisture 4.1%) -> auto-released to optimal MAIN bin!
    pass_qc = await client.post(
        f"/api/inventory/batches/{sf_batch['id']}/inspect",
        json={"measurements": {"ph": 6.9, "moisture": 4.1}, "notes": "IPC Passed"},
        headers=qa_hdr,
    )
    assert pass_qc.status_code == 200
    assert pass_qc.json()["conformity_status"] == "CONFORMING"
    assert pass_qc.json()["warehouse"]["warehouse_type"] == "MAIN"
    assert pass_qc.json()["bin"] is not None

    # 5. Physical Warehouse Storage Optimization detects Buffer Put-Away & Class-A Velocity Rebalance
    opt_res = await client.get("/api/inventory/storage-optimization", headers=admin_hdr)
    assert opt_res.status_code == 200
    opt = opt_res.json()
    assert opt["total_bins"] >= 6
    assert opt["recommendations_count"] >= 1
    movable = next(r for r in opt["recommendations"] if r["recommended_bin_id"] is not None)

    move_res = await client.post(
        "/api/inventory/bins/assign",
        json={"batch_id": movable["batch_id"], "target_bin_id": movable["recommended_bin_id"]},
        headers=admin_hdr,
    )
    assert move_res.status_code == 200
    assert move_res.json()["bin"]["id"] == movable["recommended_bin_id"]


@pytest.mark.asyncio
async def test_gmp_batch_genealogy_and_one_click_downstream_recall(client: AsyncClient):
    qa_hdr = await _login(client, "qa@erp-holistic.io", "qa123")
    proc_hdr = await _login(client, "dock@erp-holistic.io", "dock123")
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")

    batches = (await client.get("/api/inventory/batches", headers=qa_hdr)).json()
    cocoa = next(b for b in batches if b["lot_number"] == "LOT-COCOA-2601")

    # 1. Inspect full 5-stage genealogy tree from raw material LOT-COCOA-2601
    gen_res = await client.get(f"/api/inventory/batches/{cocoa['id']}/genealogy", headers=qa_hdr)
    assert gen_res.status_code == 200
    gen = gen_res.json()
    assert any(po["po_number"] == "PO-2026-001" for po in gen["origin_pos"])
    down_lots = [n["lot_number"] for n in gen["downstream_batches"]]
    assert "LOT-SF-2601" in down_lots
    assert "LOT-FG-2601" in down_lots
    assert any(c["invoice_number"] == "AR-2026-1001" for c in gen["impacted_customers"])
    assert gen["recallable_batch_count"] == 3

    # 2. Procurement CANNOT execute a GMP recall (403 Forbidden)
    deny = await client.post(
        f"/api/inventory/batches/{cocoa['id']}/recall",
        json={"reason": "Unauthorized recall attempt"},
        headers=proc_hdr,
    )
    assert deny.status_code == 403

    # 3. Quality Lab executes 1-Click GMP Recall -> ALL 3 lots lock into BLOCKING_ZONE!
    rec_res = await client.post(
        f"/api/inventory/batches/{cocoa['id']}/recall",
        json={"reason": "Microbiological stability alert on raw cocoa lot"},
        headers=qa_hdr,
    )
    assert rec_res.status_code == 200
    rec = rec_res.json()
    assert rec["recalled_count"] == 3
    assert set(rec["recalled_lot_numbers"]) == {"LOT-COCOA-2601", "LOT-SF-2601", "LOT-FG-2601"}
    assert any(c["invoice_number"] == "AR-2026-1001" for c in rec["impacted_customers"])

    # Verify all 3 lots are now BLOCKED in BLOCKING_ZONE
    after_batches = (await client.get("/api/inventory/batches", headers=qa_hdr)).json()
    for lot_num in ("LOT-COCOA-2601", "LOT-SF-2601", "LOT-FG-2601"):
        b = next(x for x in after_batches if x["lot_number"] == lot_num)
        assert b["conformity_status"] == "BLOCKED"
        assert b["warehouse"]["warehouse_type"] == "BLOCKING_ZONE"

    # Verify immutable AuditLog recorded GMP_BATCH_RECALL
    audits = (await client.get("/api/audit/logs?action=GMP_BATCH_RECALL", headers=admin_hdr)).json()
    assert len(audits) >= 1


@pytest.mark.asyncio
async def test_trained_sklearn_models_and_scf_408_accruals(client: AsyncClient):
    fin_hdr = await _login(client, "finance@erp-holistic.io", "finance123")
    admin_hdr = await _login(client, "admin@erp-holistic.io", "admin123")

    # 1. Trained scikit-learn ML registry returns all 3 models with real held-out metrics
    ml_res = await client.get("/api/ai/ml/status", headers=admin_hdr)
    assert ml_res.status_code == 200
    ml = ml_res.json()
    assert ml["framework"] == "scikit-learn"
    assert len(ml["models"]) == 3
    by_key = {m["key"]: m for m in ml["models"]}
    assert by_key["isolation_forest_anomaly"]["metrics"]["roc_auc"] > 0.85
    assert by_key["isolation_forest_anomaly"]["metrics"]["f1_score"] > 0.70
    assert by_key["gbr_demand_forecast"]["metrics"]["mape_pct"] < 15.0
    assert by_key["rf_ar_payment_delay"]["metrics"]["mae_days"] < 5.0

    # 2. Live retrain persists fresh .joblib artifacts & logs audit event
    retrain_res = await client.post("/api/ai/ml/retrain", headers=admin_hdr)
    assert retrain_res.status_code == 200
    assert len(retrain_res.json()["models"]) == 3

    # 3. Algerian SCF 408 Month-End Draft Accruals (Factures Non Parvenues / GRNI)
    prev_res = await client.get("/api/finance/accruals/preview", headers=fin_hdr)
    assert prev_res.status_code == 200
    drafts = prev_res.json()
    assert len(drafts) >= 1
    po3_draft = next(d for d in drafts if d["po_number"] == "PO-2026-003")
    assert po3_draft["accrual_ht"] == 930000.0
    assert po3_draft["tva_44586"] == 176700.0
    assert po3_draft["total_408_ttc"] == 1106700.0
    assert po3_draft["already_posted"] is False

    # Post SCF 408 accruals -> verify balanced journal & idempotency
    post_res = await client.post("/api/finance/accruals/post", json={}, headers=fin_hdr)
    assert post_res.status_code == 200
    assert post_res.json()["posted_count"] >= 1
    assert post_res.json()["total_accrued_ttc"] >= 1106700.0

    journal = (await client.get("/api/finance/journal", headers=fin_hdr)).json()
    assert any(j["entry_ref"] == "JE-FNP-408-PO-2026-003" and j["scf_account"].startswith("408") for j in journal)
    tot_debit = round(sum(j["debit_amount"] for j in journal), 2)
    tot_credit = round(sum(j["credit_amount"] for j in journal), 2)
    assert abs(tot_debit - tot_credit) < 0.05







