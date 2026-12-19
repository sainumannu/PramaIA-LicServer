"""Limiti globali di una licenza con limiti diversi per ogni app: finiscono nel file firmato e valgono."""


def _issue(client, **extra):
    r = client.post("/api/licenses/issue-license", json={
        "customer": {"name": "Demo tenant", "vat_or_cf": "01234567890"},
        "entitlements": {"modules": [], "max_users": 16, "max_instances": 1},
        "apps_entitlements": {"helpdesk": {
            "enabled": True, "modules": ["tickets"],
            "users": {"admin": 50, "standard": 50, "viewer": 50}, "max_instances": 1,
        }},
        "environment": {"deployment_type": "on_prem", "fingerprint": "abc"},
        "validity": {"expires_at": "2027-12-31"},
        **extra,
    })
    assert r.status_code == 200, r.text
    return r.json()["license"]


def _validate(client, license_id, standard):
    r = client.post("/api/licenses/validate", json={
        "license_id": license_id, "fingerprint": "abc", "app_id": "helpdesk",
        "user_counts_by_role": {"admin": 5, "standard": standard},
    })
    assert r.status_code == 200, r.text
    return r.json()


def test_total_users_is_signed_and_enforced(client):
    # Stesso payload della pagina Licenze: solo i limiti impostati
    lic = _issue(client, global_limits={"max_total_users": 20})
    body = client.get(f"/api/license-files/{lic['license_id']}/download").json()
    assert body.get("license", body)["global_limits"]["max_total_users"] == 20
    assert _validate(client, lic["license_id"], 15)["valid"] is True
    assert _validate(client, lic["license_id"], 16)["valid"] is False


def test_without_global_limits_there_is_no_total(client):
    lic = _issue(client)
    assert lic["global_limits"] is None
    assert _validate(client, lic["license_id"], 45)["valid"] is True
