"""Aggiorna licenza (sostituzione con nuovo ID) e revoca: stati, collegamenti, download bloccato."""
import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.auth.portal_jwt import get_current_user, TokenPayload
from backend.db.database import Base, get_db
from backend.models import license as _license_model  # noqa: F401  (registra le tabelle)
from backend.routers import license_router, license_file_router


@pytest.fixture
def client():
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

    app = FastAPI()
    app.include_router(license_file_router.router)
    app.include_router(license_router.router)
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: TokenPayload(
        {"email": "admin@example.org", "roles": ["admin"], "tenant_id": "t1"}
    )
    yield TestClient(app)
    asyncio.run(engine.dispose())


def _payload(modules):
    return {
        "customer": {"name": "Comune di Prova", "vat_or_cf": "01234567890"},
        "entitlements": {"modules": modules, "max_users": 10, "max_instances": 1},
        "environment": {"deployment_type": "on_prem", "fingerprint": "abc"},
        "validity": {"expires_at": "2027-12-31"},
    }


def _issue(client, modules):
    r = client.post("/api/licenses/issue-license", json=_payload(modules))
    assert r.status_code == 200, r.text
    return r.json()["license"]["license_id"]


def _get(client, license_id):
    r = client.get(f"/api/licenses/license/{license_id}")
    assert r.status_code == 200, r.text
    return r.json()


def test_replace_issues_new_id_and_links_both(client):
    old_id = _issue(client, ["tickets"])
    r = client.post(f"/api/licenses/{old_id}/replace", json=_payload(["tickets", "reports"]))
    assert r.status_code == 200, r.text
    new = r.json()["license"]
    assert new["license_id"] != old_id
    assert new["entitlements"]["modules"] == ["tickets", "reports"]
    assert new["status"] == "active"
    assert new["replaces_license_id"] == old_id

    old = _get(client, old_id)
    assert old["status"] == "superseded"
    assert old["replaced_by_license_id"] == new["license_id"]
    assert old["entitlements"]["modules"] == ["tickets"]  # la vecchia resta com'era, per lo storico

    # una licenza già sostituita non si aggiorna di nuovo né si revoca: si lavora sulla nuova
    assert client.post(f"/api/licenses/{old_id}/replace", json=_payload(["x"])).status_code == 400
    assert client.post("/api/licenses/revoke", json={"license_id": old_id, "reason": "x"}).status_code == 400

    # il file della vecchia non si scarica più, quello della nuova sì
    assert client.get(f"/api/license-files/{old_id}/download").status_code == 409
    assert client.get(f"/api/license-files/{new['license_id']}/download").status_code == 200


def test_replace_unknown_license_is_404(client):
    assert client.post("/api/licenses/LIC-NON-ESISTE/replace", json=_payload(["a"])).status_code == 404


def test_revoke_records_reason_and_blocks_download_and_update(client):
    license_id = _issue(client, ["tickets"])
    r = client.post("/api/licenses/revoke", json={"license_id": license_id, "reason": "Contratto disdetto"})
    assert r.status_code == 200, r.text

    lic = _get(client, license_id)
    assert lic["status"] == "revoked"
    assert lic["revocation_reason"] == "Contratto disdetto"
    assert lic["revoked_by"] == "admin@example.org"

    assert client.get(f"/api/license-files/{license_id}/download").status_code == 409
    assert client.post(f"/api/licenses/{license_id}/replace", json=_payload(["a"])).status_code == 400
    assert client.post("/api/licenses/revoke", json={"license_id": license_id, "reason": "x"}).status_code == 400

    v = client.post("/api/licenses/validate", json={"license_id": license_id})
    assert v.status_code == 200 and v.json()["valid"] is False


def _signed_entitlements(client, license_id):
    r = client.get(f"/api/license-files/{license_id}/download")
    assert r.status_code == 200, r.text
    body = r.json()
    lic = body.get("license", body)
    return lic["entitlements"]


def test_concurrent_users_and_version_go_into_signed_file(client):
    payload = _payload(["tickets"])
    payload["entitlements"].update({"max_concurrent_users": 5, "max_version": "2.x"})
    r = client.post("/api/licenses/issue-license", json=payload)
    assert r.status_code == 200, r.text
    lic = r.json()["license"]
    assert lic["entitlements"]["max_concurrent_users"] == 5

    ent = _signed_entitlements(client, lic["license_id"])
    assert ent["max_concurrent_users"] == 5
    assert ent["max_version"] == "2.x"

    # senza limite il campo non compare: i file restano come prima per le app che non lo conoscono
    plain_id = _issue(client, ["tickets"])
    assert "max_concurrent_users" not in _signed_entitlements(client, plain_id)


def test_concurrent_users_must_be_positive(client):
    payload = _payload(["tickets"])
    payload["entitlements"]["max_concurrent_users"] = 0
    assert client.post("/api/licenses/issue-license", json=payload).status_code == 422
