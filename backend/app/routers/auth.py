from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import Role, User
from app.schemas import LoginRequest, LoginResponse, RoleRead, UserCreate, UserRead, UserUpdate
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    record_audit,
    require_permission,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication & RBAC"])


@router.post("/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(User).options(selectinload(User.role)).where(User.email == payload.email.strip().lower())
    )
    user = res.scalars().first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated. Contact your ERP Administrator.",
        )

    token = create_access_token(user)
    await record_audit(
        db,
        user=user,
        action="USER_LOGIN",
        entity_type="User",
        entity_id=user.id,
        summary=f"{user.full_name} ({user.role.name if user.role else 'NONE'}) signed in",
        details={"email": user.email, "department": user.department},
    )
    await db.commit()
    return LoginResponse(access_token=token, user=UserRead.model_validate(user))


@router.get("/me", response_model=UserRead)
async def get_me(current_user: User = Depends(get_current_user)):
    return UserRead.model_validate(current_user)


@router.get("/roles", response_model=list[RoleRead])
async def list_roles(
    _user: User = Depends(require_permission("audit_view")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Role).order_by(Role.id))
    return list(res.scalars().all())


@router.get("/users", response_model=list[UserRead])
async def list_users(
    _user: User = Depends(require_permission("users_manage")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).options(selectinload(User.role)).order_by(User.id))
    return list(res.scalars().all())


@router.post("/users", response_model=UserRead, status_code=201)
async def create_user(
    payload: UserCreate,
    admin: User = Depends(require_permission("users_manage")),
    db: AsyncSession = Depends(get_db),
):
    existing = (
        await db.execute(select(User).where(User.email == payload.email.strip().lower()))
    ).scalars().first()
    if existing:
        raise HTTPException(status_code=400, detail="A user with this email already exists")

    role = (await db.execute(select(Role).where(Role.id == payload.role_id))).scalars().first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")

    new_user = User(
        email=payload.email.strip().lower(),
        full_name=payload.full_name.strip(),
        department=payload.department.strip(),
        hashed_password=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
    )
    db.add(new_user)
    await db.flush()

    await record_audit(
        db,
        user=admin,
        action="USER_CREATE",
        entity_type="User",
        entity_id=new_user.id,
        summary=f"Created user {new_user.full_name} ({new_user.email}) with role {role.name}",
        details={"department": new_user.department, "role": role.name},
    )
    await db.commit()

    refreshed = (
        await db.execute(select(User).options(selectinload(User.role)).where(User.id == new_user.id))
    ).scalars().one()
    return UserRead.model_validate(refreshed)


@router.patch("/users/{user_id}", response_model=UserRead)
async def update_user(
    user_id: int,
    payload: UserUpdate,
    admin: User = Depends(require_permission("users_manage")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).options(selectinload(User.role)).where(User.id == user_id))
    target = res.scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    changes: dict = {}
    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
        changes["full_name"] = target.full_name
    if payload.department is not None:
        target.department = payload.department.strip()
        changes["department"] = target.department
    if payload.role_id is not None:
        role = (await db.execute(select(Role).where(Role.id == payload.role_id))).scalars().first()
        if not role:
            raise HTTPException(status_code=404, detail="Role not found")
        target.role_id = role.id
        target.role = role
        changes["role"] = role.name
    if payload.is_active is not None:
        target.is_active = payload.is_active
        changes["is_active"] = payload.is_active
    if payload.password:
        target.hashed_password = hash_password(payload.password)
        changes["password_reset"] = True

    await record_audit(
        db,
        user=admin,
        action="USER_UPDATE",
        entity_type="User",
        entity_id=target.id,
        summary=f"Updated account privileges for {target.full_name} ({target.email})",
        details=changes,
    )
    await db.commit()
    db.expire_all()

    refreshed = (
        await db.execute(
            select(User)
            .execution_options(populate_existing=True)
            .options(selectinload(User.role))
            .where(User.id == user_id)
        )
    ).scalars().one()
    return UserRead.model_validate(refreshed)
