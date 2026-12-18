"""Una licenza è accessibile solo al proprio tenant, oppure a un admin. Fixture in conftest.py (tenant t1)."""
import pytest

from backend.auth.portal_jwt import get_current_user, TokenPayload


def _login(client, tenant_id, roles=("user",)):
    client.app.dependency_overrides[get_current_user] = lambda: TokenPayload(
        {"email": "utente@example.org", "roles": list(roles), "tenant_id": tenant_id}
    )


@pytest.fixture
def license_id(client):
    r = client.post("/api/licenses/issue-license", json={
        "customer": {"name": "Demo", "vat_or_cf": "01234567890"},
        "entitlements": {"modules": ["tickets"]},
        "validity": {"expires_at": "2099-12-31"},
    })
    assert r.status_code == 200, r.text
    return r.json()["license"]["license_id"]


def _read(client, license_id):
    return client.get(f"/api/licenses/license/{license_id}")


def _deactivate(client, license_id):
    return client.post("/api/licenses/deactivate", json={"license_id": license_id})


def test_other_tenant_is_denied_and_license_stays_active(client, license_id):
    _login(client, "t2")
    assert _read(client, license_id).status_code == 403
    assert _deactivate(client, license_id).status_code == 403
    for action in ("generate", "download"):
        assert client.get(f"/api/license-files/{license_id}/{action}").status_code == 403

    _login(client, "t1")
    assert _read(client, license_id).json()["status"] == "active"


def test_same_tenant_can_read_and_deactivate(client, license_id):
    _login(client, "t1")
    assert _read(client, license_id).status_code == 200
    assert _deactivate(client, license_id).status_code == 200


def test_admin_of_another_tenant_has_access(client, license_id):
    _login(client, "t2", roles=("admin",))
    assert _read(client, license_id).status_code == 200
    assert _deactivate(client, license_id).status_code == 200


def test_unknown_license(client):
    assert _read(client, "LIC-NO").status_code == 404
    assert _deactivate(client, "LIC-NO").status_code == 400
