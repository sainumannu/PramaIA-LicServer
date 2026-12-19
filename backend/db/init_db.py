import logging

from backend.db.database import engine, Base
# Import all models here to ensure they are registered with SQLAlchemy
from backend.models import example_model  # noqa: F401
from backend.models import team_member  # noqa: F401
from backend.models import license  # noqa: F401
from backend.models import customer  # noqa: F401
from backend.models import cached_app  # noqa: F401
from backend.models import role  # noqa: F401

logger = logging.getLogger("pramaia-licserver.db")

# Colonne aggiunte ad activation_requests dopo la release iniziale. Su un DB nuovo le crea già
# create_all (legge il modello corrente); su un DB esistente (dev o installazione già in uso)
# create_all non altera una tabella che esiste già, quindi vanno aggiunte a mano.
# Non c'è Alembic in questo progetto: ALTER TABLE ADD COLUMN basta, SQLite non supporta altro.
_ACTIVATION_REQUESTS_NEW_COLUMNS = {
    "app_id": "VARCHAR(100)",
    "app_name": "VARCHAR(255)",
    "app_version": "VARCHAR(50)",
    "modules_catalog": "JSON",
    "umbrella_module": "VARCHAR(100)",
    "source": "VARCHAR(20) DEFAULT 'manual'",
    "import_batch_id": "VARCHAR(50)",
}


async def _migrate_activation_requests(conn) -> None:
    result = await conn.exec_driver_sql("PRAGMA table_info(activation_requests)")
    existing_columns = {row[1] for row in result.fetchall()}
    for name, coltype in _ACTIVATION_REQUESTS_NEW_COLUMNS.items():
        if name not in existing_columns:
            logger.info(f"Migrazione DB: aggiungo colonna activation_requests.{name}")
            await conn.exec_driver_sql(f"ALTER TABLE activation_requests ADD COLUMN {name} {coltype}")


# Colonne aggiunte a licenses per "Aggiorna licenza" (stesso discorso di sopra).
_LICENSES_NEW_COLUMNS = {
    "replaces_license_id": "VARCHAR(50)",
    "replaced_by_license_id": "VARCHAR(50)",
    "max_concurrent_users": "INTEGER",
    "modules_by_app": "JSON",
}


async def _migrate_licenses(conn) -> None:
    result = await conn.exec_driver_sql("PRAGMA table_info(licenses)")
    existing_columns = {row[1] for row in result.fetchall()}
    for name, coltype in _LICENSES_NEW_COLUMNS.items():
        if name not in existing_columns:
            logger.info(f"Migrazione DB: aggiungo colonna licenses.{name}")
            await conn.exec_driver_sql(f"ALTER TABLE licenses ADD COLUMN {name} {coltype}")


async def _migrate_cached_apps(conn) -> None:
    result = await conn.exec_driver_sql("PRAGMA table_info(cached_apps)")
    if "modules_known" not in {row[1] for row in result.fetchall()}:
        logger.info("Migrazione DB: aggiungo colonna cached_apps.modules_known")
        await conn.exec_driver_sql("ALTER TABLE cached_apps ADD COLUMN modules_known BOOLEAN DEFAULT 0")


async def _migrate_team_members(conn) -> None:
    """Da un ruolo per utente a un ruolo per utente e tenant.

    Il vecchio vincolo UNIQUE (user_id) è nella definizione della tabella e SQLite non lo sa
    togliere: si ricrea la tabella dal modello e si copiano le righe, in un'unica transazione.
    """
    indexes = (await conn.exec_driver_sql("PRAGMA index_list(app_team_members)")).fetchall()
    for index in indexes:
        info = (await conn.exec_driver_sql(f'PRAGMA index_info("{index[1]}")')).fetchall()
        if index[2] and [row[2] for row in info] == ["user_id"]:
            break
    else:
        return

    logger.info("Migrazione DB: app_team_members passa a un ruolo per utente e tenant")
    table = team_member.AppTeamMember.__table__
    columns = ", ".join(c.name for c in table.columns)
    # Il driver sqlite3 non apre da solo una transazione per CREATE/ALTER/DROP
    await conn.exec_driver_sql("BEGIN IMMEDIATE")
    await conn.exec_driver_sql("ALTER TABLE app_team_members RENAME TO app_team_members_old")
    await conn.run_sync(table.create)
    await conn.exec_driver_sql(
        f"INSERT INTO app_team_members ({columns}) SELECT {columns} FROM app_team_members_old"
    )
    await conn.exec_driver_sql("DROP TABLE app_team_members_old")


async def init_database() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _migrate_activation_requests(conn)
        await _migrate_licenses(conn)
        await _migrate_cached_apps(conn)
    # Connessione a parte: la migrazione apre da sé la propria transazione
    async with engine.begin() as conn:
        await _migrate_team_members(conn)
