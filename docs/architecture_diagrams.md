# MRIGLA ERP (مريڨلة ERP) — System Architecture & UML Diagrams

This document contains publication-ready **Mermaid** and **PlantUML** diagrams covering the complete MRIGLA ERP architecture: **OCR Procurement & Active Learning**, **Decision Rules Engine**, **Admin-Customizable Multi-Stage QC & 1-Click GMP Recall**, **Trained `scikit-learn` ML Ensemble**, **Algerian SCF Accounting (`401 / 411 / 408`)**, **3D Warehouse Digital Twin**, and the **22-Table Shared Relational ERD**.

---

## 1. Holistic System Architecture Diagram

```mermaid
flowchart LR
    subgraph Client["Next.js 15 PWA Frontend (EN / FR / عربي RTL)"]
        UI1["Executive Dashboard & Analytics"]
        UI2["Dock & Lab Camera Scan / Split-Screen HITL"]
        UI3["FEFO Inventory, Multi-Stage QC & GMP Recall"]
        UI4["Three.js 3D Warehouse Digital Twin"]
        UI5["Finance: AP, AR, SCF Journal & SCF 408"]
        UI6["AI Intelligence: Radar, What-If & ML Metrics"]
        UI7["Admin Schema Studio & RBAC Manager"]
    end

    subgraph API["FastAPI Async REST Backend (JWT + 2-Layer RBAC)"]
        R1["Procurement & OCR Router"]
        R2["Inventory, QC & Storage Optimizer Router"]
        R3["Finance & Algerian SCF Router"]
        R4["AI Intelligence & ML Registry Router"]
        R5["Admin Schema Studio Router"]
    end

    subgraph Engines["Intelligent Services & Background Workers"]
        OCR["Modular OCR Engine\n(PaddleOCR PP-OCRv4 / Vision-LLM / Docling)"]
        RULES["Decision Rules Engine\n(3-Way Match ±2% & COA Quality Gate)"]
        ML["Scikit-Learn ML Ensemble (.joblib)\nIsolationForest | GBR | RandomForest"]
        OPT["Physical Storage Optimizer\n(ABC Velocity, Conditions & Bin Slotting)"]
        CELERY["Celery + Redis Async Worker"]
    end

    DB[("Shared Relational Database\nPostgreSQL / Async SQLite\n(22 Core Tables + AuditLog)")]

    Client --> API
    R1 --> CELERY --> OCR --> RULES --> DB
    R2 --> OPT --> DB
    R2 --> RULES
    R3 --> DB
    R4 --> ML --> DB
    R5 --> DB
```

---

## 2. UML Activity Diagram — End-to-End OCR Procurement & Active Learning

### Mermaid Format
```mermaid
flowchart TD
    Start([Dock / Lab / Finance Staff Captures Document]) --> Upload["Upload PDF or Tablet Photo\nPOST /api/procurement/upload"]
    Upload --> Queue["Persist File & Enqueue Async Task\nstatus = PROCESSING"]
    Queue --> Pre["Image Pre-Processing\n(EXIF Orient, Contrast, Sharpness)"]
    Pre --> OCR["Modular OCR Extraction\n(PaddleOCR PP-OCRv4 / Vision-LLM / Hybrid)"]
    OCR --> LearnApply["Apply Saved Active Learning Rules\n(ocr_corrections lookup)"]
    LearnApply --> ConfCheck{"OCR Confidence >= Threshold\n(default 85%)?"}

    ConfCheck -- "No" --> HITL["Flag NEEDS_REVIEW\nHuman-in-the-Loop Split-Screen UI"]
    HITL --> OperatorDecision{"Operator Decision"}
    OperatorDecision -- "Reject" --> Rejected([Mark Document REJECTED])
    OperatorDecision -- "Edit & Approve" --> LearnSave["Capture HITL Diffs into\nocr_corrections Memory"]
    LearnSave --> QualityGate

    ConfCheck -- "Yes" --> POType{"Doc Type =\nPURCHASE_ORDER?"}
    POType -- "Yes (Bon d'Achat)" --> AutoPO(["Auto-Create PurchaseOrder & Lines\nZero Manual Typing!"])
    POType -- "No" --> QualityGate{"COA / Lab Metrics Present?"}

    QualityGate -- "Yes" --> CheckSpec{"All Metrics Within\nitems / quality_specs?"}
    CheckSpec -- "No (Out of Spec)" --> BlockBatch["Create StockBatch (BLOCKED)\nTransfer -> BLOCKING_ZONE (BLK-Q1)"]
    BlockBatch --> HoldPO["Flag PO = DISCREPANCY\nNotify Quality Manager"]
    HoldPO --> Disposition{"QA Disposition or\nInternal Lab QC"}
    Disposition -- "Release / Pass" --> MainStock
    Disposition -- "Recycle / Destroy" --> Disposed([Update Status & Immutable AuditLog])

    CheckSpec -- "Yes (Conforming)" --> ThreeWay
    QualityGate -- "No" --> ThreeWay{"3-Way Match (±2%) &\nDuplicate Invoice Guard?"}

    ThreeWay -- "Variance or Duplicate" --> HoldInv["Hold Invoice (DISCREPANCY / ON_HOLD)\nRoute to HITL Review"]
    HoldInv --> HITL

    ThreeWay -- "Matched" --> MainStock["Create CONFORMING Batch\nin Optimal MAIN Bin (FEFO + ABC Slotting)"]
    MainStock --> FinancePost["Approve SupplierInvoice &\nPost Balanced Algerian SCF Journal\n(Debit 601/6026 + 44566 / Credit 401)"]
    FinancePost --> End([ERP Stock, Finance & Audit Updated])
```

### PlantUML Format
```plantuml
@startuml
title MRIGLA ERP — End-to-End OCR Procurement & Active Learning Workflow

|Dock / Lab / Finance Staff|
start
:Capture Bon d'Achat, Delivery Note, COA, Invoice, or Customs Form;
:Upload via PWA (/dock-upload);

|FastAPI Backend|
:Enforce Department RBAC & allowed doc_types;
:Save raw file & create ocr_documents (PROCESSING);
:Enqueue Celery task via Redis;

|OCR Worker & Active Learning|
:Pre-process image (orient, contrast, sharpness);
:Run PaddleOCR PP-OCRv4 / Vision-LLM extraction;
:Apply learned supplier rules from ocr_corrections;

|Decision Rules Engine|
if (Confidence >= system_rules.ocr_confidence_threshold?) then (No)
  :Set status = NEEDS_REVIEW;
  |QA / AP Operator (HITL)|
  :Inspect Split-Screen UI (/ocr-review);
  if (Operator Action?) then (Reject)
    :Set status = REJECTED;
    stop
  else (Edit & Approve)
    :Save field diffs to ocr_corrections (Active Learning);
  endif
endif

|Decision Rules Engine|
if (doc_type == PURCHASE_ORDER?) then (Yes)
  :Auto-create PurchaseOrder + POItems (Zero Manual Typing);
  stop
endif

if (COA metrics present?) then (Yes)
  if (All metrics within items & quality_specs?) then (No)
    :Create stock_batch (BLOCKED) in BLOCKING_ZONE;
    :Record lab_results & flag PO = DISCREPANCY;
    |Quality Manager|
    :Run Lab QC / Release / Recycle / Destroy in /inventory;
    stop
  endif
endif

if (3-Way Match within ±2% & No Duplicate Invoice?) then (No)
  :Create supplier_invoice (DISCREPANCY / ON_HOLD);
  :Set ocr_documents.status = NEEDS_REVIEW;
  stop
else (Yes)
  :Stock CONFORMING batch into optimal MAIN WarehouseBin (FEFO);
  :Post APPROVED supplier_invoice (MATCHED);
  :Auto-post balanced Algerian SCF Journal (601/6026, 44566, 401);
endif
stop
@enduml
```

---

## 3. UML Sequence Diagram — Real-Time Microservice & ML Interaction

```mermaid
sequenceDiagram
    actor Staff as Operator / Manager (PWA)
    participant UI as Next.js 15 Frontend
    participant API as FastAPI REST API
    participant OCR as OCR + Active Learning
    participant Rules as Rules Engine
    participant ML as Scikit-Learn Ensemble
    participant DB as PostgreSQL Shared DB

    Staff->>UI: Upload Invoice / COA Scan
    UI->>API: POST /api/procurement/upload (JWT Bearer)
    API->>DB: INSERT ocr_documents (PROCESSING) + AuditLog
    API-->>UI: 202 Accepted (doc_id)

    API->>OCR: Run PaddleOCR PP-OCRv4 + apply_learned_corrections()
    OCR->>DB: UPDATE raw_extracted_json, extracted_json, confidence
    OCR->>Rules: process_document(doc)
    Rules->>DB: Load system_rules, quality_specs, PO
    Rules->>DB: Post StockBatch (MAIN/BLOCKING) + SupplierInvoice + SCF JournalEntry

    Staff->>UI: Open /ai-insights (Fraud Radar & Forecast)
    UI->>API: GET /api/ai/anomalies & GET /api/ai/forecast
    API->>ML: IsolationForest.predict() + GBR.predict() + RandomForest.predict()
    ML-->>API: Anomaly scores, ML 30/60/90d demand & AR delay days
    API-->>UI: Risk Index, Cash-Flow Buckets & What-If Delta KPIs
```

---

## 4. Multi-Stage GMP Quality Control & 1-Click Batch Recall Flow

```mermaid
sequenceDiagram
    actor Admin as System Admin
    actor Prod as Production / Inventory
    actor Lab as Quality Lab (QP)
    participant API as FastAPI Backend
    participant Opt as Storage Optimizer
    participant DB as Shared Database

    Admin->>API: POST /api/schema/apply-preset (PHARMACEUTICAL)
    API->>DB: Configure 4 QCWorkflowStages + GMP Custom Fields

    Prod->>API: POST /api/inventory/produce-stage (Raw -> SEMI_FINISHED)
    API->>DB: Consume CONFORMING Parent Raw Lot (FEFO)
    API->>DB: Create SEMI_FINISHED Batch in BLOCKING_ZONE (parent_batch_ids=[raw_id])

    Lab->>API: POST /api/inventory/batches/{id}/inspect (ph, moisture, assay)
    API->>API: Verify stage.allowed_signoff_roles & Run Quality Gate
    API->>Opt: pick_optimal_bin(MAIN, storage_condition, ABC)
    API->>DB: Release Batch -> Optimal MAIN Bin + Log LabResults

    Note over Lab,DB: Post-Release Stability Deviation Detected!
    Lab->>API: GET /api/inventory/batches/{raw_id}/genealogy
    API-->>Lab: 5-Stage Tree (PO -> Raw -> Semi -> Final -> Impacted AR Customer)
    Lab->>API: POST /api/inventory/batches/{raw_id}/recall
    API->>DB: Lock Root + ALL Downstream Lots -> BLOCKING_ZONE (BLK-Q1)
    API->>DB: Record Immutable GMP_BATCH_RECALL AuditLog
    API-->>Lab: Quarantined Lots List + B2B Customer Notification List
```

---

## 5. Complete Shared Relational Database ER Diagram (22 Tables)

```mermaid
erDiagram
    ROLES ||--o{ USERS : assigns
    USERS ||--o{ AUDIT_LOGS : performs
    SUPPLIERS ||--o{ PURCHASE_ORDERS : supplies
    PURCHASE_ORDERS ||--o{ PO_ITEMS : contains
    ITEMS ||--o{ PO_ITEMS : ordered_as
    ITEMS ||--o{ QUALITY_SPECS : defines
    PURCHASE_ORDERS ||--o{ OCR_DOCUMENTS : linked_to
    OCR_DOCUMENTS ||--o{ OCR_CORRECTIONS : teaches
    PURCHASE_ORDERS ||--o{ SUPPLIER_INVOICES : billed_by
    ITEMS ||--o{ STOCK_BATCHES : tracked_as
    WAREHOUSES ||--o{ WAREHOUSE_BINS : contains
    WAREHOUSES ||--o{ STOCK_BATCHES : stores
    WAREHOUSE_BINS ||--o{ STOCK_BATCHES : slots
    STOCK_BATCHES ||--o{ STOCK_TRANSFERS : audits
    OCR_DOCUMENTS ||--o{ LAB_RESULTS : extracts
    STOCK_BATCHES ||--o{ LAB_RESULTS : certifies
    CUSTOMERS ||--o{ CUSTOMER_INVOICES : billed_to
    SUPPLIER_INVOICES ||--o{ JOURNAL_ENTRIES : posts_ap_scf
    CUSTOMER_INVOICES ||--o{ JOURNAL_ENTRIES : posts_ar_scf
    PURCHASE_ORDERS ||--o{ JOURNAL_ENTRIES : accrues_scf_408
    SYSTEM_RULES ||--o{ CUSTOM_FIELD_DEFINITIONS : configures
    QC_WORKFLOW_STAGES ||--o{ STOCK_BATCHES : governs
```
