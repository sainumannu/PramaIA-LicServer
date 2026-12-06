"""Schemi dei Ruoli (gruppi di moduli)."""
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator


class RoleModule(BaseModel):
    app_id: str = Field(..., min_length=1, max_length=100)
    code: str = Field(..., min_length=1, max_length=100)


def _dedupe(modules: List[RoleModule]) -> List[RoleModule]:
    seen = set()
    result = []
    for m in modules:
        key = (m.app_id, m.code)
        if key not in seen:
            seen.add(key)
            result.append(m)
    return result


class RoleBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    modules: List[RoleModule] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Il nome del ruolo è obbligatorio")
        return v

    @field_validator("modules")
    @classmethod
    def unique_modules(cls, v: List[RoleModule]) -> List[RoleModule]:
        if not v:
            raise ValueError("Il ruolo deve contenere almeno un modulo")
        return _dedupe(v)


class RoleCreate(RoleBase):
    pass


class RoleUpdate(RoleBase):
    pass


class RoleResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    modules: List[RoleModule]
    created_by: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True
