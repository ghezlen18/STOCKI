# MRIGLA ERP (مريڨلة ERP) — OCR-Automated Procurement & Quality Governance

An industry-agnostic, production-ready Web ERP & PWA (**MRIGLA** — Algerian Darija for *"all sorted, squared away & compliant"*) integrating **Offline PaddleOCR / Vision AI Document Ingestion**, a **Configurable Decision Rules Engine** (3-Way Matching & COA Quality Gate), **Human-in-the-Loop (HITL) Split-Screen Verification**, **FEFO Inventory & Blocking Zone Traceability**, **Department RBAC & Compliance Audit Trail**, **Executive Analytics & Supplier Quality Scorecard**, and **EN / FR / عربي (RTL)** localization.

## Project Structure

```text
bifa_project/
├── docker-compose.yml                  # PostgreSQL 16 + Redis 7 + FastAPI + Celery + Next.js
├── docs/
│   └── architecture_diagrams.md        # Mermaid & PlantUML Activity, Sequence & ER diagrams
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── .env.example
│   ├── app/
│   │   ├── main.py                     # FastAPI application & startup auto-seed
│   │   ├── config.py                   # Environment & provider settings
│   │   ├── database.py                 # Async SQLAlchemy engine (PostgreSQL / SQLite fallback)
│   │   ├── models.py                   # Shared relational schema (14 core ERP tables)
│   │   ├── schemas.py                  # Pydantic v2 DTOs
│   │   ├── seed.py                     # Realistic master data, POs, sample scans & batches
│   │   ├── services/
│   │   │   ├── ocr_service.py          # Modular OCR (PaddleOCR / Docling / Vision-LLM / Hybrid)
│   │   │   └── rules_engine.py         # 3-Way Matching (±2%) & COA Quality Gate -> Blocking Zone
│   │   ├── tasks/
│   │   │   ├── celery_app.py           # Celery + Redis configuration
│   │   │   └── ocr_tasks.py            # Async OCR ingestion worker task
│   │   └── routers/
│   │       ├── procurement.py          # PO CRUD, POST /api/procurement/upload, HITL review
│   │       ├── inventory.py            # FEFO batches & Release/Recycle/Destroy disposition
│   │       ├── finance.py              # Supplier invoices & AP approval queue
│   │       ├── master_data.py          # Suppliers, Items, QualitySpecs & SystemRules
│   │       └── dashboard.py            # Executive KPI aggregation
│   └── tests/
│       └── test_rules_engine.py        # End-to-end async pytest suite
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── public/manifest.json            # PWA manifest for tablet & mobile dock installation
    └── src/
        ├── lib/                        # API client, TypeScript types & helpers
        ├── components/
        │   ├── AppShell.tsx            # Desktop sidebar + tablet/mobile PWA bottom bar
        │   ├── SplitScreenOCRReview.tsx# Zoomable document viewer + editable JSON HITL editor
        │   └── ui/primitives.tsx       # Shadcn-inspired accessible UI components
        └── app/
            ├── dashboard/page.tsx      # Executive KPIs, OCR automation rate & quarantine alerts
            ├── dock-upload/page.tsx    # Mobile/tablet camera upload + live test scenarios
            ├── ocr-review/page.tsx     # Split-screen Human-in-the-Loop verification page
            ├── inventory/page.tsx      # FEFO inventory table + Blocking Zone actions
            ├── procurement/page.tsx    # Purchase orders & Item Quality Specs catalog
            ├── finance/page.tsx        # Accounts Payable approval queue
            └── rules/page.tsx          # Industry-agnostic configurable rules editor
```

## Quick Start

### Option A: Full Production Stack (Docker Compose — PostgreSQL + Redis + Celery)
```bash
docker compose up --build
```
- **Web ERP & PWA**: http://localhost:3000
- **FastAPI Swagger Docs**: http://localhost:8000/docs

### Option B: Zero-Setup Local Development (No Docker Required)
The backend automatically uses an async SQLite database (`erp_local.db`) and FastAPI `BackgroundTasks` when `USE_CELERY=false`.

**1. Start Backend (FastAPI):**
```bash
cd backend
python -m venv .venv
# Windows:
.\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**2. Start Frontend (Next.js):**
```bash
cd frontend
npm install
npm run dev
```

**3. Run Automated Backend Tests:**
```bash
cd backend
.\.venv\Scripts\pytest.exe -v
```

## Key Features Implemented

1. **Configurable Management Rules (`/rules`)**: Edit `qty_tolerance_pct` (default `2.0%`), `price_tolerance_pct` (default `2.0%`), and `ocr_confidence_threshold` (default `0.85`) live in the database without touching code.
2. **COA Quality Gate**: Extracts `brix`, `ph`, `moisture`, and any custom `quality_specs` from uploaded COAs. Out-of-range lots are automatically created with `conformity_status = BLOCKED` and transferred to `BLOCKING_ZONE`.
3. **3-Way Matching**: Compares PO vs. Delivery Note vs. Invoice. Conforming matches auto-stock into `MAIN` warehouse sorted by FEFO expiry and post `APPROVED` invoices in Finance; variances route to `/ocr-review`.
4. **Split-Screen HITL Verification (`/ocr-review`)**: Zoom/rotate scanned documents on the left while editing structured fields, line items, COA lab metrics, or raw JSON on the right, then re-run the Rules Engine.
