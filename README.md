<p align="center">
  <img src="docs/stocki-logo.png" alt="STOCKI ERP (ستوكي) — Smart Inventory, OCR Procurement & Quality Control" width="760" />
</p>

# STOCKI ERP (ستوكي ERP) — Smart Inventory, AI & OCR-Automated Web ERP

> **EN:** *Zero Paperwork. Precision Stock. Intelligent Factory Operations.*  
> **FR:** *Zéro papier. Stock de précision. Pilotage industriel intelligent.*  
> **AR:** *بلا أوراق، مخزون دقيق — تسيير ذكي وموحد لكل عمليات المصنع.*

An industry-agnostic, production-ready **Holistic Web ERP & Progressive Web App (PWA)** designed in the **STOCKI Royal Solar** visual system (`#1B56C6` Royal Cobalt · `#FFCA18` Solar Yellow) around a single shared relational database uniting **Procurement, Quality Lab, Warehouse/Inventory (FEFO & 3D Digital Twin), Finance (AP/AR & Algerian SCF Accounting), AI Forecasting/Fraud Detection, Multi-Industry Schema Studio, and strict Role-Based Access Control (RBAC)**.

---

## Core Capabilities

| Pillar | What Is Implemented |
|---|---|
| **1. Zero-Typing OCR Document Pipeline** | Offline **PaddleOCR PP-OCRv4** (`rapidocr-onnxruntime`) + optional Cloud Vision-LLM (`Gemini` / `OpenAI`) / `Docling` / `Hybrid`. Scans **Purchase Orders (*Bon d'Achat*)**, **Delivery Notes**, **Certificates of Analysis (COA)**, **Supplier Invoices**, and **Customs Declarations** via tablet camera or PDF upload, with **Active Learning** capturing operator edits in `ocr_corrections`. |
| **2. Configurable Decision Rules Engine** | Database-driven rules (`system_rules`): **3-Way Matching** (PO vs. Delivery Note vs. Invoice within configurable `±2%` tolerance), duplicate-invoice & cumulative over-billing guard, and automated **COA Quality Gate** routing out-of-spec batches directly to `BLOCKING_ZONE`. |
| **3. Admin-Customizable Multi-Stage QC & GMP Recall** | Admins configure unlimited Quality Control stages (`INCOMING_RAW` → `SEMI_FINISHED` → `PACKAGING_QC` → `FINAL_RELEASE`) with auto-quarantine rules, required lab metrics, and sign-off roles. Includes **5-Stage Batch Genealogy Tree** (`Supplier PO → Raw → Semi-Finished → Final → Customer AR`) and **1-Click GMP Recall** into `BLOCKING_ZONE`. |
| **4. 3D Warehouse Digital Twin & Storage Optimizer** | Interactive **Three.js 3D Warehouse Map** (360° orbit/pan/zoom, camera presets, live stacked pallet crates, Cold-Chain glass chamber, Quarantine fenced cage, animated AI move arcs) + **ABC Velocity**, **Condition Matching**, **Buffer Put-Away**, and **Expiry-Waste Risk** optimizer. |
| **5. Finance (AP / AR), Algerian SCF Journal & SCF 408 Accruals** | Full Accounts Payable & Accounts Receivable in **Algerian Dinar (`DA` / `DZD`, 19% TVA)**, automatic balanced double-entry **Algerian SCF Journal** (`601/6026`, `44566`, `401`, `411`, `700`, `44571`) with Trial Balance check (`Debit = Credit`), plus **Month-End Draft Accruals (`SCF 408` — *Factures Non Parvenues* + `44586`)**. |
| **6. Real Trained `scikit-learn` ML Ensemble & What-If Simulator** | Persisted `.joblib` models evaluated on held-out 80/20 splits (**IsolationForest** anomaly detector, **GradientBoostingRegressor** demand forecaster, **RandomForestRegressor** AR payment delay predictor) + interactive **What-If Scenario Simulator** and **Anomaly & Fraud Radar** (SoD, Split-PO, Z-score, QA drift, AR credit risk). |
| **7. Multi-Industry Schema Studio (2-Layer RBAC)** | **Admin-only** dynamic table customization across 6 core tables (`ITEM`, `SUPPLIER`, `STOCK_BATCH`, `PURCHASE_ORDER`, `CUSTOMER`, `WAREHOUSE`) with **4 One-Click Industry Templates** (*Agro-Food*, *Pharmaceutical GMP*, *Industrial/Electronics*, *Cosmetics/Chemicals*) and **field-level edit privileges**. |
| **8. Security, Localization & PWA** | 5 Department Roles (`ADMIN`, `DEPARTMENT_HEAD`, `PROCUREMENT`, `QUALITY_LAB`, `FINANCE`), PBKDF2-SHA256 + HS256 JWT, immutable `audit_logs`, responsive desktop sidebar + tablet/mobile slide-over menu drawer, and full **EN / FR / عربي (RTL)** localization. |

---

## Trained `scikit-learn` ML Benchmark Metrics

All 3 models train on deterministic 80/20 splits and persist `.joblib` artifacts in `backend/ml_artifacts/` (retrainable live via `POST /api/ai/ml/retrain`):

| Model | Algorithm | Artifact | Held-Out Test Metrics |
|---|---|---|---|
| **Ledger & Invoice Anomaly Detector** | `IsolationForest` (160 trees + `StandardScaler`) | `anomaly_isolation_forest.joblib` | **ROC-AUC:** `1.00` · **F1:** `1.00` (`1600 / 400`) |
| **Seasonal Multi-SKU Demand Forecaster** | `GradientBoostingRegressor` (140 trees, depth 4) | `demand_gbr.joblib` | **MAPE:** `3.88%` · **RMSE:** `49.77` · **R²:** `0.9926` (`1440 / 360`) |
| **B2B Customer Payment Delay Predictor** | `RandomForestRegressor` (120 trees, depth 10) | `ar_delay_rf.joblib` | **MAE:** `1.22 days` · **RMSE:** `1.59 days` · **R²:** `0.8903` (`1200 / 300`) |

---

## Department RBAC Privilege Matrix

| Role | Demo Account | Accessible Modules | Restricted Actions |
|---|---|---|---|
| **ADMIN** | `admin@erp-holistic.io` / `admin123` | All modules + **Schema Studio**, **Rules & AI OCR**, **Users & Roles** | Full system governance |
| **DEPARTMENT_HEAD** | `chef@erp-holistic.io` / `chef123` | Dashboard, AI Intelligence, Scan, OCR Review, Inventory, Procurement, Finance, Audit | Blocked (`403`) from Schema Studio, Rules, and User Admin |
| **PROCUREMENT** | `dock@erp-holistic.io` / `dock123` | Procurement & Master Data, Scan & OCR Review (`PO`, `DELIVERY_NOTE`, `CUSTOMS`) | Blocked from Finance, Inventory, Quality Recall, Admin |
| **QUALITY_LAB** | `qa@erp-holistic.io` / `qa123` | Scan & OCR Review (`COA`), FEFO Inventory, Lab QC Sign-Off, GMP Recall, 3D Warehouse | Blocked from Finance, Procurement POs, Admin |
| **FINANCE** | `finance@erp-holistic.io` / `finance123` | Finance (AP / AR / SCF Journal / SCF 408 Accruals), AI Intelligence, Invoice Scan & Review | Blocked from Inventory, Quality Lab, Admin |

---

## Project Structure

```text
STOCKI/
├── docker-compose.yml                       # PostgreSQL 16 + Redis 7 + FastAPI + Celery + Next.js
├── docs/
│   ├── stocki-logo.png                      # Official STOCKI (ستوكي) Royal Solar brand logo banner
│   └── architecture_diagrams.md             # Mermaid & PlantUML System, Activity, Sequence, GMP & ERD diagrams
├── backend/
│   ├── requirements.txt                     # FastAPI, SQLAlchemy, RapidOCR, scikit-learn, joblib, pytest
│   ├── ml_artifacts/                        # Persisted .joblib models + held-out metrics.json
│   ├── alembic/                             # Database migrations
│   ├── app/
│   │   ├── main.py                          # FastAPI entrypoint & auto-seed lifespan
│   │   ├── models.py                        # 22 shared relational ERP, AI, QC, Warehouse & SCF tables
│   │   ├── schemas.py                       # Pydantic v2 DTOs
│   │   ├── security.py                      # PBKDF2-SHA256, HS256 JWT, RBAC guards & AuditLog helper
│   │   ├── seed.py                          # Realistic Algerian B2B seed data, 5-stage genealogy & sample scans
│   │   ├── services/
│   │   │   ├── ocr_service.py               # Modular OCR (PaddleOCR / Vision-LLM / Docling / Hybrid)
│   │   │   ├── rules_engine.py              # 3-Way Matching (±2%) & COA Quality Gate
│   │   │   ├── ai_intelligence.py           # Forecasting, What-If, Fraud Radar, Active Learning & SCF 408
│   │   │   ├── ml_models.py                 # Scikit-learn training, .joblib persistence & live inference
│   │   │   ├── custom_fields.py             # Multi-industry presets & field-level RBAC validator
│   │   │   └── storage_optimizer.py         # ABC velocity, condition matching & smart bin slotting
│   │   ├── tasks/                           # Celery + Redis async OCR worker (with BackgroundTasks fallback)
│   │   └── routers/
│   │       ├── auth.py                      # Login, JWT profile, Role & User management
│   │       ├── procurement.py               # POs, multipart OCR upload & Split-Screen HITL review
│   │       ├── inventory.py                 # FEFO, Multi-Stage QC, Batch Genealogy, GMP Recall & 3D Bins
│   │       ├── finance.py                   # AP, AR, Customers, Algerian SCF Journal & SCF 408 Accruals
│   │       ├── ai.py                        # Forecast, What-If, Anomalies, Active Learning & ML Registry
│   │       ├── schema_studio.py             # Admin-only Custom Table Attributes, Presets & QC Stages
│   │       ├── master_data.py               # Suppliers, Items, QualitySpecs, Warehouses & OCR Config
│   │       ├── dashboard.py                 # Executive KPIs, Analytics Charts & Supplier Scorecard
│   │       └── audit.py                     # Immutable compliance Audit Trail
│   └── tests/
│       └── test_rules_engine.py             # 13 end-to-end async pytest integration tests
└── frontend/
    ├── public/
    │   ├── stocki-hybrid.svg                # Bespoke bilingual STOCKI / ستوكي vector logo (Box-in-و + OCR Barcode I)
    │   ├── icon.svg                         # Royal Solar STOCKI app icon & favicon
    │   └── manifest.json                    # PWA install manifest + Service Worker
    └── src/
        ├── lib/                             # API client, TypeScript interfaces, EN/FR/AR i18n, CSV/PDF export
        ├── context/                         # AuthContext (RBAC) & LanguageContext (RTL)
        ├── components/
        │   ├── AppShell.tsx                 # Desktop sidebar + responsive tablet/mobile slide-over drawer
        │   ├── SplitScreenOCRReview.tsx     # Zoom/rotate document viewer + editable JSON HITL verification
        │   ├── Warehouse3DMap.tsx           # Interactive Three.js 3D Warehouse Digital Twin
        │   ├── WarehouseStorageOptimizer.tsx# ABC/FEFO slotting recommendations + 3D/2D switcher
        │   ├── BatchGenealogyModal.tsx      # 5-column GMP Batch Genealogy Tree & 1-Click Recall modal
        │   ├── CustomAttributes.tsx         # Dynamic industry fields with per-role lock enforcement
        │   └── StockiLogo.tsx               # Royal Solar STOCKI icon & bilingual hero lockup
        └── app/
            ├── dashboard/page.tsx           # Executive KPIs, Brand Hero, Analytics & Supplier Scorecard
            ├── ai-insights/page.tsx         # Fraud Radar, Forecast + What-If, Active Learning & ML Metrics
            ├── dock-upload/page.tsx         # Tablet/mobile camera scan & quick-test scenarios
            ├── ocr-review/page.tsx          # Split-Screen HITL review queue
            ├── inventory/page.tsx           # Multi-Stage QC, FEFO Picking, GMP Recall & 3D Warehouse
            ├── procurement/page.tsx         # Multi-line POs, Suppliers, Items, Quality Specs & Warehouses
            ├── finance/page.tsx             # AP, AR, Algerian SCF Journal & Month-End SCF 408 Accruals
            ├── schema/page.tsx              # Admin Multi-Industry Schema Studio & QC Workflow Builder
            ├── rules/page.tsx               # Business Rules & OCR Engine configuration
            ├── audit/page.tsx               # Compliance Audit Trail viewer
            └── users/page.tsx               # Department User & RBAC Privilege Management
```

---

## Quick Start

### Option A: Full Production Stack (Docker Compose — PostgreSQL + Redis + Celery)
```bash
docker compose up --build
```
- **Web ERP & PWA:** `http://localhost:3000`
- **FastAPI Swagger Docs:** `http://localhost:8000/docs`

### Option B: Zero-Setup Local Development (Windows / Linux / macOS)
When `USE_CELERY=false`, FastAPI runs seamlessly on async SQLite (`erp_local.db`) with in-process `BackgroundTasks`.

**1. Backend (FastAPI + PaddleOCR + scikit-learn):**
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8001
```

**2. Frontend (Next.js + Three.js):**
```bash
cd frontend
npm install
# Set NEXT_PUBLIC_API_URL=http://localhost:8001 in frontend/.env.local if using port 8001
npm run dev
```

**3. Run Full Automated Test Suite (`13/13` tests):**
```bash
cd backend
.\.venv\Scripts\pytest.exe -v
```

---

## License

This project is licensed under the [MIT License](LICENSE).
