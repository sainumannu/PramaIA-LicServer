"""Ruolo: gruppo di moduli, di una o più app, da abilitare insieme in una licenza.

Il ruolo è solo un aiuto alla compilazione: alla creazione della licenza viene espanso nei
moduli che contiene, e la licenza firmata riporta i moduli, non il ruolo. Modificare un ruolo
non cambia le licenze già emesse.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, JSON
from backend.db.database import Base


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(100), unique=True, nullable=False, index=True)
    description = Column(String(500), nullable=True)
    # Elenco di {"app_id": "...", "code": "..."}: il modulo resta legato alla sua app,
    # perché app diverse usano gli stessi codici (es. "reports").
    modules = Column(JSON, nullable=False, default=list)

    created_by = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
