"""Team: un utente ha un ruolo per ogni tenant; migrazione della tabella dal vincolo precedente."""
import asyncio

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker

from backend.db import init_db
from backend.services.settings_service import SettingsService

OLD_TABLE = """CREATE TABLE app_team_members (
    id INTEGER NOT NULL, user_id VARCHAR(36) NOT NULL, email VARCHAR(255) NOT NULL,
    display_name VARCHAR(255), app_role VARCHAR(50) NOT NULL, is_active BOOLEAN NOT NULL,
    tenant_id VARCHAR(100), added_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    added_by VARCHAR(255), PRIMARY KEY (id), UNIQUE (user_id))"""
OLD_ROWS = [
    (3, "u1", "u1@example.org", "Uno", "admin", 1, "t1", "2026-03-01 10:00:00", "capo@example.org"),
    (7, "u2", "u2@example.org", None, "user", 0, None, "2026-04-01 10:00:00", None),
]


@pytest.fixture
def engine(tmp_path, monkeypatch):
    """DB su file, come in produzione, usato anche da init_database()."""
    engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'test.db').as_posix()}")
    monkeypatch.setattr(init_db, "engine", engine)
    yield engine
    asyncio.run(engine.dispose())


async def _create_old_table(engine):
    async with engine.begin() as conn:
        await conn.exec_driver_sql(OLD_TABLE)
        for row in OLD_ROWS:
            await conn.exec_driver_sql("INSERT INTO app_team_members VALUES (?,?,?,?,?,?,?,?,?)", row)


async def _rows(engine, table="app_team_members"):
    async with engine.connect() as conn:
        return [tuple(r) for r in await conn.exec_driver_sql(f"SELECT * FROM {table} ORDER BY id")]


async def _tables(engine):
    async with engine.connect() as conn:
        return {r[0] for r in await conn.exec_driver_sql("SELECT name FROM sqlite_master WHERE type='table'")}


async def _add(engine, user_id, role, tenant_id):
    async with sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)() as db:
        member = await SettingsService(db).add_team_member(user_id, f"{user_id}@example.org", role, tenant_id=tenant_id)
        await db.commit()
        return member.id


def test_role_is_per_tenant(engine):
    async def run():
        await init_db.init_database()
        first = await _add(engine, "u1", "admin", "t1")
        second = await _add(engine, "u1", "user", "t2")
        assert first != second
        assert await _add(engine, "u1", "operator", "t2") == second  # stesso tenant: aggiorna il ruolo
        no_tenant = await _add(engine, "u1", "user", None)
        assert await _add(engine, "u1", "user", None) == no_tenant
        return {(r[6], r[4]) for r in await _rows(engine)}

    assert asyncio.run(run()) == {("t1", "admin"), ("t2", "operator"), (None, "user")}


def test_migration_keeps_rows_and_runs_once(engine):
    async def run():
        await _create_old_table(engine)
        await init_db.init_database()
        assert await _rows(engine) == OLD_ROWS
        assert "app_team_members_old" not in await _tables(engine)
        await _add(engine, "u1", "user", "t2")
        await init_db.init_database()  # riavvio: nessuna seconda migrazione
        assert len(await _rows(engine)) == 3

    asyncio.run(run())


def test_failed_migration_leaves_the_old_table(engine, monkeypatch):
    async def run():
        await _create_old_table(engine)
        with monkeypatch.context() as m:
            def fail(*args, **kwargs):
                raise RuntimeError("interrotta")
            m.setattr(init_db.team_member.AppTeamMember.__table__, "create", fail)
            with pytest.raises(RuntimeError):
                await init_db.init_database()
        assert await _rows(engine) == OLD_ROWS
        assert "app_team_members_old" not in await _tables(engine)
        await init_db.init_database()  # al riavvio successivo riesce
        assert await _rows(engine) == OLD_ROWS

    asyncio.run(run())
