"""Licenza non multi-app: ogni app riceve solo i moduli del suo catalogo, non la lista intera.

Cataloghi delle app di prova: APP_CATALOGS in conftest.py ("reports" è in due app).
"""


def _payload(modules, **entitlements):
    return {
        "customer": {"name": "Demo tenant", "vat_or_cf": "01234567890"},
        "entitlements": {"modules": modules, "max_users": 10, "max_instances": 2, **entitlements},
        "environment": {"deployment_type": "on_prem", "fingerprint": "abc"},
        "validity": {"expires_at": "2027-12-31"},
    }


def _issue(client, modules, **entitlements):
    r = client.post("/api/licenses/issue-license", json=_payload(modules, **entitlements))
    assert r.status_code == 200, r.text
    return r.json()["license"]


def _signed(client, license_id):
    r = client.get(f"/api/license-files/{license_id}/download")
    assert r.status_code == 200, r.text
    body = r.json()
    return body.get("license", body)


def test_modules_go_only_to_the_apps_that_have_them(client):
    lic = _issue(client, ["email2ticket", "cameras"], max_concurrent_users=5, max_version="2.x")
    assert lic["modules_by_app"] == {"helpdesk": ["email2ticket"], "videosorveglianza": ["cameras"]}
    assert lic["entitlements"]["modules"] == ["email2ticket", "cameras"]  # la scelta resta visibile

    signed = _signed(client, lic["license_id"])
    per_app = signed["apps_entitlements"]
    assert set(per_app) == {"helpdesk", "videosorveglianza"}
    assert per_app["helpdesk"]["modules"] == ["email2ticket"]
    assert per_app["videosorveglianza"]["modules"] == ["cameras"]
    # i limiti si ripetono in ogni app: il Portal non li riprende tutti dal blocco piatto
    for ent in per_app.values():
        assert ent["enabled"] is True
        assert (ent["max_users"], ent["max_instances"], ent["max_version"], ent["max_concurrent_users"]) == (10, 2, "2.x", 5)
    # le app non elencate (communicator) ricevono il blocco piatto: niente moduli delle altre
    assert signed["entitlements"]["modules"] == []
    assert signed["entitlements"]["max_users"] == 10


def test_code_present_in_two_apps_goes_to_both(client):
    lic = _issue(client, ["reports"])
    assert lic["modules_by_app"] == {"helpdesk": ["reports"], "videosorveglianza": ["reports"]}


def test_generic_module_named_after_the_app_goes_to_that_app(client):
    lic = _issue(client, ["helpdesk", "chat"])
    assert lic["modules_by_app"] == {"communicator": ["chat"], "helpdesk": ["helpdesk"]}


def test_unknown_module_is_rejected(client):
    r = client.post("/api/licenses/issue-license", json=_payload(["tickets", "inesistente"]))
    assert r.status_code == 400
    assert "inesistente" in r.json()["detail"]


def test_all_modules_stays_flat(client):
    lic = _issue(client, ["*"])
    assert lic["modules_by_app"] is None
    signed = _signed(client, lic["license_id"])
    assert "apps_entitlements" not in signed
    assert signed["entitlements"]["modules"] == ["*"]


def test_validate_checks_the_module_for_the_requested_app(client):
    license_id = _issue(client, ["email2ticket"])["license_id"]

    def valid(**req):
        r = client.post("/api/licenses/validate", json={"license_id": license_id, "fingerprint": "abc", **req})
        assert r.status_code == 200, r.text
        return r.json()["valid"]

    assert valid(module="email2ticket", app_id="helpdesk") is True
    assert valid(module="email2ticket", app_id="videosorveglianza") is False
    assert valid(module="email2ticket") is True  # senza app: basta che la licenza lo abbia
