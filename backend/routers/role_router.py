"""Ruoli: gruppi di moduli da scegliere in blocco quando si crea una licenza."""
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.portal_jwt import get_current_user, require_admin, TokenPayload
from backend.db.database import get_db
from backend.models.role import Role
from backend.schemas.role_schemas import RoleCreate, RoleUpdate, RoleResponse

router = APIRouter(prefix="/api/roles", tags=["Roles"])


async def _get_role(db: AsyncSession, role_id: int) -> Role:
    role = await db.get(Role, role_id)
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruolo non trovato")
    return role


async def _ensure_unique_name(db: AsyncSession, name: str, exclude_id: int | None = None) -> None:
    result = await db.execute(select(Role).where(Role.name == name))
    existing = result.scalar_one_or_none()
    if existing is not None and existing.id != exclude_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Esiste già un ruolo chiamato «{name}»")


@router.get("/", response_model=List[RoleResponse])
async def list_roles(
    db: AsyncSession = Depends(get_db),
    current_user: TokenPayload = Depends(get_current_user),
):
    result = await db.execute(select(Role).order_by(Role.name))
    return result.scalars().all()


@router.post("/", response_model=RoleResponse, status_code=status.HTTP_201_CREATED)
async def create_role(
    request: RoleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: TokenPayload = Depends(require_admin),
):
    await _ensure_unique_name(db, request.name)
    role = Role(
        name=request.name,
        description=request.description,
        modules=[m.model_dump() for m in request.modules],
        created_by=current_user.email,
    )
    db.add(role)
    await db.commit()
    await db.refresh(role)
    return role


@router.put("/{role_id}", response_model=RoleResponse)
async def update_role(
    role_id: int,
    request: RoleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: TokenPayload = Depends(require_admin),
):
    role = await _get_role(db, role_id)
    await _ensure_unique_name(db, request.name, exclude_id=role_id)
    role.name = request.name
    role.description = request.description
    role.modules = [m.model_dump() for m in request.modules]
    await db.commit()
    await db.refresh(role)
    return role


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(
    role_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: TokenPayload = Depends(require_admin),
):
    role = await _get_role(db, role_id)
    await db.delete(role)
    await db.commit()
