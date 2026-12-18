"""Fixture comuni: API delle licenze su un DB SQLite in memoria, con un utente admin."""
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
from backend.models.cached_app import CachedApp
from backend.routers import license_router, license_file_router

# Catalogo moduli delle app, come lo copia LicServer dal Portal. "reports" esiste in due app.
APP_CATALOGS = {
    "helpdesk": ["tickets", "reports", "email2ticket"],
    "videosorveglianza": ["cameras", "reports"],
    "communicator": ["chat"],
}


@pytest.fixture
def client():
    engine = create_async_engine(
        "sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    session_factory = sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def setup():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with session_factory() as session:
            session.add_all(
                CachedApp(app_id=app_id, name=app_id.title(), modules=codes)
                for app_id, codes in APP_CATALOGS.items()
            )
            await session.commit()

    asyncio.run(setup())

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
