"""Migracion baseline: exige pgvector >= 0.8.0 (hnsw.iterative_scan) con mensaje claro y crea el esquema generico."""

import asyncio
import importlib.util
import os

import asyncpg
import pytest
from alembic import command
from conftest import ADMIN_BASE, AGENT_DIR, MIGR_DB, alembic_config, recreate_database

REV_BASE = "0001_baseline"


def _migration():
    path = AGENT_DIR / "migrations" / "versions" / f"{REV_BASE}.py"
    spec = importlib.util.spec_from_file_location("migration_baseline", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("version", ["0.8.0", "0.8.7", "0.10.1", "1.0.0"])
def test_accepts_pgvector_0_8_or_newer(version):
    _migration().check_pgvector_version(version)  # numerico: 0.10.1 > 0.8.0


@pytest.mark.parametrize("version", ["0.7.4", "0.5.1", None])
def test_rejects_old_or_missing_pgvector_with_clear_message(version):
    with pytest.raises(RuntimeError) as exc:
        _migration().check_pgvector_version(version)
    message = str(exc.value)
    assert "0.8.0" in message and ("ALTER EXTENSION vector UPDATE" in message or "no esta instalado" in message)


async def test_baseline_creates_generic_schema_without_restaurant_columns():
    await recreate_database(MIGR_DB)
    url = os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"].rsplit("/", 1)[0] + f"/{MIGR_DB}"
    cfg = alembic_config(url)
    await asyncio.to_thread(command.upgrade, cfg, "head")
    conn = await asyncpg.connect(f"{ADMIN_BASE}/{MIGR_DB}")
    try:
        assert await conn.fetchval("SELECT version_num FROM agent.agent_alembic_version") == REV_BASE
        tables = {r["tablename"] for r in await conn.fetch("SELECT tablename FROM pg_tables WHERE schemaname='agent'")}
        assert {
            "conversations", "messages", "conversation_locks", "memories", "document_chunks",
            "document_usage_daily", "change_proposals",
        } <= tables
        cols = {
            r["column_name"]
            for r in await conn.fetch(
                "SELECT column_name FROM information_schema.columns WHERE table_schema='agent' AND column_name LIKE '%restaurant%'"
            )
        }
        assert not cols
        await asyncio.to_thread(command.downgrade, cfg, "base")
        assert await conn.fetchval("SELECT to_regclass('agent.memories')") is None
    finally:
        await conn.close()
