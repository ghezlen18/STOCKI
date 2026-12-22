# Holistic Web-Based ERP — Architecture & UML Diagrams

This document provides **Mermaid** and **PlantUML** versions of the core UML diagrams for engineering documentation and academic reports.

---

## 1. UML Activity Diagram — End-to-End OCR Procurement Workflow

### Mermaid Format
```mermaid
flowchart TD
    Start([Dock / Lab Operator Captures Document]) --> Upload["Upload PDF or Tablet Photo\nPOST /api/procurement/upload"]
    Upload --> Queue["Persist File & Enqueue Celery Task\nstatus = PROCESSING"]
    Queue --> Pre["Image Pre-Processing\n(EXIF Orient, Contrast, Sharpness)"]
    Pre --> OCR["Modular OCR Extraction\n(PaddleOCR / Docling / Vision-LLM / Hybrid)"]
    OCR --> ConfCheck{"OCR Confidence >= Threshold\n(default 85%)?"}

    ConfCheck -- "No" --> HITL["Flag NEEDS_REVIEW\nHuman-in-the-Loop Split-Screen UI"]
    HITL --> OperatorDecision{"Operator Decision"}
    OperatorDecision -- "Reject" --> Rejected([Mark Document REJECTED])
    OperatorDecision -- "Edit & Approve" --> QualityGate

    ConfCheck -- "Yes" --> QualityGate{"COA / Lab Metrics Present?"}
    QualityGate -- "Yes" --> CheckSpec{"All Metrics Within\nitems / quality_specs?"}
    CheckSpec -- "No (Out of Spec)" --> BlockBatch["Create StockBatch (BLOCKED)\nLog StockTransfer -> BLOCKING_ZONE"]
    BlockBatch --> HoldPO["Flag PO = DISCREPANCY\nNotify Quality Manager"]
    HoldPO --> Disposition{"QA Disposition\n(/inventory)"}
    Disposition -- "Release" --> MainStock
    Disposition -- "Recycle / Destroy" --> Disposed([Update Status & Audit Log])

    CheckSpec -- "Yes (Conforming)" --> ThreeWay
    QualityGate -- "No" --> ThreeWay{"3-Way Match Check\nPO vs DN vs Invoice (±2%)?"}

    ThreeWay -- "Variance > Tolerance" --> HoldInv["Hold Invoice (DISCREPANCY / ON_HOLD)\nRoute to HITL Review"]
    HoldInv --> HITL

    ThreeWay -- "Matched" --> MainStock["Create CONFORMING Batch\nin MAIN Warehouse (FEFO Sorted)"]
    MainStock --> FinancePost["Create / Approve SupplierInvoice\n(MATCHED / APPROVED)"]
    FinancePost --> End([ERP Stock & Finance Updated])
```

### PlantUML Format
```plantuml
@startuml
title End-to-End OCR-Automated Procurement Workflow (Activity Diagram)

|Dock / Lab Staff|
start
:Capture Delivery Note, COA, Invoice, or Customs Form;
:Upload via PWA (/dock-upload);

|FastAPI Backend|
:Save raw file & create ocr_documents (PROCESSING);
:Enqueue Celery task via Redis;

|OCR Worker (Celery)|
:Pre-process image (orient, contrast, sharpness);
:Run PaddleOCR / Docling / Vision-LLM extraction;
:Generate standardized JSON + confidence score;

|Decision Rules Engine|
if (Confidence >= system_rules.ocr_confidence_threshold?) then (No)
  :Set status = NEEDS_REVIEW;
  |QA / AP Operator (HITL)|
  :Inspect Split-Screen UI (/ocr-review);
  if (Operator Action?) then (Reject)
    :Set status = REJECTED;
    stop
  else (Edit & Approve)
  endif
endif

|Decision Rules Engine|
if (COA metrics present?) then (Yes)
  if (Brix, pH, Moisture & quality_specs within range?) then (No)
    :Create stock_batch (conformity_status = BLOCKED);
    :Create stock_transfer -> BLOCKING_ZONE;
    :Record lab_results & flag PO = DISCREPANCY;
    |Quality Manager|
    :Execute Release / Recycle / Destroy in /inventory;
    stop
  endif
endif

if (3-Way Match within ±2% qty & price tolerance?) then (No)
  :Create supplier_invoice (DISCREPANCY / ON_HOLD);
  :Set ocr_documents.status = NEEDS_REVIEW;
  stop
else (Yes)
  :Stock CONFORMING batch in MAIN Warehouse (FEFO);
  :Log stock_transfer (RECEIPT);
  :Post APPROVED supplier_invoice (MATCHED);
  :Set ocr_documents.status = APPROVED;
endif
stop
@enduml
```

---

## 2. UML Sequence Diagram — System & Microservice Interaction

### Mermaid Format
```mermaid
sequenceDiagram
    actor Staff as Dock / Lab Staff (PWA)
    participant UI as Next.js Frontend
    participant API as FastAPI Backend
    participant Redis as Redis Broker
    participant Worker as Celery OCR Worker
    participant Rules as Decision Rules Engine
    participant DB as PostgreSQL (Shared DB)

    Staff->>UI: Snap photo / Upload PDF + select PO
    UI->>API: POST /api/procurement/upload (multipart)
    API->>DB: INSERT ocr_documents (status=PROCESSING)
    API->>Redis: Enqueue process_ocr_document_task(doc_id)
    API-->>UI: 202 Accepted (doc_id, status=PROCESSING)

    Redis->>Worker: Deliver task(doc_id)
    Worker->>DB: Fetch OCRDocument + PO context
    Worker->>Worker: Preprocess image & run OCR Provider
    Worker->>DB: UPDATE extracted_json, confidence_score
    Worker->>Rules: process_document(doc)
    Rules->>DB: Load system_rules, items, quality_specs, PO
    alt Out-of-Spec COA
        Rules->>DB: INSERT stock_batches (BLOCKED) + stock_transfers (BLOCKING_ZONE)
        Rules->>DB: INSERT lab_results & UPDATE ocr_documents (NEEDS_REVIEW)
    else 3-Way Match Discrepancy
        Rules->>DB: INSERT supplier_invoices (DISCREPANCY / ON_HOLD)
        Rules->>DB: UPDATE ocr_documents (NEEDS_REVIEW)
    else Conforming & Matched
        Rules->>DB: INSERT stock_batches (CONFORMING, MAIN, FEFO)
        Rules->>DB: INSERT supplier_invoices (MATCHED / APPROVED)
        Rules->>DB: UPDATE ocr_documents (APPROVED)
    end

    UI->>API: Poll GET /api/procurement/documents/{id}
    API->>DB: SELECT ocr_documents
    API-->>UI: Return final status & rule_evaluation_json
    UI-->>Staff: Display routing decision badge & action links
```

### PlantUML Format
```plantuml
@startuml
title Holistic ERP — Microservice & Real-Time OCR Interaction (Sequence Diagram)

actor "Dock / Lab Staff" as Staff
participant "Next.js PWA UI" as UI
participant "FastAPI REST API" as API
queue "Redis Broker" as Redis
participant "Celery OCR Worker" as Worker
participant "Decision Rules Engine" as Rules
database "PostgreSQL Shared DB" as DB

Staff -> UI : Capture / Upload Scan + PO
UI -> API : POST /api/procurement/upload
API -> DB : INSERT ocr_documents (PROCESSING)
API -> Redis : Delay process_ocr_document_task(doc_id)
API --> UI : 202 Accepted (doc_id)

Redis -> Worker : Consume task(doc_id)
Worker -> DB : SELECT doc & PO context
Worker -> Worker : Preprocess & Extract JSON (PaddleOCR/Docling/VLM)
Worker -> Rules : process_document(doc)
Rules -> DB : Load system_rules & quality_specs

alt COA Out of Range
    Rules -> DB : INSERT stock_batches (BLOCKED) & stock_transfers -> BLOCKING_ZONE
    Rules -> DB : INSERT lab_results
else 3-Way Match Discrepancy
    Rules -> DB : INSERT supplier_invoices (DISCREPANCY, ON_HOLD)
    Rules -> DB : UPDATE ocr_documents (NEEDS_REVIEW)
else Conforming & Matched
    Rules -> DB : INSERT stock_batches (CONFORMING, MAIN, FEFO)
    Rules -> DB : INSERT supplier_invoices (MATCHED, APPROVED)
    Rules -> DB : UPDATE ocr_documents (APPROVED)
end

UI -> API : GET /api/procurement/documents/{id}
API --> UI : Status + rule_evaluation_json
UI --> Staff : Render Automated Routing Result
@enduml
```

---

## 3. Shared Relational Database ER Diagram

```mermaid
erDiagram
    SUPPLIERS ||--o{ PURCHASE_ORDERS : supplies
    PURCHASE_ORDERS ||--o{ PO_ITEMS : contains
    ITEMS ||--o{ PO_ITEMS : ordered_as
    ITEMS ||--o{ QUALITY_SPECS : defines
    PURCHASE_ORDERS ||--o{ OCR_DOCUMENTS : linked_to
    PURCHASE_ORDERS ||--o{ SUPPLIER_INVOICES : billed_by
    ITEMS ||--o{ STOCK_BATCHES : tracked_as
    WAREHOUSES ||--o{ STOCK_BATCHES : stores
    STOCK_BATCHES ||--o{ STOCK_TRANSFERS : audits
    OCR_DOCUMENTS ||--o{ LAB_RESULTS : extracts
    STOCK_BATCHES ||--o{ LAB_RESULTS : certifies
    ROLES ||--o{ USERS : assigns
```
