"""Migracion 0003 (KAN-96): columnas de contratos en messages/conversations; sube y baja conservando los datos, y
`db/models.py` queda en sincronia con las migraciones."""

import asyncio
import json
import os
import uuid

import asyncpg
import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from conftest import ADMIN_BASE, MIGR_DB, alembic_config, recreate_database
from sqlalchemy import create_engine

from agent_core.db import models, models_memory, models_proposals  # noqa: F401  registran tablas
from agent_core.db.base import AGENT_SCHEMA, Base

REV_0002 = "0002_conversation_restaurant"
REV_0003 = "0003_chat_contracts"

MESSAGE_COLS = {"content_version", "parent_message_id", "model", "input_tokens", "output_tokens", "latency_ms"}
CONVERSATION_COLS = {"title_source", "summary", "summary_upto_seq", "archived_at", "deleted_at"}


def _migration_url() -> str:
    return os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"].rsplit("/", 1)[0] + f"/{MIGR_DB}"


async def _columns(conn, table: str) -> dict[str, asyncpg.Record]:
    rows = await conn.fetch(
        "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns "
        "WHERE table_schema = 'agent' AND table_name = $1",
        table,
    )
    return {r["column_name"]: r for r in rows}


async def _indexdefs(conn) -> set[str]:
    return {r["indexdef"] for r in await conn.fetch("SELECT indexdef FROM pg_indexes WHERE schemaname = 'agent'")}


@pytest.fixture
async def migr():
    await recreate_database(MIGR_DB)
    conn = await asyncpg.connect(f"{ADMIN_BASE}/{MIGR_DB}")
    try:
        yield alembic_config(_migration_url()), conn
    finally:
        await conn.close()


async def test_0003_upgrade_downgrade_keeps_existing_rows(migr):
    cfg, conn = migr
    await asyncio.to_thread(command.upgrade, cfg, REV_0002)
    conv_id, msg_id = uuid.uuid4(), uuid.uuid4()
    await conn.execute(
        "INSERT INTO agent.conversations (id, tenant_id, user_id, title, last_seq) VALUES ($1, $2, $3, 'hola', 1)",
        conv_id,
        uuid.uuid4(),
        uuid.uuid4(),
    )
    await conn.execute(
        "INSERT INTO agent.messages (id, conversation_id, seq, role, content) VALUES ($1, $2, 1, 'user', $3)",
        msg_id,
        conv_id,
        json.dumps([{"type": "text", "text": "hola"}]),
    )

    await asyncio.to_thread(command.upgrade, cfg, REV_0003)
    msg_cols, conv_cols = await _columns(conn, "messages"), await _columns(conn, "conversations")
    assert MESSAGE_COLS <= msg_cols.keys()
    assert CONVERSATION_COLS <= conv_cols.keys()
    assert msg_cols["content_version"]["is_nullable"] == "NO"
    assert conv_cols["title_source"]["is_nullable"] == "NO"
    assert msg_cols["parent_message_id"]["data_type"] == "uuid"
    assert conv_cols["summary"]["data_type"] == "text"
    assert conv_cols["archived_at"]["data_type"] == "timestamp with time zone"
    # Filas existentes: defaults compatibles (partes v1, titulo automatico) y el resto en NULL.
    row = await conn.fetchrow("SELECT content_version, model, parent_message_id FROM agent.messages WHERE id = $1", msg_id)
    assert dict(row) == {"content_version": 1, "model": None, "parent_message_id": None}
    row = await conn.fetchrow("SELECT title_source, summary, archived_at FROM agent.conversations WHERE id = $1", conv_id)
    assert dict(row) == {"title_source": "auto", "summary": None, "archived_at": None}
    idx = await _indexdefs(conn)
    assert any("(tenant_id, user_id, archived_at, updated_at DESC)" in d for d in idx)
    assert any("(parent_message_id)" in d and "WHERE (parent_message_id IS NOT NULL)" in d for d in idx)

    await asyncio.to_thread(command.downgrade, cfg, "-1")
    assert await conn.fetchval("SELECT version_num FROM agent.agent_alembic_version") == REV_0002
    assert not (MESSAGE_COLS & (await _columns(conn, "messages")).keys())
    assert not (CONVERSATION_COLS & (await _columns(conn, "conversations")).keys())
    assert await conn.fetchval("SELECT count(*) FROM agent.messages WHERE id = $1", msg_id) == 1

    await asyncio.to_thread(command.upgrade, cfg, REV_0003)  # reaplica sobre el estado revertido
    assert MESSAGE_COLS <= (await _columns(conn, "messages")).keys()


async def test_0003_constraints(migr):
    cfg, conn = migr
    await asyncio.to_thread(command.upgrade, cfg, REV_0003)
    conv_id = uuid.uuid4()
    await conn.execute(
        "INSERT INTO agent.conversations (id, tenant_id, user_id) VALUES ($1, $2, $3)", conv_id, uuid.uuid4(), uuid.uuid4()
    )
    with pytest.raises(asyncpg.CheckViolationError):
        await conn.execute("UPDATE agent.conversations SET title_source = 'model' WHERE id = $1", conv_id)
    await conn.execute("UPDATE agent.conversations SET title_source = 'user' WHERE id = $1", conv_id)

    # parent_message_id: rama de regeneracion; borrar el original deja la rama huerfana (SET NULL), no la borra.
    first, regen = uuid.uuid4(), uuid.uuid4()
    insert = (
        "INSERT INTO agent.messages (id, conversation_id, seq, role, content, parent_message_id) "
        "VALUES ($1, $2, $3, 'assistant', '[]', $4)"
    )
    await conn.execute(insert, first, conv_id, 1, None)
    await conn.execute(insert, regen, conv_id, 2, first)
    with pytest.raises(asyncpg.ForeignKeyViolationError):
        await conn.execute(insert, uuid.uuid4(), conv_id, 3, uuid.uuid4())
    await conn.execute("DELETE FROM agent.messages WHERE id = $1", first)
    assert await conn.fetchval("SELECT parent_message_id FROM agent.messages WHERE id = $1", regen) is None
    # Borrar la conversacion sigue borrando sus mensajes (cascade).
    await conn.execute("DELETE FROM agent.conversations WHERE id = $1", conv_id)
    assert await conn.fetchval("SELECT count(*) FROM agent.messages") == 0


def _include(obj, name, type_, reflected, compare_to) -> bool:
    """Como `include_object` de migrations/env.py: solo tablas del esquema agent, sin checkpointer ni versiones."""
    if type_ != "table":
        return True
    return getattr(obj, "schema", None) == AGENT_SCHEMA and not (
        name.startswith("checkpoint") or name in ("agent_alembic_version", "conversation_locks")
    )


async def test_models_match_migrations(migr):
    """`db/models.py` (y modulos de modelos) == esquema que dejan las migraciones: sin drift de columnas/indices."""
    cfg, _ = migr
    await asyncio.to_thread(command.upgrade, cfg, "head")

    def diff() -> list:
        engine = create_engine(ADMIN_BASE.replace("postgresql://", "postgresql+psycopg://") + f"/{MIGR_DB}")
        try:
            with engine.connect() as conn:
                ctx = MigrationContext.configure(
                    conn, opts={"include_schemas": True, "include_object": _include, "compare_type": True}
                )
                return compare_metadata(ctx, Base.metadata)
        finally:
            engine.dispose()

    assert await asyncio.to_thread(diff) == []
