"""Sincronizzazione delle app dal Portal: un'app spenta non perde i moduli già in cache."""
import asyncio

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.db.database import Base
from backend.models.cached_app import CachedApp
from backend.services.portal_client import PortalClient


def _sync_twice(second_catalog):
    """Prima sincronizzazione con due moduli, seconda con la risposta indicata.

    Ritorna (moduli restituiti, moduli in cache) dopo la seconda.
    """
    catalog = {"reply": lambda: httpx.Response(200, json={"modules": [{"code": "atti"}, {"code": "albo"}]})}

    def handler(request):
        if request.url.path == "/api/apps/":
            return httpx.Response(200, json=[{"app_id": "intellipa", "name": "IntelliPA", "url": "http://intellipa"}])
        return catalog["reply"]()

    async def run():
        engine = create_async_engine(
            "sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        portal = PortalClient("http://portal")
        portal._client = httpx.AsyncClient(base_url="http://portal", transport=httpx.MockTransport(handler))
        async with sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)() as db:
            first = await portal.get_apps(db)
            assert first[0].modules == ["atti", "albo"]
            catalog["reply"] = second_catalog
            apps = await portal.get_apps(db)
            cached = (await db.execute(select(CachedApp))).scalar_one()
            result = apps[0].modules, cached.modules
        await portal.stop()
        await engine.dispose()
        return result

    return asyncio.run(run())


def _unreachable():
    raise httpx.ConnectError("app spenta")


@pytest.mark.parametrize("reply", [
    _unreachable,
    lambda: httpx.Response(502),
    lambda: httpx.Response(200, text="<html></html>"),
    lambda: httpx.Response(200, json={"detail": "errore"}),
], ids=["spenta", "502", "html", "senza-modules"])
def test_unreadable_catalog_keeps_last_known_modules(reply):
    assert _sync_twice(reply) == (["atti", "albo"], ["atti", "albo"])


def test_readable_catalog_replaces_modules():
    assert _sync_twice(lambda: httpx.Response(200, json={"modules": [{"code": "atti"}]})) == (["atti"], ["atti"])


def test_app_that_declares_no_modules_is_emptied():
    assert _sync_twice(lambda: httpx.Response(200, json={"modules": []})) == ([], [])
