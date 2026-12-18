import asyncio
from logging.config import fileConfig

from sqlalchemy import pool, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context
from agent_core.core.config import get_settings
# Registran tablas en Base.metadata. Registro aditivo: un modulo de modelos por area, una linea cada uno.
from agent_core.db import models  # noqa: F401
from agent_core.db import models_documents  # noqa: F401  KAN-321 (agent.document_chunks)
from agent_core.db import models_memory  # noqa: F401  KAN-105 (agent.memories)
from agent_core.db import models_proposals  # noqa: F401  KAN-107 (agent.change_proposals)
from agent_core.db.base import AGENT_SCHEMA, Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Alembic solo gestiona el esquema `agent` (no hay tablas de negocio en este servicio).
# Corre con un rol dueño (AGENT_CORE_MIGRATION_DATABASE_URL), no con agent_rw.
_settings = get_settings()
config.set_main_option(
    "sqlalchemy.url",
    config.attributes.get("sqlalchemy_url") or _settings.migration_database_url or _settings.database_url,
)
target_metadata = Base.metadata

VERSION_TABLE = "agent_alembic_version"


def include_object(obj, name, type_, reflected, compare_to):
    # Ignora todo lo que no sea del esquema agent (public es de Nest) y las tablas del checkpointer.
    if type_ == "table" and reflected and getattr(obj, "schema", None) != AGENT_SCHEMA:
        return False
    if type_ == "table" and (name.startswith("checkpoint") or name == "conversation_locks"):  # locks: SQL crudo (KAN-110)
        return False
    return True


def _configure(**kw) -> None:
    context.configure(
        target_metadata=target_metadata,
        include_schemas=True,
        include_object=include_object,
        version_table=VERSION_TABLE,
        version_table_schema=AGENT_SCHEMA,
        **kw,
    )


def run_migrations_offline() -> None:
    _configure(url=config.get_main_option("sqlalchemy.url"), literal_binds=True, dialect_opts={"paramstyle": "named"})
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    # La tabla de versiones vive en el esquema agent, que debe existir antes de la primera migracion.
    connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {AGENT_SCHEMA}"))
    connection.commit()
    _configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
