"""Ruolo con utenti illimitati (-1): non deve abbassare il totale utenti dell'app e della licenza."""
import pytest

UNLIMITED = 999999


def _app(admin, standard, viewer, enabled=True):
    return {"enabled": enabled, "modules": ["tickets"], "max_instances": 1,
            "users": {"admin": admin, "standard": standard, "viewer": viewer}}


def _issue(client, apps, max_users, **extra):
    r = client.post("/api/licenses/issue-license", json={
        "customer": {"name": "Demo tenant", "vat_or_cf": "01234567890"},
        "entitlements": {"modules": [], "max_users": max_users, "max_instances": 1},
        "apps_entitlements": apps,
        "environment": {"deployment_type": "on_prem", "fingerprint": "abc"},
        "validity": {"expires_at": "2027-12-31"},
        **extra,
    })
    assert r.status_code == 200, r.text
    lic = r.json()["license"]
    body = client.get(f"/api/license-files/{lic['license_id']}/download").json()
    return lic, body.get("license", body)


def _valid(client, lic, **counts):
    r = client.post("/api/licenses/validate", json={
        "license_id": lic["license_id"], "fingerprint": "abc", "app_id": "helpdesk", **counts,
    })
    assert r.status_code == 200, r.text
    return r.json()["valid"]


@pytest.mark.parametrize("users", [(5, -1, 10), (-1, -1, -1)])
def test_unlimited_role_makes_totals_unlimited(client, users):
    lic, signed = _issue(client, {"helpdesk": _app(*users), "communicator": _app(1, 2, 3)}, max_users=21)
    assert lic["entitlements"]["max_users"] == UNLIMITED
    assert signed["entitlements"]["max_users"] == UNLIMITED
    assert signed["apps_entitlements"]["helpdesk"]["max_users"] == UNLIMITED
    # l'altra app ha i suoi limiti: il Portal somma i ruoli come prima
    assert "max_users" not in signed["apps_entitlements"]["communicator"]
    assert _valid(client, lic, check_users=5000)


def test_other_roles_keep_their_limit(client):
    lic, _ = _issue(client, {"helpdesk": _app(5, -1, 10)}, max_users=15)
    assert _valid(client, lic, user_counts_by_role={"admin": 5, "standard": 5000})
    assert not _valid(client, lic, user_counts_by_role={"admin": 6, "standard": 1})


def test_global_total_caps_unlimited_roles(client):
    _, signed = _issue(client, {"helpdesk": _app(5, -1, 10)}, max_users=15, global_limits={"max_total_users": 100})
    assert signed["entitlements"]["max_users"] == 100
    assert signed["apps_entitlements"]["helpdesk"]["max_users"] == 100


def test_without_unlimited_roles_nothing_changes(client):
    apps = {"helpdesk": _app(5, 20, 10), "communicator": _app(-1, 1, 1, enabled=False)}
    lic, signed = _issue(client, apps, max_users=35)
    assert lic["entitlements"]["max_users"] == signed["entitlements"]["max_users"] == 35
    assert "max_users" not in signed["apps_entitlements"]["helpdesk"]
