from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import AsyncSessionLocal, init_db
from app.routers import ai, audit, auth, dashboard, finance, inventory, master_data, procurement, schema_studio
from app.seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    async with AsyncSessionLocal() as db:
        await seed_database(db)
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="MRIGLA ERP (مريڨلة ERP): Holistic Web-Based ERP with OCR-Automated Procurement, 3-Way Matching, Quality Gate, RBAC & Audit Trail.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(audit.router)
app.include_router(dashboard.router)
app.include_router(procurement.router)
app.include_router(inventory.router)
app.include_router(finance.router)
app.include_router(master_data.router)
app.include_router(ai.router)
app.include_router(schema_studio.router)


@app.get("/health", tags=["System"])
async def health_check():
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "ocr_provider": settings.OCR_PROVIDER,
        "celery_enabled": settings.USE_CELERY,
    }
