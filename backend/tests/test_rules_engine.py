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

    # Finance specialist corrects quantity in HITL review
    corrected = dict(doc["extracted_json"])
    corrected["line_items"][0]["quantity"] = 20.0
    corrected["subtotal_amount"] = 2900.0
    corrected["tax_amount"] = 580.0
    corrected["total_amount"] = 3480.0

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

