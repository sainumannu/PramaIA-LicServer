import os
from fastapi import HTTPException, Security, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from typing import Optional

security = HTTPBearer(auto_error=False)

from backend.auth.portal_token_verifier import PORTAL_ISSUER, PortalTokenError, verify_portal_token  # noqa: F401

def standalone_mode_from_env() -> bool:
    """Modalità standalone: chi chiama senza token è trattato come admin.

    Spenta se STANDALONE_MODE manca: un .env senza la variabile non deve aprire l'API a chiunque
    raggiunga la porta. Va accesa esplicitamente (STANDALONE_MODE=true), e solo per uso locale.
    """
    return (os.getenv("STANDALONE_MODE") or "").strip().lower() in ("true", "1", "yes")


STANDALONE_MODE = standalone_mode_from_env()


class TokenPayload:
    def __init__(self, data: dict):
        self.sub: str = data.get("sub", "")
        self.email: str = data.get("email", "")
        self.display_name: str = data.get("display_name", "")
        self.roles: list[str] = data.get("roles", [])
        self.apps: list[str] = data.get("apps", [])
        self.tenant_id: str = data.get("tenant_id", "default")
        self.tenants: list[str] = data.get("tenants", [])
        self.tenant_role: str = data.get("tenant_role", "member")
        self.app_admin_for: list[str] = data.get("app_admin_for", [])
        self.is_admin: bool = "admin" in self.roles
        self.raw = data


# Utente admin di default per modalità standalone
DEFAULT_ADMIN_USER = TokenPayload({
    "sub": "local-admin",
    "email": "admin@localhost",
    "display_name": "Admin Locale",
    "roles": ["admin"],
    "apps": ["pramaia-licserver"],
    "tenant_id": "default",
    "tenants": ["default"],
    "tenant_role": "global_admin",
    "app_admin_for": ["pramaia-licserver"],
})


def decode_portal_token(token: str) -> TokenPayload:
    """Valida un JWT emesso da PramaIA Portal (HS256 o RS256, vedi portal_token_verifier.py).

    Senza PRAMAIA_JWT_SECRET i token HS256 sono rifiutati: prima si verificavano con un valore
    fisso di ripiego, con cui chiunque poteva firmarne.
    """
    try:
        # "aud" lo controlla questa funzione (sotto): così si accettano i token che il Portal
        # rilascia per LicServer a un'altra app che agisce per l'utente (token exchange del Copilot).
        payload = verify_portal_token(token, verify_aud=False)
    except PortalTokenError as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=e.message)

    audience = payload.get("aud")
    if audience is not None:
        accepted = audience if isinstance(audience, list) else [audience]
        if os.getenv("APP_ID", "pramaia-licserver") not in accepted:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token issued for another app")

    return TokenPayload(payload)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security),
) -> TokenPayload:
    """Dipendenza FastAPI: utente autenticato obbligatorio.
    In modalità standalone, restituisce un utente admin di default.
    """
    if not credentials:
        if STANDALONE_MODE:
            return DEFAULT_ADMIN_USER
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please login via PramaIA Portal.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return decode_portal_token(credentials.credentials)


def require_admin(user: TokenPayload = Security(get_current_user)) -> TokenPayload:
    """Dipendenza FastAPI: richiede ruolo admin."""
    if not user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin role required")
    return user


def optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security),
) -> Optional[TokenPayload]:
    """Dipendenza FastAPI: utente opzionale (endpoint pubblici)."""
    if not credentials:
        return None
    try:
        return decode_portal_token(credentials.credentials)
    except HTTPException:
        return None
