"""
Role-Based Access Control (RBAC), Password Hashing (PBKDF2-SHA256),
HMAC-SHA256 JWT Authentication, and Compliance Audit Logging.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any, Optional

from fastapi import Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.models import AuditLog, User

bearer_scheme = HTTPBearer(auto_error=False)


# ---------------------------------------------------------------------------
# Password Hashing (stdlib PBKDF2-HMAC-SHA256)
# ---------------------------------------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash.startswith("pbkdf2_sha256$"):
        return hmac.compare_digest(password, stored_hash)
    try:
        _, salt, expected_hex = stored_hash.split("$", 2)
    except ValueError:
        return False
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return hmac.compare_digest(dk.hex(), expected_hex)


# ---------------------------------------------------------------------------
# Compact Standards-Compliant HS256 JWT (stdlib only)
# ---------------------------------------------------------------------------

def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(user: User) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    now = int(time.time())
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role.name if user.role else "NONE",
        "iat": now,
        "exp": now + settings.JWT_EXPIRE_MINUTES * 60,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed authentication token")
    h_b64, p_b64, s_b64 = parts
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    if not hmac.compare_digest(_b64url_encode(expected_sig), s_b64):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token signature")

    payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired, please sign in again")
    return payload


# ---------------------------------------------------------------------------
# FastAPI Auth & RBAC Dependencies
# ---------------------------------------------------------------------------

async def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    token: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> User:
    raw_token = credentials.credentials if credentials else token
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_access_token(raw_token)
    user_id = int(payload["sub"])
    res = await db.execute(
        select(User).options(selectinload(User.role)).where(User.id == user_id)
    )
    user = res.scalars().first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account inactive or not found")
    return user


def user_has_permission(user: User, perm: str) -> bool:
    if not user.role:
        return False
    perms = user.role.permissions or {}
    if perms.get("*") is True:
        return True
    if perms.get(perm) is True:
        return True
    # Chef de Département (`view_all`) can see all operational modules, except admin-only rules/schema/users management
    if perms.get("view_all") is True and perm not in ("rules_manage", "schema_manage", "users_manage"):
        return True
    return False


def get_allowed_doc_types(user: User) -> Optional[list[str]]:
    """Returns allowed OCRDocType values for the user's department, or None if unrestricted."""
    if not user.role:
        return []
    perms = user.role.permissions or {}
    if perms.get("*") is True or perms.get("view_all") is True:
        return None
    allowed = perms.get("ocr_doc_types")
    if isinstance(allowed, list):
        return [str(x) for x in allowed]
    return []


def require_permission(perm: str):
    async def _guard(user: User = Depends(get_current_user)) -> User:
        if not user_has_permission(user, perm):
            role_name = user.role.name if user.role else "NO_ROLE"
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: role '{role_name}' ({user.department}) does not have '{perm}' privilege.",
            )
        return user

    return _guard


# ---------------------------------------------------------------------------
# Audit Trail Helper
# ---------------------------------------------------------------------------

async def record_audit(
    db: AsyncSession,
    *,
    action: str,
    entity_type: str,
    summary: str,
    entity_id: Optional[str | int] = None,
    details: Optional[dict[str, Any]] = None,
    user: Optional[User] = None,
    actor_name: str = "RULES_ENGINE",
    actor_role: str = "SYSTEM",
    department: str = "Automation",
) -> AuditLog:
    entry = AuditLog(
        user_id=user.id if user else None,
        actor_name=user.full_name if user else actor_name,
        actor_role=(user.role.name if (user and user.role) else actor_role),
        department=user.department if user else department,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        summary=summary,
        details=details or {},
    )
    db.add(entry)
    await db.flush()
    return entry
