"""Rimozione dal team: un amministratore di tenant agisce solo sui membri del proprio tenant."""
import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.auth.portal_jwt import get_current_user, TokenPayload
from backend.db.database import Base, get_db
from backend.models.team_member import AppTeamMember
from backend.routers import settings_router


@pytest.fixture
def team():
    """Ritorna (rimuovi(membro, utente) -> status, attivo(membro) -> bool); il membro 1 è del tenant t1."""
    engine = create_async_engine(
        "sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    sessions = sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def setup():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with sessions() as db:
            db.add(AppTeamMember(id=1, user_id="u1", email="u1@example.org", app_role="user", tenant_id="t1"))
            await db.commit()

    asyncio.run(setup())

    async def override_db():
        async with sessions() as db:
            yield db
            await db.commit()

    app = FastAPI()
    app.include_router(settings_router.router)
    app.dependency_overrides[get_db] = override_db
    client = TestClient(app)

    def remove(member_id, **claims):
        app.dependency_overrides[get_current_user] = lambda: TokenPayload({"email": "a@example.org", **claims})
        return client.delete(f"/api/settings/team/{member_id}").status_code

    def is_active(member_id):
        async def read():
            async with sessions() as db:
                return (await db.get(AppTeamMember, member_id)).is_active
        return asyncio.run(read())

    yield remove, is_active
    asyncio.run(engine.dispose())


@pytest.mark.parametrize("claims", [
    {"tenant_id": "t2", "tenant_role": "admin"},
    {"tenant_id": "t2", "app_admin_for": ["pramaia-licserver"]},
    {"tenant_role": "admin"},
], ids=["tenant-admin", "app-admin", "senza-tenant"])
def test_other_tenant_cannot_remove(team, claims):
    remove, is_active = team
    assert remove(1, **claims) == 404
    assert is_active(1) is True


@pytest.mark.parametrize("claims", [
    {"tenant_id": "t1", "tenant_role": "admin"},
    {"tenant_id": "t2", "roles": ["admin"]},
], ids=["stesso-tenant", "global-admin"])
def test_allowed_admins_can_remove(team, claims):
    remove, is_active = team
    assert remove(1, **claims) == 204
    assert is_active(1) is False


def test_unknown_member(team):
    remove, _ = team
    assert remove(99, roles=["admin"]) == 404
