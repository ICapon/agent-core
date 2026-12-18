"""Migracion 0004 (KAN-105): pgvector + agent.memories sobre BD limpia; sube, baja y vuelve a subir conservando los
datos previos, crea los indices (scope y HNSW coseno) y agent_rw puede escribir y buscar por similitud."""

import asyncio
import os
import uuid

import asyncpg
import pytest
from alembic import command
from conftest import ADMIN_BASE, MIGR_DB, alembic_config, recreate_database

REV_0003 = "0003_chat_contracts"
REV_0004 = "0004_memories"
COLUMNS = {
    "id",
    "tenant_id",
    "restaurant_id",
    "kind",
    "content",
    "embedding",
    "embedding_model",
    "embedding_dim",
    "source_message_id",
    "created_by",
    "created_at",
    "updated_at",
    "deleted_at",
}


def vec(*head: float, dim: int = 1536) -> str:
    values = list(head) + [0.0] * (dim - len(head))
    return "[" + ",".join(str(v) for v in values) + "]"


@pytest.fixture
async def migr():
    await recreate_database(MIGR_DB)
    url = os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"].rsplit("/", 1)[0] + f"/{MIGR_DB}"
    conn = await asyncpg.connect(f"{ADMIN_BASE}/{MIGR_DB}")
    try:
        yield alembic_config(url), conn
    finally:
        await conn.close()


async def _columns(conn) -> dict[str, asyncpg.Record]:
    rows = await conn.fetch(
        "SELECT column_name, udt_schema, udt_name, is_nullable FROM information_schema.columns "
        "WHERE table_schema = 'agent' AND table_name = 'memories'"
    )
    return {r["column_name"]: r for r in rows}


async def test_0004_upgrade_downgrade_upgrade(migr):
    cfg, conn = migr
    await asyncio.to_thread(command.upgrade, cfg, REV_0003)
    conv_id = uuid.uuid4()
    await conn.execute(
        "INSERT INTO agent.conversations (id, tenant_id, user_id) VALUES ($1, $2, $3)", conv_id, uuid.uuid4(), uuid.uuid4()
    )

    await asyncio.to_thread(command.upgrade, cfg, REV_0004)
    assert await conn.fetchval(
        "SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector'"
    ) == "public"
    cols = await _columns(conn)
    assert set(cols) == COLUMNS
    assert (cols["embedding"]["udt_schema"], cols["embedding"]["udt_name"]) == ("public", "vector")
    assert cols["restaurant_id"]["is_nullable"] == "YES" and cols["tenant_id"]["is_nullable"] == "NO"
    assert await conn.fetchval(
        "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'agent.memories'::regclass AND attname = 'embedding'"
    ) == 1536
    idx = {r["indexname"]: r["indexdef"] for r in await conn.fetch("SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'memories'")}
    assert "(tenant_id, restaurant_id) WHERE (deleted_at IS NULL)" in idx["ix_memories_tenant_restaurant"]
    hnsw = idx["ix_memories_embedding_hnsw"]
    assert "USING hnsw (embedding vector_cosine_ops)" in hnsw and "WHERE (deleted_at IS NULL)" in hnsw
    assert await conn.fetchval("SELECT count(*) FROM agent.conversations WHERE id = $1", conv_id) == 1

    await asyncio.to_thread(command.downgrade, cfg, "-1")
    assert await conn.fetchval("SELECT version_num FROM agent.agent_alembic_version") == REV_0003
    assert await conn.fetchval("SELECT to_regclass('agent.memories')") is None
    # La extension es de la BD (la App API tambien la usa): se conserva.
    assert await conn.fetchval("SELECT count(*) FROM pg_extension WHERE extname = 'vector'") == 1
    assert await conn.fetchval("SELECT count(*) FROM agent.conversations WHERE id = $1", conv_id) == 1

    await asyncio.to_thread(command.upgrade, cfg, REV_0004)  # reaplica (extension ya existente)
    assert set(await _columns(conn)) == COLUMNS


async def test_0004_constraints_and_agent_rw_vector_search(migr):
    cfg, conn = migr
    await asyncio.to_thread(command.upgrade, cfg, "head")
    insert = (
        "INSERT INTO agent.memories (id, tenant_id, restaurant_id, kind, content, embedding, embedding_model, "
        "embedding_dim, created_by) VALUES ($1, $2, NULL, $3, $4, $5::text::public.vector, 'm', $6, $7)"
    )
    tenant = uuid.uuid4()
    with pytest.raises(asyncpg.CheckViolationError):
        await conn.execute(insert, uuid.uuid4(), tenant, "otro", "x", vec(1.0), 1536, uuid.uuid4())
    with pytest.raises(asyncpg.CheckViolationError):  # la dimension registrada debe ser la real
        await conn.execute(insert, uuid.uuid4(), tenant, "rule", "x", vec(1.0), 768, uuid.uuid4())
    with pytest.raises(asyncpg.DataError):  # columna vector(1536): otra dimension no entra
        await conn.execute(insert, uuid.uuid4(), tenant, "rule", "x", vec(1.0, dim=3), 3, uuid.uuid4())

    # agent_rw (search_path = agent, sin privilegios en tablas de public) escribe y busca con el operador calificado.
    rw = await asyncpg.connect(f"postgresql://agent_rw:agent_rw@localhost:5442/{MIGR_DB}")
    try:
        near, far = uuid.uuid4(), uuid.uuid4()
        await rw.execute(insert, near, tenant, "rule", "cerca", vec(1.0, 0.1), 1536, uuid.uuid4())
        await rw.execute(insert, far, tenant, "rule", "lejos", vec(0.0, 1.0), 1536, uuid.uuid4())
        rows = await rw.fetch(
            "SELECT id, 1 - (embedding OPERATOR(public.<=>) $1::text::public.vector) AS score FROM agent.memories "
            "WHERE tenant_id = $2 AND deleted_at IS NULL ORDER BY embedding OPERATOR(public.<=>) $1::text::public.vector",
            vec(1.0),
            tenant,
        )
        assert [r["id"] for r in rows] == [near, far]
        assert rows[0]["score"] > 0.99
        assert await rw.fetchval("SHOW search_path") == "agent"
    finally:
        await rw.close()
