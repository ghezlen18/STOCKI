from __future__ import annotations

import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.models import (
    Item,
    OCRDocType,
    OCRDocument,
    OCRStatus,
    POItem,
    POStatus,
    PurchaseOrder,
    User,
)
from app.schemas import (
    OCRDocumentRead,
    OCRReviewRequest,
    PurchaseOrderCreate,
    PurchaseOrderRead,
)
from app.security import (
    get_allowed_doc_types,
    get_current_user,
    record_audit,
    require_permission,
)
from app.services.ai_intelligence import capture_hitl_corrections
from app.services.custom_fields import validate_custom_attributes_write
from app.services.rules_engine import DecisionRulesEngine
from app.tasks.ocr_tasks import process_ocr_document_task, run_ocr_pipeline_async

router = APIRouter(prefix="/api/procurement", tags=["Procurement & OCR"])


def _serialize_doc(doc: OCRDocument) -> OCRDocumentRead:
    return OCRDocumentRead(
        id=doc.id,
        po_id=doc.po_id,
        po_number=doc.purchase_order.po_number if doc.purchase_order else (doc.extracted_json or {}).get("po_number"),
        doc_type=doc.doc_type,
        original_filename=doc.original_filename,
        file_path=doc.file_path,
        mime_type=doc.mime_type,
        ocr_provider=doc.ocr_provider,
        extracted_json=doc.extracted_json or {},
        rule_evaluation_json=doc.rule_evaluation_json or {},
        confidence_score=doc.confidence_score,
        status=doc.status,
        uploaded_by=doc.uploaded_by,
        reviewed_by=doc.reviewed_by,
        review_notes=doc.review_notes,
        created_at=doc.created_at,
        processed_at=doc.processed_at,
    )


# ---------------------------------------------------------------------------
# Purchase Orders
# ---------------------------------------------------------------------------

@router.get("/purchase-orders", response_model=list[PurchaseOrderRead])
async def list_purchase_orders(
    status: Optional[POStatus] = None,
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(PurchaseOrder)
        .options(
            selectinload(PurchaseOrder.supplier),
            selectinload(PurchaseOrder.items).selectinload(POItem.item).selectinload(Item.quality_specs),
        )
        .order_by(desc(PurchaseOrder.created_at))
    )
    if status:
        stmt = stmt.where(PurchaseOrder.status == status)
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post("/purchase-orders", response_model=PurchaseOrderRead, status_code=201)
async def create_purchase_order(
    payload: PurchaseOrderCreate,
    current_user: User = Depends(require_permission("procurement")),
    db: AsyncSession = Depends(get_db),
):
    total = round(sum(i.ordered_quantity * i.unit_price for i in payload.items), 2)
    validated_attrs = await validate_custom_attributes_write(
        db, current_user, "PURCHASE_ORDER", payload.custom_attributes, {}
    )
    po = PurchaseOrder(
        po_number=payload.po_number,
        supplier_id=payload.supplier_id,
        expected_delivery_date=payload.expected_delivery_date,
        currency=payload.currency,
        total_amount=total,
        status=POStatus.ISSUED,
        notes=payload.notes,
        custom_attributes=validated_attrs,
    )
    if payload.order_date:
        po.order_date = payload.order_date
    db.add(po)
    await db.flush()

    for item in payload.items:
        db.add(
            POItem(
                po_id=po.id,
                item_id=item.item_id,
                ordered_quantity=item.ordered_quantity,
                unit_price=item.unit_price,
            )
        )
    await record_audit(
        db,
        user=current_user,
        action="PO_CREATE",
        entity_type="PurchaseOrder",
        entity_id=po.po_number,
        summary=f"Issued Purchase Order {po.po_number} totaling {po.total_amount} {po.currency}",
        details={"supplier_id": po.supplier_id, "line_count": len(payload.items)},
    )
    await db.commit()

    res = await db.execute(
        select(PurchaseOrder)
        .options(
            selectinload(PurchaseOrder.supplier),
            selectinload(PurchaseOrder.items).selectinload(POItem.item).selectinload(Item.quality_specs),
        )
        .where(PurchaseOrder.id == po.id)
    )
    return res.scalars().first()


# ---------------------------------------------------------------------------
# OCR Upload & Processing Endpoint
# ---------------------------------------------------------------------------

@router.post("/upload", response_model=OCRDocumentRead, status_code=202)
async def upload_procurement_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    doc_type: OCRDocType = Form(...),
    po_id: Optional[int] = Form(None),
    uploaded_by: Optional[str] = Form(None),
    sync_mode: bool = Form(False),
    current_user: User = Depends(require_permission("dock_upload")),
    db: AsyncSession = Depends(get_db),
):
    """
    Accepts PDF or camera/scanned image uploads, persists the raw file,
    creates an OCRDocument (status=PROCESSING), and triggers async OCR + Rules Engine
    via Celery + Redis (or in-process BackgroundTasks when USE_CELERY=False).
    """
    allowed_types = get_allowed_doc_types(current_user)
    if allowed_types is not None and doc_type.value not in allowed_types:
        raise HTTPException(
            status_code=403,
            detail=f"Department role '{current_user.role.name if current_user.role else 'NONE'}' cannot upload {doc_type.value} documents. Allowed: {allowed_types}",
        )

    upload_dir = Path(settings.UPLOAD_DIR)
    upload_dir.mkdir(parents=True, exist_ok=True)

    original_name = file.filename or "document.bin"
    ext = Path(original_name).suffix.lower() or ".bin"
    allowed_exts = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".tiff", ".tif", ".bmp", ".txt", ".json"}
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file extension '{ext}'. Allowed: {', '.join(sorted(allowed_exts))}",
        )

    safe_stem = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in Path(original_name).stem)[:60]
    unique_filename = f"{safe_stem}_{uuid.uuid4().hex[:8]}{ext}"
    dest_path = upload_dir / unique_filename

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    max_bytes = 15 * 1024 * 1024  # 15 MB security cap
    if len(content) > max_bytes:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds 15 MB maximum limit")
    dest_path.write_bytes(content)

    doc = OCRDocument(
        po_id=po_id,
        doc_type=doc_type,
        original_filename=original_name,
        file_path=str(dest_path),
        mime_type=file.content_type or "application/octet-stream",
        ocr_provider=settings.OCR_PROVIDER,
        status=OCRStatus.PROCESSING,
        uploaded_by=uploaded_by or current_user.full_name,
    )
    db.add(doc)
    await db.flush()
    await record_audit(
        db,
        user=current_user,
        action="OCR_UPLOAD",
        entity_type="OCRDocument",
        entity_id=doc.id,
        summary=f"Uploaded {doc_type.value} scan '{original_name}'",
        details={"po_id": po_id, "doc_type": doc_type.value, "filename": original_name},
    )
    await db.commit()
    await db.refresh(doc)

    doc_id = doc.id

    # Dispatch OCR + Rules Engine pipeline
    if sync_mode:
        await run_ocr_pipeline_async(doc_id)
        db.expire_all()
    elif settings.USE_CELERY:
        try:
            process_ocr_document_task.delay(doc_id)
        except Exception:
            # Graceful fallback if broker is temporarily unavailable
            background_tasks.add_task(run_ocr_pipeline_async, doc_id)
    else:
        background_tasks.add_task(run_ocr_pipeline_async, doc_id)

    res = await db.execute(
        select(OCRDocument)
        .execution_options(populate_existing=True)
        .options(selectinload(OCRDocument.purchase_order))
        .where(OCRDocument.id == doc_id)
    )
    return _serialize_doc(res.scalars().one())


# ---------------------------------------------------------------------------
# OCR Documents Query, Preview & HITL Review
# ---------------------------------------------------------------------------

@router.get("/documents", response_model=list[OCRDocumentRead])
async def list_ocr_documents(
    status: Optional[OCRStatus] = None,
    doc_type: Optional[OCRDocType] = None,
    current_user: User = Depends(require_permission("ocr_review")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(OCRDocument)
        .options(selectinload(OCRDocument.purchase_order))
        .order_by(desc(OCRDocument.created_at))
    )
    allowed_types = get_allowed_doc_types(current_user)
    if allowed_types is not None:
        enum_vals = [OCRDocType(t) for t in allowed_types if t in OCRDocType._value2member_map_]
        stmt = stmt.where(OCRDocument.doc_type.in_(enum_vals))
    if status:
        stmt = stmt.where(OCRDocument.status == status)
    if doc_type:
        stmt = stmt.where(OCRDocument.doc_type == doc_type)
    res = await db.execute(stmt)
    return [_serialize_doc(d) for d in res.scalars().all()]


@router.get("/documents/{document_id}", response_model=OCRDocumentRead)
async def get_ocr_document(
    document_id: int,
    current_user: User = Depends(require_permission("ocr_review")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(OCRDocument)
        .options(selectinload(OCRDocument.purchase_order))
        .where(OCRDocument.id == document_id)
    )
    doc = res.scalars().first()
    if not doc:
        raise HTTPException(status_code=404, detail="OCR document not found")
    allowed_types = get_allowed_doc_types(current_user)
    if allowed_types is not None and doc.doc_type.value not in allowed_types:
        raise HTTPException(status_code=403, detail="Access denied: document belongs to another department")
    return _serialize_doc(doc)


@router.get("/documents/{document_id}/file")
async def get_ocr_document_file(
    document_id: int,
    current_user: User = Depends(require_permission("ocr_review")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(OCRDocument).where(OCRDocument.id == document_id))
    doc = res.scalars().first()
    if not doc:
        raise HTTPException(status_code=404, detail="OCR document not found")
    allowed_types = get_allowed_doc_types(current_user)
    if allowed_types is not None and doc.doc_type.value not in allowed_types:
        raise HTTPException(status_code=403, detail="Access denied: document belongs to another department")
    path = Path(doc.file_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stored document file not found on disk")
    return FileResponse(path=path, media_type=doc.mime_type, filename=doc.original_filename)


@router.post("/documents/{document_id}/review", response_model=OCRDocumentRead)
async def review_ocr_document(
    document_id: int,
    payload: OCRReviewRequest,
    current_user: User = Depends(require_permission("ocr_review")),
    db: AsyncSession = Depends(get_db),
):
    """
    Human-in-the-Loop (HITL) verification endpoint.
    Saves operator corrections to `extracted_json` and re-runs the Decision Rules Engine
    on APPROVE, or marks the document REJECTED.
    """
    res = await db.execute(
        select(OCRDocument)
        .options(selectinload(OCRDocument.purchase_order))
        .where(OCRDocument.id == document_id)
    )
    doc = res.scalars().first()
    if not doc:
        raise HTTPException(status_code=404, detail="OCR document not found")
    allowed_types = get_allowed_doc_types(current_user)
    if allowed_types is not None and doc.doc_type.value not in allowed_types:
        raise HTTPException(status_code=403, detail="Access denied: cannot verify another department's document")

    if not doc.raw_extracted_json and doc.extracted_json:
        doc.raw_extracted_json = dict(doc.extracted_json)
    doc.extracted_json = payload.extracted_json
    if payload.po_id is not None:
        doc.po_id = payload.po_id
    doc.reviewed_by = current_user.full_name
    doc.review_notes = payload.review_notes

    if payload.action == "REJECT":
        doc.status = OCRStatus.REJECTED
        doc.processed_at = datetime.utcnow()
        eval_data = dict(doc.rule_evaluation_json or {})
        eval_data["routing_decision"] = "REJECTED_BY_OPERATOR"
        eval_data.setdefault("actions_taken", []).append(
            f"Document rejected by {current_user.full_name}: {payload.review_notes or 'No reason provided'}"
        )
        doc.rule_evaluation_json = eval_data
        await record_audit(
            db,
            user=current_user,
            action="OCR_REJECT",
            entity_type="OCRDocument",
            entity_id=doc.id,
            summary=f"Rejected {doc.doc_type.value} document #{doc.id}",
            details={"notes": payload.review_notes},
        )
        await db.commit()
    else:
        learned = await capture_hitl_corrections(
            db, doc, payload.extracted_json, current_user.full_name
        )
        engine = DecisionRulesEngine(db)
        evaluation = await engine.process_document(
            doc,
            is_hitl_approved=True,
            force_override_discrepancy=payload.force_override_discrepancy,
        )
        if learned:
            evaluation["learned_corrections_recorded"] = len(learned)
            evaluation.setdefault("actions_taken", []).append(
                f"Active Learning recorded {len(learned)} HITL field correction(s) for future scans"
            )
            doc.rule_evaluation_json = evaluation
        await record_audit(
            db,
            user=current_user,
            action="OCR_APPROVE",
            entity_type="OCRDocument",
            entity_id=doc.id,
            summary=f"HITL verified {doc.doc_type.value} #{doc.id} -> {evaluation.get('routing_decision')}",
            details={
                "force_override": payload.force_override_discrepancy,
                "notes": payload.review_notes,
                "routing_decision": evaluation.get("routing_decision"),
                "learned_corrections": len(learned),
            },
        )
        await db.commit()

    refreshed = await db.execute(
        select(OCRDocument)
        .options(selectinload(OCRDocument.purchase_order))
        .where(OCRDocument.id == document_id)
    )
    return _serialize_doc(refreshed.scalars().one())
