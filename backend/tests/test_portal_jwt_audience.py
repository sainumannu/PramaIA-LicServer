"""Token con "aud" (token exchange del Copilot): LicServer accetta solo quelli emessi per sé."""
import time

import jwt
import pytest
from fastapi import HTTPException

from backend.auth.portal_jwt import decode_portal_token

SECRET = "segreto-di-test-audience"


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("PRAMAIA_JWT_SECRET", SECRET)
    monkeypatch.setenv("APP_ID", "pramaia-licserver")
    monkeypatch.delenv("PRAMAIA_JWT_REQUIRE_RS256", raising=False)


def _token(**extra) -> str:
    now = int(time.time())
    claims = {"sub": "u1", "email": "u1@example.com", "iss": "pramaia-portal", "iat": now, "exp": now + 300, **extra}
    return jwt.encode(claims, SECRET, algorithm="HS256")


def test_token_without_audience_is_accepted():
    assert decode_portal_token(_token()).sub == "u1"


def test_token_for_this_app_is_accepted():
    user = decode_portal_token(_token(aud="pramaia-licserver", act={"sub": "pramaia-copilot"}))
    assert user.raw["act"] == {"sub": "pramaia-copilot"}


@pytest.mark.parametrize("aud", ["pramaia-altra-app", ["pramaia-altra-app", "pramaia-terza-app"]])
def test_token_for_another_app_is_rejected(aud):
    with pytest.raises(HTTPException) as exc:
        decode_portal_token(_token(aud=aud))
    assert exc.value.status_code == 401
