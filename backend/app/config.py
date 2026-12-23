from pydantic_settings import BaseSettings, SettingsConfigDict
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    APP_NAME: str = "STOCKI ERP — Smart Inventory & OCR Procurement"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"

    # Database: PostgreSQL async URL in production; SQLite async fallback for zero-setup local dev
    DATABASE_URL: str = f"sqlite+aiosqlite:///{(BASE_DIR / 'erp_local.db').as_posix()}"

    # Redis & Celery
    REDIS_URL: str = "redis://localhost:6379/0"
    USE_CELERY: bool = False  # Set True when Celery + Redis worker is running (Docker default: True)

    # OCR Engine configuration: "paddleocr" | "hybrid" | "gemini_vision" | "docling" | "vision_llm"
    OCR_PROVIDER: str = "paddleocr"
    VISION_LLM_API_KEY: str = ""
    VISION_LLM_BASE_URL: str = "https://api.openai.com/v1"
    VISION_LLM_MODEL: str = "gpt-4o-mini"

    # Storage
    UPLOAD_DIR: str = str(BASE_DIR / "uploads")

    # Auth / JWT
    JWT_SECRET: str = "holistic-erp-dev-secret-change-in-production"
    JWT_EXPIRE_MINUTES: int = 720

    # CORS
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Default configurable business rules (overridable via system_rules table)
    DEFAULT_QTY_TOLERANCE_PCT: float = 2.0
    DEFAULT_PRICE_TOLERANCE_PCT: float = 2.0
    DEFAULT_OCR_CONFIDENCE_THRESHOLD: float = 0.85

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


settings = Settings()
Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
