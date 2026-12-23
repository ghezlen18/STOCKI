"""
Asynchronous OCR Ingestion Worker (Celery + Redis, with async in-process fallback).
"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.database import AsyncSessionLocal
from app.models import OCRDocument, OCRStatus, POItem, PurchaseOrder, SystemRule
from app.services.ai_intelligence import apply_learned_corrections
from app.services.ocr_service import OCRRuntimeConfig, OCRService
from app.services.rules_engine import DecisionRulesEngine
from app.tasks.celery_app import celery_app

logger = logging.getLogger(__name__)


async def load_ocr_runtime_config(db) -> OCRRuntimeConfig:
    """Load runtime OCR provider overrides from system_rules (falling back to .env)."""
    cfg = OCRRuntimeConfig()
    res = await db.execute(select(SystemRule).where(SystemRule.category == "OCR_ENGINE"))
    for rule in res.scalars().all():
        if not rule.is_active:
            continue
        if rule.rule_key == "ocr_provider" and rule.value:
            cfg.provider = rule.value.strip()
        elif rule.rule_key == "vision_llm_model" and rule.value:
            cfg.model = rule.value.strip()
        elif rule.rule_key == "vision_llm_base_url" and rule.value:
            cfg.base_url = rule.value.strip()
        elif rule.rule_key == "vision_llm_api_key" and rule.value:
            cfg.api_key = rule.value.strip()
    return cfg


async def _build_po_context(po_id: Optional[int]) -> Optional[dict[str, Any]]:
    if not po_id:
        return None
    async with AsyncSessionLocal() as db:
        res = await db.execute(
            select(PurchaseOrder)
            .options(
                selectinload(PurchaseOrder.supplier),
                selectinload(PurchaseOrder.items).selectinload(POItem.item),
            )
            .where(PurchaseOrder.id == po_id)
        )
        po = res.scalars().first()
        if not po:
            return None
        return {
            "po_id": po.id,
            "po_number": po.po_number,
            "supplier_id": po.supplier_id,
            "currency": po.currency,
            "total_amount": po.total_amount,
            "supplier_name": po.supplier.name if po.supplier else None,
            "items": [
                {
                    "item_id": pi.item_id,
                    "sku": pi.item.sku if pi.item else "",
                    "name": pi.item.name if pi.item else "",
                    "ordered_quantity": pi.ordered_quantity,
                    "unit_price": pi.unit_price,
                    "unit_of_measure": pi.item.unit_of_measure if pi.item else "kg",
                    "min_brix": pi.item.min_brix if pi.item else None,
                    "max_brix": pi.item.max_brix if pi.item else None,
                    "min_ph": pi.item.min_ph if pi.item else None,
                    "max_ph": pi.item.max_ph if pi.item else None,
                    "max_moisture": pi.item.max_moisture if pi.item else None,
                    "shelf_life_days": pi.item.shelf_life_days if pi.item else 180,
                }
                for pi in po.items
            ],
        }


async def run_ocr_pipeline_async(document_id: int) -> dict[str, Any]:
    """Core async workflow executed either by Celery worker or FastAPI BackgroundTasks."""
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(OCRDocument).where(OCRDocument.id == document_id))
        doc = res.scalars().first()
        if not doc:
            logger.error("OCRDocument %s not found", document_id)
            return {"error": "Document not found"}

        po_context = await _build_po_context(doc.po_id)

        try:
            runtime_cfg = await load_ocr_runtime_config(db)
            ocr_service = OCRService(runtime_cfg)
            ocr_result = ocr_service.run_extraction(
                file_path=Path(doc.file_path),
                doc_type=doc.doc_type,
                po_context=po_context,
            )
            doc.raw_extracted_json = dict(ocr_result.extracted_json)
            supplier_id = po_context.get("supplier_id") if po_context else None
            corrected_json, applied_notes = await apply_learned_corrections(
                db, ocr_result.extracted_json, supplier_id
            )
            doc.extracted_json = corrected_json
            doc.confidence_score = ocr_result.confidence_score
            doc.ocr_provider = ocr_result.provider_name

            engine = DecisionRulesEngine(db)
            evaluation = await engine.process_document(doc, is_hitl_approved=False)
            evaluation["learned_corrections_applied"] = applied_notes
            if applied_notes:
                evaluation.setdefault("actions_taken", []).extend(applied_notes)
            evaluation["ocr_meta"] = {
                "provider": ocr_result.provider_name,
                "extraction_mode": ocr_result.extraction_mode,
                "latency_ms": ocr_result.latency_ms,
                "warnings": ocr_result.warnings or [],
            }
            doc.rule_evaluation_json = evaluation
            await db.commit()
            return {
                "document_id": doc.id,
                "status": doc.status.value,
                "confidence_score": doc.confidence_score,
                "evaluation": evaluation,
            }
        except Exception as exc:
            logger.exception("OCR pipeline failed for doc %s: %s", document_id, exc)
            doc.status = OCRStatus.NEEDS_REVIEW
            doc.rule_evaluation_json = {"error": str(exc), "routing_decision": "ERROR_NEEDS_REVIEW"}
            await db.commit()
            return {"document_id": doc.id, "error": str(exc)}


@celery_app.task(name="erp.process_ocr_document", bind=True, max_retries=2)
def process_ocr_document_task(self, document_id: int) -> dict[str, Any]:
    """Celery task entrypoint running the async OCR + Rules Engine pipeline."""
    return asyncio.run(run_ocr_pipeline_async(document_id))
