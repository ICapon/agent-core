"""Migracion 0006 (KAN-112): exige pgvector >= 0.8.0 (hnsw.iterative_scan) con mensaje claro; no cambia el esquema."""

import asyncio
import importlib.util
import os

import asyncpg
import pytest
from alembic import command
from conftest import ADMIN_BASE, AGENT_DIR, MIGR_DB, alembic_config, recreate_database

REV_0006 = "0006_pgvector_min_version"


def _migration():
    path = AGENT_DIR / "migrations" / "versions" / f"{REV_0006}.py"
    spec = importlib.util.spec_from_file_location("migration_0006", path)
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


async def test_0006_upgrades_on_current_pgvector_and_downgrades():
    await recreate_database(MIGR_DB)
    url = os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"].rsplit("/", 1)[0] + f"/{MIGR_DB}"
    cfg = alembic_config(url)
    await asyncio.to_thread(command.upgrade, cfg, REV_0006)
    conn = await asyncpg.connect(f"{ADMIN_BASE}/{MIGR_DB}")
    try:
        assert await conn.fetchval("SELECT version_num FROM agent.agent_alembic_version") == REV_0006
        await asyncio.to_thread(command.downgrade, cfg, "-1")
        assert await conn.fetchval("SELECT version_num FROM agent.agent_alembic_version") != REV_0006
        assert await conn.fetchval("SELECT to_regclass('agent.memories')") is not None  # 0004 intacta
    finally:
        await conn.close()
