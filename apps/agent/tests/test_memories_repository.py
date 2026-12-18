"""KAN-105: repositorio de agent.memories como agent_rw (pgvector), aislamiento entre tenants, alcance, cuota,
borrado logico/purga y busqueda vectorial con embeddings falsos."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from agent_core.db.models_memory import EMBEDDING_DIM, Memory
from agent_core.repositories.memories import (
    DuplicateMemoryError,
    MemoryQuotaError,
    MemoryRepository,
    decode_cursor,
    delete_tenant_memories,
    encode_cursor,
    purge_deleted_memories,
)
from agent_core.services.embeddings import FakeEmbeddingProvider, embed_document
from agent_core.services.errors import InvalidCursorError, NotFoundError

EMB = FakeEmbeddingProvider()


@pytest.fixture
async def session(app):
    async with app.state.session_factory() as s, s.begin():
        yield s


async def add(repo: MemoryRepository, content: str, kind="rule", max_per_tenant=50) -> Memory:
    return await repo.create(
        embedding=await embed_document(EMB, content),
        kind=kind,
        created_by=uuid.uuid4(),
        max_per_tenant=max_per_tenant,
    )


async def search(repo, query, top_k=5, min_score=0.0):
    vec = await EMB.embed_query(query)
    return await repo.search(
        vec, model=EMB.model, dim=EMB.dim, top_k=top_k, min_score=min_score
    )


async def test_create_stores_embedding_model_and_dim(session):
    repo = MemoryRepository(session, uuid.uuid4())
    mem = await add(repo, "Responde siempre en tono formal")
    dims = (
        await session.execute(text("SELECT public.vector_dims(embedding) FROM agent.memories WHERE id = :id"), {"id": mem.id})
    ).scalar_one()
    assert dims == EMBEDDING_DIM
    got = await repo.get(mem.id)
    assert (got.embedding_model, got.embedding_dim, got.kind) == ("fake-bow-v1", EMBEDDING_DIM, "rule")
    await session.refresh(got, ["embedding"])  # columna diferida: los listados no la traen
    assert got.embedding == pytest.approx(await EMB.embed_query("Responde siempre en tono formal"))


async def test_search_ranks_by_similarity(session):
    repo = MemoryRepository(session, uuid.uuid4())
    tone = await add(repo, "Responde siempre en tono formal y con vinetas")
    other = await add(repo, "Los resumenes van en tablas")

    hits = await search(repo, "puedo responder en tono formal?")
    assert hits[0][0].id == tone.id
    assert hits[0][1] > hits[-1][1]
    # Umbral: lo poco parecido se descarta.
    assert [m.id for m, _ in await search(repo, "tono formal vinetas", min_score=0.5)] == [tone.id]
    assert other.id in [m.id for m, _ in hits]


async def test_tenant_isolation(session):
    a, b = MemoryRepository(session, uuid.uuid4()), MemoryRepository(session, uuid.uuid4())
    mem_a = await add(a, "Responde siempre en tono formal")
    # Mismo texto en otro tenant: no se ven entre si.
    assert await search(b, "tono formal") == []
    assert await b.list_memories() == []
    with pytest.raises(NotFoundError):
        await b.get(mem_a.id)
    with pytest.raises(NotFoundError):
        await b.update(mem_a.id, kind="fact")
    with pytest.raises(NotFoundError):
        await b.soft_delete(mem_a.id)
    # El duplicado y la cuota son por tenant.
    await add(b, "Responde siempre en tono formal", max_per_tenant=1)
    assert (await a.get(mem_a.id)).deleted_at is None


async def test_search_ignores_other_embedding_models(session):
    repo = MemoryRepository(session, uuid.uuid4())
    await add(repo, "Responde siempre en tono formal")
    vec = await EMB.embed_query("tono formal")
    assert await repo.search(vec, model="text-embedding-3-small", dim=EMB.dim, top_k=5, min_score=0) == []


async def test_duplicates_and_quota(session):
    repo = MemoryRepository(session, uuid.uuid4())
    first = await add(repo, "Responde siempre en tono formal")
    with pytest.raises(DuplicateMemoryError) as exc:
        await add(repo, "responde siempre en TONO formal")
    assert exc.value.existing.id == first.id
    await add(repo, "Segunda regla", max_per_tenant=2)
    with pytest.raises(MemoryQuotaError):
        await add(repo, "Otra regla", max_per_tenant=2)
    await repo.soft_delete(first.id)  # las borradas no cuentan para la cuota
    await add(repo, "Otra regla", max_per_tenant=2)


async def test_update_reembeds_and_soft_delete_hides(session):
    repo = MemoryRepository(session, uuid.uuid4())
    mem = await add(repo, "Responde siempre en tono formal")
    updated = await repo.update(
        mem.id, embedding=await embed_document(EMB, "Resume siempre con vinetas"), kind="fact"
    )
    assert (updated.content, updated.kind) == ("Resume siempre con vinetas", "fact")
    await session.refresh(updated, ["embedding"])
    assert updated.embedding == pytest.approx(await EMB.embed_query("Resume siempre con vinetas"))
    assert [m.id for m, _ in await search(repo, "resume vinetas")] == [mem.id]

    await repo.soft_delete(mem.id)
    assert await repo.list_memories() == []
    assert await search(repo, "resume vinetas") == []
    with pytest.raises(NotFoundError):
        await repo.get(mem.id)


async def test_list_kind_and_keyset(session):
    repo = MemoryRepository(session, uuid.uuid4())
    t1 = await add(repo, "regla uno")
    m1 = await add(repo, "regla dos")
    p1 = await add(repo, "preferencia uno", kind="preference")

    assert {m.id for m in await repo.list_memories()} == {t1.id, m1.id, p1.id}
    assert [m.id for m in await repo.list_memories(kind="preference")] == [p1.id]

    page1 = await repo.list_memories(limit=2)
    assert len(page1) == 3  # limit + 1 para detectar mas paginas
    cursor = decode_cursor(encode_cursor(page1[1].created_at, page1[1].id))
    page2 = await repo.list_memories(limit=2, cursor=cursor)
    assert {m.id for m in page1[:2]} | {m.id for m in page2} == {t1.id, m1.id, p1.id}
    with pytest.raises(InvalidCursorError):
        decode_cursor("no-es-un-cursor")


async def test_purge_and_tenant_deletion(session):
    tenant = uuid.uuid4()
    repo = MemoryRepository(session, tenant)
    old = await add(repo, "regla vieja")
    keep = await add(repo, "regla viva")
    await repo.soft_delete(old.id)
    now = datetime.now(UTC)
    assert await purge_deleted_memories(session, 30, now=now) == 0  # recien borrada: aun no se purga
    assert await purge_deleted_memories(session, 30, now=now + timedelta(days=31)) == 1
    other = MemoryRepository(session, uuid.uuid4())
    await add(other, "regla de otro tenant")
    assert await delete_tenant_memories(session, tenant) == 1
    with pytest.raises(NotFoundError):
        await repo.get(keep.id)
    assert len(await other.list_memories()) == 1
