"""API dei Ruoli (gruppi di moduli): creazione, nomi unici, modifica, cancellazione, permessi."""
import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.auth.portal_jwt import get_current_user, TokenPayload
from backend.db.database import Base, get_db
from backend.models import role as _role_model  # noqa: F401  (registra la tabella)
from backend.routers import role_router


def _user(is_admin: bool) -> TokenPayload:
    return TokenPayload({"email": "operatore@example.org", "roles": ["admin"] if is_admin else ["user"]})


@pytest.fixture
def make_client():
    engine = create_async_engine(
        "sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )

    async def create_tables():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    asyncio.run(create_tables())
    session_factory = sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def override_db():
        async with session_factory() as session:
            yield session

    def factory(is_admin: bool = True) -> TestClient:
        app = FastAPI()
        app.include_router(role_router.router)
        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[get_current_user] = lambda: _user(is_admin)
        return TestClient(app)

    yield factory
    asyncio.run(engine.dispose())


ROLE = {
    "name": "Ufficio tecnico",
    "description": "Ticket e inventario",
    "modules": [
        {"app_id": "pramaia-helpdesk", "code": "tickets"},
        {"app_id": "pramaia-helpdesk", "code": "reports"},
        {"app_id": "pramaia-sysadmin", "code": "reports"},
        {"app_id": "pramaia-helpdesk", "code": "tickets"},
    ],
}


def test_create_keeps_app_of_each_module_and_removes_duplicates(make_client):
    client = make_client()
    r = client.post("/api/roles/", json=ROLE)
    assert r.status_code == 201, r.text
    modules = r.json()["modules"]
    assert modules == [
        {"app_id": "pramaia-helpdesk", "code": "tickets"},
        {"app_id": "pramaia-helpdesk", "code": "reports"},
        {"app_id": "pramaia-sysadmin", "code": "reports"},
    ]
    assert [x["name"] for x in client.get("/api/roles/").json()] == ["Ufficio tecnico"]


def test_name_must_be_unique_and_modules_not_empty(make_client):
    client = make_client()
    assert client.post("/api/roles/", json=ROLE).status_code == 201
    assert client.post("/api/roles/", json=ROLE).status_code == 409
    assert client.post("/api/roles/", json={**ROLE, "name": "Vuoto", "modules": []}).status_code == 422


def test_update_and_delete(make_client):
    client = make_client()
    role_id = client.post("/api/roles/", json=ROLE).json()["id"]
    r = client.put(f"/api/roles/{role_id}", json={**ROLE, "name": "Ufficio IT",
                                                  "modules": [{"app_id": "pramaia-syslog", "code": "logs"}]})
    assert r.status_code == 200
    assert r.json()["name"] == "Ufficio IT"
    assert r.json()["modules"] == [{"app_id": "pramaia-syslog", "code": "logs"}]
    assert client.delete(f"/api/roles/{role_id}").status_code == 204
    assert client.get("/api/roles/").json() == []
    assert client.delete(f"/api/roles/{role_id}").status_code == 404


def test_only_admins_can_change_roles(make_client):
    client = make_client(is_admin=False)
    assert client.get("/api/roles/").status_code == 200
    assert client.post("/api/roles/", json=ROLE).status_code == 403
