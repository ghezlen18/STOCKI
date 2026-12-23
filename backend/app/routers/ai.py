from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import OCRCorrection, User
from app.schemas import (
    AnomalySummary,
    ForecastSummary,
    MLRegistryStatusRead,
    OCRCorrectionRead,
    WhatIfRequest,
    WhatIfResponse,
)
from app.security import record_audit, require_permission
from app.services.ai_intelligence import (
    compute_forecast,
    detect_anomalies,
    run_what_if_simulation,
)
from app.services.ml_models import ensure_models_loaded, train_and_save_all_models

router = APIRouter(prefix="/api/ai", tags=["AI Intelligence & Forecasting"])


@router.get("/forecast", response_model=ForecastSummary)
async def get_ai_forecast(
    _user: User = Depends(require_permission("ai_insights")),
    db: AsyncSession = Depends(get_db),
):
    """Predictive demand (30/60/90d), dynamic reorder points, 90d cash-flow & AR credit limits."""
    return await compute_forecast(db)


@router.post("/simulate", response_model=WhatIfResponse)
async def simulate_what_if(
    payload: WhatIfRequest,
    _user: User = Depends(require_permission("ai_insights")),
    db: AsyncSession = Depends(get_db),
):
    """Interactive What-If simulation for supplier price shifts, delays, demand surges & AR delays."""
    return await run_what_if_simulation(db, payload)


@router.get("/anomalies", response_model=AnomalySummary)
async def get_ai_anomalies(
    _user: User = Depends(require_permission("ai_insights")),
    db: AsyncSession = Depends(get_db),
):
    """Continuous anomaly & fraud radar (price outliers, Split-PO, SoD conflicts, QA drift, AR risk)."""
    return await detect_anomalies(db)


@router.get("/corrections", response_model=list[OCRCorrectionRead])
async def list_learned_corrections(
    _user: User = Depends(require_permission("ai_insights")),
    db: AsyncSession = Depends(get_db),
):
    """List human-in-the-loop (HITL) OCR corrections learned by the active-learning loop."""
    res = await db.execute(
        select(OCRCorrection).order_by(desc(OCRCorrection.created_at)).limit(100)
    )
    return list(res.scalars().all())


@router.get("/ml/status", response_model=MLRegistryStatusRead)
async def get_ml_models_status(
    _user: User = Depends(require_permission("ai_insights")),
):
    """Return status, artifact filenames, features, and held-out test metrics of all 3 trained scikit-learn models."""
    return ensure_models_loaded()


@router.post("/ml/retrain", response_model=MLRegistryStatusRead)
async def retrain_ml_models(
    current_user: User = Depends(require_permission("ai_insights")),
    db: AsyncSession = Depends(get_db),
):
    """Retrain IsolationForest, GradientBoostingRegressor, and RandomForestRegressor and persist new `.joblib` artifacts."""
    manifest = train_and_save_all_models()
    await record_audit(
        db,
        user=current_user,
        action="ML_MODELS_RETRAIN",
        entity_type="MLRegistry",
        entity_id="scikit-learn",
        summary=f"Retrained {len(manifest['models'])} scikit-learn ML models and refreshed .joblib artifacts",
        details={m["key"]: m["metrics"] for m in manifest["models"]},
    )
    await db.commit()
    return manifest
