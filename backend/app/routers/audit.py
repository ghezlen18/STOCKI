from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import AuditLog, User
from app.schemas import AuditLogRead
from app.security import require_permission

router = APIRouter(prefix="/api/audit", tags=["Audit Trail & Compliance"])


@router.get("/logs", response_model=list[AuditLogRead])
async def list_audit_logs(
    action: Optional[str] = None,
    entity_type: Optional[str] = None,
    department: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=500),
    _user: User = Depends(require_permission("audit_view")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(AuditLog).order_by(desc(AuditLog.created_at), desc(AuditLog.id)).limit(limit)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if department:
        stmt = stmt.where(AuditLog.department == department)
    if search:
        pattern = f"%{search}%"
        stmt = stmt.where(
            or_(
                AuditLog.summary.ilike(pattern),
                AuditLog.actor_name.ilike(pattern),
                AuditLog.entity_id.ilike(pattern),
            )
        )
    res = await db.execute(stmt)
    return list(res.scalars().all())
