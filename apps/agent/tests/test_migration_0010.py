"""Migracion 0010 (KAN-321): agent.document_chunks sobre BD limpia; sube, baja y vuelve a subir, crea tipos, CHECKs e
indices (btree + HNSW coseno parcial) y agent_rw puede escribir y buscar por similitud (hereda privilegios)."""

import asyncio
import os
import uuid
from datetime import date

import asyncpg
import pytest
from alembic import command
from conftest import ADMIN_BASE, MIGR_DB, alembic_config, recreate_database

REV_0009 = "0009_proposal_apply_result"
REV_0010 = "0010_document_chunks"
COLUMNS = {
    "id", "tenant_id", "document_id", "restaurant_id", "category", "period_from", "period_to", "title",
    "chunk_index", "section_index", "page", "sheet", "text", "token_count", "source_sha256", "embedding",
    "embedding_model", "embedding_dim", "created_at",
}  # fmt: skip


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
        "WHERE table_schema = 'agent' AND table_name = 'document_chunks'"
    )
    return {r["column_name"]: r for r in rows}


async def test_0010_upgrade_downgrade_upgrade(migr):
    cfg, conn = migr
    await asyncio.to_thread(command.upgrade, cfg, REV_0009)
    assert await conn.fetchval("SELECT to_regclass('agent.document_chunks')") is None

    await asyncio.to_thread(command.upgrade, cfg, REV_0010)
    cols = await _columns(conn)
    assert set(cols) == COLUMNS
    assert (cols["embedding"]["udt_schema"], cols["embedding"]["udt_name"]) == ("public", "vector")
    assert cols["tenant_id"]["is_nullable"] == "NO" and cols["restaurant_id"]["is_nullable"] == "YES"
    assert await conn.fetchval(
        "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'agent.document_chunks'::regclass AND attname = 'embedding'"
    ) == 1536
    idx = {
        r["indexname"]: r["indexdef"]
        for r in await conn.fetch("SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'document_chunks'")
    }
    assert "(tenant_id, document_id)" in idx["ix_document_chunks_tenant_document"]
    assert "(tenant_id, category, restaurant_id)" in idx["ix_document_chunks_tenant_filters"]
    hnsw = idx["ix_document_chunks_embedding_hnsw"]
    assert "USING hnsw (embedding vector_cosine_ops)" in hnsw
    assert "embedding_model" in hnsw and "text-embedding-3-small" in hnsw and "embedding_dim = 1536" in hnsw
    assert "uq_document_chunks_document_chunk" in idx
    checks = {
        r["conname"]
        for r in await conn.fetch("SELECT conname FROM pg_constraint WHERE conrelid = 'agent.document_chunks'::regclass")
    }
    assert {
        "pk_document_chunks", "uq_document_chunks_document_chunk", "ck_document_chunks_embedding_dim",
        "ck_document_chunks_chunk_index", "ck_document_chunks_page", "ck_document_chunks_period",
        "ck_document_chunks_text", "ck_document_chunks_category",
    } <= checks  # fmt: skip

    await asyncio.to_thread(command.downgrade, cfg, "-1")
    assert await conn.fetchval("SELECT version_num FROM agent.agent_alembic_version") == REV_0009
    assert await conn.fetchval("SELECT to_regclass('agent.document_chunks')") is None
    assert await conn.fetchval("SELECT count(*) FROM pg_extension WHERE extname = 'vector'") == 1

    await asyncio.to_thread(command.upgrade, cfg, REV_0010)
    assert set(await _columns(conn)) == COLUMNS


async def test_0010_constraints_and_agent_rw_vector_search(migr):
    cfg, conn = migr
    await asyncio.to_thread(command.upgrade, cfg, "head")
    insert = (
        "INSERT INTO agent.document_chunks (id, tenant_id, document_id, category, period_from, period_to, page, "
        "chunk_index, section_index, text, token_count, embedding, embedding_model, embedding_dim) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, 1, $10::text::public.vector, 'm', $11)"
    )
    tenant, doc = uuid.uuid4(), uuid.uuid4()

    async def ins(*, category=None, pf=None, pt=None, page=None, idx=0, text="t", emb=None, dim=1536, d=doc):
        await conn.execute(insert, uuid.uuid4(), tenant, d, category, pf, pt, page, idx, text, emb or vec(1.0), dim)

    await ins(category="payroll", idx=0)  # valido
    with pytest.raises(asyncpg.UniqueViolationError):
        await ins(idx=0)  # (document_id, chunk_index) unico
    with pytest.raises(asyncpg.CheckViolationError):
        await ins(category="inventada", idx=1)
    with pytest.raises(asyncpg.CheckViolationError):
        await ins(idx=2, pf=date(2026, 2, 1), pt=date(2026, 1, 1))
    with pytest.raises(asyncpg.CheckViolationError):
        await ins(idx=3, page=0)
    with pytest.raises(asyncpg.CheckViolationError):
        await ins(idx=-1)
    with pytest.raises(asyncpg.CheckViolationError):
        await ins(idx=4, text="")
    with pytest.raises(asyncpg.CheckViolationError):  # la dimension registrada debe ser la real
        await ins(idx=5, dim=768)
    with pytest.raises(asyncpg.DataError):  # columna vector(1536): otra dimension no entra
        await ins(idx=6, emb=vec(1.0, dim=3), dim=3)

    # agent_rw (search_path = agent) hereda privilegios sobre la tabla nueva y busca con el operador calificado.
    rw = await asyncpg.connect(f"postgresql://agent_rw:agent_rw@localhost:5442/{MIGR_DB}")
    try:
        near, far = uuid.uuid4(), uuid.uuid4()
        await rw.execute(insert, near, tenant, doc, None, None, None, None, 10, "cerca", vec(1.0, 0.1), 1536)
        await rw.execute(insert, far, tenant, doc, None, None, None, None, 11, "lejos", vec(0.0, 1.0), 1536)
        rows = await rw.fetch(
            "SELECT id, 1 - (embedding OPERATOR(public.<=>) $1::text::public.vector) AS score "
            "FROM agent.document_chunks WHERE tenant_id = $2 AND chunk_index >= 10 "
            "ORDER BY embedding OPERATOR(public.<=>) $1::text::public.vector",
            vec(1.0),
            tenant,
        )
        assert [r["id"] for r in rows] == [near, far] and rows[0]["score"] > 0.99
        await rw.execute("DELETE FROM agent.document_chunks WHERE tenant_id = $1", tenant)
    finally:
        await rw.close()
