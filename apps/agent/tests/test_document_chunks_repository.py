"""KAN-321: repositorio de agent.document_chunks como agent_rw (pgvector), aislamiento entre tenants, reemplazo
atomico, filtros de busqueda, metadatos y limpieza por tenant."""

import uuid
from datetime import date

import pytest

from agent_core.db.maintenance import delete_tenant_data
from agent_core.documents.types import Chunk, DocumentIndexMeta
from agent_core.repositories.document_chunks import ChunkToStore, DocumentChunkRepository
from agent_core.services.embeddings import FakeEmbeddingProvider

EMB = FakeEmbeddingProvider()


@pytest.fixture(autouse=True)
async def _clean_chunks(admin):
    await admin.execute("TRUNCATE agent.document_chunks")
    yield
    await admin.execute("TRUNCATE agent.document_chunks")


def meta(tenant, doc=None, **kw) -> DocumentIndexMeta:
    return DocumentIndexMeta(document_id=doc or uuid.uuid4(), tenant_id=tenant, **kw)


async def store_texts(repo, m: DocumentIndexMeta, texts: list[str]) -> int:
    vectors = await EMB.embed_documents(texts)
    items = [
        ChunkToStore(
            chunk=Chunk(chunk_index=i, section_index=i, page=i + 1, text=t, token_count=len(t) // 4 + 1), embedding=v
        )
        for i, (t, v) in enumerate(zip(texts, vectors, strict=True))
    ]
    return await repo.replace_document_chunks(m, items, embedding_model=EMB.model, embedding_dim=EMB.dim)


async def search(repo, query: str, **kw):
    kw.setdefault("min_score", 0.0)
    return await repo.search(query_embedding=await EMB.embed_query(query), model=EMB.model, dim=EMB.dim, **kw)


async def test_replace_search_and_citation_fields(app):
    tenant, doc = uuid.uuid4(), uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        m = meta(tenant, doc, title="Factura Su Karne", category="supplier_invoice", source_sha256="a" * 64)
        assert await store_texts(repo, m, ["carne de res factura proveedor", "bebidas refrescos inventario"]) == 2
        hits = await search(repo, "factura de carne")
        assert hits[0].document_id == doc and hits[0].page == 1 and hits[0].title == "Factura Su Karne"
        assert hits[0].category == "supplier_invoice" and hits[0].score > hits[1].score
        assert await repo.indexed_state(doc) == ("a" * 64, EMB.model, 2)
        # min_score descarta lo poco parecido
        assert [h.page for h in await search(repo, "factura de carne", min_score=0.5)] == [1]


async def test_replace_drops_previous_chunks_atomically(app, admin):
    tenant, doc = uuid.uuid4(), uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        await store_texts(repo, meta(tenant, doc), ["uno", "dos", "tres"])
    async with app.state.session_factory() as s, s.begin():
        await store_texts(DocumentChunkRepository(s, tenant), meta(tenant, doc), ["nuevo"])
    rows = await admin.fetch("SELECT chunk_index, text FROM agent.document_chunks WHERE document_id = $1", doc)
    assert [(r["chunk_index"], r["text"]) for r in rows] == [(0, "nuevo")]
    # error al insertar (dimension mala): rollback completo, quedan los chunks previos
    with pytest.raises(ValueError):
        async with app.state.session_factory() as s, s.begin():
            repo = DocumentChunkRepository(s, tenant)
            bad = ChunkToStore(chunk=Chunk(chunk_index=0, section_index=0, text="x", token_count=1), embedding=[0.1])
            await repo.replace_document_chunks(meta(tenant, doc), [bad], embedding_model="m", embedding_dim=1536)
    assert await admin.fetchval("SELECT text FROM agent.document_chunks WHERE document_id = $1", doc) == "nuevo"


async def test_delete_document_idempotent(app):
    tenant, doc = uuid.uuid4(), uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        await store_texts(repo, meta(tenant, doc), ["a b", "c d"])
        assert await repo.delete_document(doc) == 2
        assert await repo.delete_document(doc) == 0
        assert await repo.indexed_state(doc) == (None, None, 0)


async def test_tenants_are_isolated(app, admin):
    """Dos tenants con documentos casi identicos: ninguna operacion de B ve, borra ni modifica los chunks de A."""
    ta, tb = uuid.uuid4(), uuid.uuid4()
    doc_a, doc_b = uuid.uuid4(), uuid.uuid4()
    text = "factura de carne Su Karne total 1884.00 MXN"
    async with app.state.session_factory() as s, s.begin():
        await store_texts(DocumentChunkRepository(s, ta), meta(ta, doc_a, title="A"), [text])
        await store_texts(DocumentChunkRepository(s, tb), meta(tb, doc_b, title="B"), [text])
    async with app.state.session_factory() as s, s.begin():
        repo_b = DocumentChunkRepository(s, tb)
        hits = await search(repo_b, "factura de carne")
        assert [h.document_id for h in hits] == [doc_b]  # solo lo suyo
        # ni siquiera pidiendo explicitamente el documento ajeno
        assert await search(repo_b, "factura de carne", document_ids=[doc_a]) == []
        assert await repo_b.indexed_state(doc_a) == (None, None, 0)
        assert await repo_b.delete_document(doc_a) == 0
        assert await repo_b.update_document_metadata(meta(tb, doc_a, title="hackeado")) == 0
        # metadatos de otro tenant: rechazados
        with pytest.raises(ValueError):
            await repo_b.replace_document_chunks(meta(ta, doc_a), [], embedding_model="m", embedding_dim=1536)
    rows = await admin.fetch("SELECT tenant_id, title FROM agent.document_chunks WHERE document_id = $1", doc_a)
    assert [(r["tenant_id"], r["title"]) for r in rows] == [(ta, "A")]  # intacto


async def test_search_filters(app):
    tenant, rest1, rest2 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    docs = {k: uuid.uuid4() for k in ("org", "r1", "r2", "payroll", "none", "jan", "mar")}
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        text = ["reporte de ventas mensual"]
        await store_texts(repo, meta(tenant, docs["org"], category="sales_report"), text)
        await store_texts(repo, meta(tenant, docs["r1"], restaurant_id=rest1, category="sales_report"), text)
        await store_texts(repo, meta(tenant, docs["r2"], restaurant_id=rest2, category="sales_report"), text)
        await store_texts(repo, meta(tenant, docs["payroll"], category="payroll"), text)
        await store_texts(repo, meta(tenant, docs["none"]), text)  # sin clasificar
        await store_texts(
            repo, meta(tenant, docs["jan"], period_from=date(2026, 1, 1), period_to=date(2026, 1, 31)), text
        )
        await store_texts(
            repo, meta(tenant, docs["mar"], period_from=date(2026, 3, 1), period_to=date(2026, 3, 31)), text
        )

        def ids(hits):
            return {h.document_id for h in hits}

        allhits = await search(repo, "ventas")
        assert ids(allhits) == set(docs.values())
        assert ids(await search(repo, "ventas", categories=["payroll"])) == {docs["payroll"]}
        assert docs["payroll"] not in ids(await search(repo, "ventas", exclude_categories=["payroll", "bank_statement"]))
        assert docs["none"] in ids(await search(repo, "ventas", exclude_categories=["payroll"]))  # NULL no se excluye
        # restaurante: alcance organizacion (NULL) + ese restaurante, nunca otro
        r1 = ids(await search(repo, "ventas", restaurant_id=rest1))
        assert docs["r1"] in r1 and docs["org"] in r1 and docs["r2"] not in r1
        # periodo: solapamiento; los chunks sin periodo no coinciden
        assert ids(await search(repo, "ventas", period_from=date(2026, 1, 15), period_to=date(2026, 2, 15))) == {docs["jan"]}
        assert ids(await search(repo, "ventas", period_from=date(2026, 3, 31))) == {docs["mar"]}
        assert ids(await search(repo, "ventas", period_to=date(2026, 1, 1))) == {docs["jan"]}
        assert ids(await search(repo, "ventas", document_ids=[docs["mar"]])) == {docs["mar"]}
        # top_k acotado a 1..20
        assert len(await search(repo, "ventas", top_k=2)) == 2
        assert len(await search(repo, "ventas", top_k=500)) <= 20


async def test_search_ignores_other_embedding_models(app):
    tenant, doc = uuid.uuid4(), uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        await store_texts(repo, meta(tenant, doc), ["texto"])
        q = await EMB.embed_query("texto")
        assert await repo.search(query_embedding=q, model="otro-modelo", dim=EMB.dim, min_score=0.0) == []


async def test_update_document_metadata_without_touching_embeddings(app, admin):
    tenant, doc = uuid.uuid4(), uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        await store_texts(repo, meta(tenant, doc), ["uno", "dos"])
    before = await admin.fetchval("SELECT embedding::text FROM agent.document_chunks WHERE chunk_index = 0")
    rest = uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        repo = DocumentChunkRepository(s, tenant)
        n = await repo.update_document_metadata(
            meta(tenant, doc, restaurant_id=rest, category="contract", title="Contrato", period_from=date(2026, 1, 1))
        )
        assert n == 2
    row = await admin.fetchrow("SELECT * FROM agent.document_chunks WHERE chunk_index = 0")
    assert (row["category"], row["title"], row["restaurant_id"], row["period_from"]) == (
        "contract",
        "Contrato",
        rest,
        date(2026, 1, 1),
    )
    assert row["embedding"] == before


async def test_delete_tenant_data_removes_only_that_tenant_chunks(app, admin):
    t1, t2 = uuid.uuid4(), uuid.uuid4()
    async with app.state.session_factory() as s, s.begin():
        await store_texts(DocumentChunkRepository(s, t1), meta(t1), ["a", "b"])
        await store_texts(DocumentChunkRepository(s, t2), meta(t2), ["c"])
    async with app.state.session_factory() as s, s.begin():
        res = await delete_tenant_data(s, t1)
    assert res.document_chunks == 2
    assert await admin.fetchval("SELECT count(*) FROM agent.document_chunks WHERE tenant_id = $1", t1) == 0
    assert await admin.fetchval("SELECT count(*) FROM agent.document_chunks WHERE tenant_id = $1", t2) == 1
    # borrar solo un usuario del tenant no toca los documentos (son del negocio)
    async with app.state.session_factory() as s, s.begin():
        res = await delete_tenant_data(s, t2, uuid.uuid4())
    assert res.document_chunks == 0
    assert await admin.fetchval("SELECT count(*) FROM agent.document_chunks WHERE tenant_id = $1", t2) == 1
