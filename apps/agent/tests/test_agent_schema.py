import asyncio
import os

import asyncpg
import pytest
from alembic import command
from conftest import ADMIN_BASE, MIGR_DB, alembic_config, recreate_database

from agent_core.db.checkpointer import open_checkpointer


async def _tables(conn, schema: str) -> set[str]:
    rows = await conn.fetch("SELECT tablename FROM pg_tables WHERE schemaname = $1", schema)
    return {r["tablename"] for r in rows}


async def test_migration_applies_and_reverts_on_clean_db():
    await recreate_database(MIGR_DB)
    url = os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"].rsplit("/", 1)[0] + f"/{MIGR_DB}"
    cfg = alembic_config(url)
    conn = await asyncpg.connect(f"{ADMIN_BASE}/{MIGR_DB}")
    try:
        await asyncio.to_thread(command.upgrade, cfg, "head")
        assert {"conversations", "messages"} <= await _tables(conn, "agent")

        idx = {r["indexdef"] for r in await conn.fetch("SELECT indexdef FROM pg_indexes WHERE schemaname='agent'")}
        assert any("(conversation_id, seq)" in d and "UNIQUE" in d for d in idx)
        assert any("(tenant_id, user_id, updated_at)" in d for d in idx)
        col = await conn.fetchval(
            "SELECT data_type FROM information_schema.columns "
            "WHERE table_schema='agent' AND table_name='messages' AND column_name='content'"
        )
        assert col == "jsonb"

        await asyncio.to_thread(command.downgrade, cfg, "base")
        assert not ({"conversations", "messages"} & await _tables(conn, "agent"))

        await asyncio.to_thread(command.upgrade, cfg, "head")  # reaplica sobre el estado revertido
        assert {"conversations", "messages"} <= await _tables(conn, "agent")
    finally:
        await conn.close()


async def test_agent_rw_cannot_read_public(admin):
    await admin.execute("CREATE TABLE IF NOT EXISTS public.business_secret (id int, v text)")
    await admin.execute("INSERT INTO public.business_secret VALUES (1, 'secret')")
    try:
        from conftest import TEST_DB

        rw = await asyncpg.connect(f"postgresql://agent_rw:agent_rw@localhost:5442/{TEST_DB}")
        try:
            with pytest.raises(asyncpg.InsufficientPrivilegeError):
                await rw.fetch("SELECT * FROM public.business_secret")
            with pytest.raises(asyncpg.InsufficientPrivilegeError):
                await rw.execute("CREATE TABLE public.evil (id int)")
            # En su esquema si puede operar
            assert await rw.fetchval("SELECT count(*) FROM agent.conversations") == 0
            assert await rw.fetchval("SHOW search_path") == "agent"
        finally:
            await rw.close()
    finally:
        await admin.execute("DROP TABLE public.business_secret")


async def test_checkpointer_setup_creates_tables_in_agent_schema(admin, settings):
    async with open_checkpointer(settings.checkpoint_database_url):
        pass
    agent = await _tables(admin, "agent")
    assert {"checkpoints", "checkpoint_blobs", "checkpoint_writes"} <= agent
    assert not any(t.startswith("checkpoint") for t in await _tables(admin, "public"))
