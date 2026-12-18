"""Accesso a una singola licenza: gli admin le vedono tutte, gli altri solo quelle del proprio tenant."""
from fastapi import HTTPException, status

from backend.auth.portal_jwt import TokenPayload
from backend.models.license import License


def ensure_license_access(license: License, user: TokenPayload) -> None:
    """403 se l'utente non è admin e la licenza è di un altro tenant."""
    if not user.is_admin and license.tenant_id != user.raw.get("tenant_id"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied to this license"
        )
