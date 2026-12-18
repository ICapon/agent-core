"""KAN-321: indexado (chunk + embeddings + reemplazo) con proveedor falso, idempotencia y errores del proveedor."""

import uuid

import pytest

from agent_core.documents.indexing import index_document
from agent_core.documents.types import DocumentIndexMeta, ExtractedDocument, ExtractedSection
from agent_core.repositories.document_chunks import DocumentChunkRepository
from agent_core.services.embeddings import EmbeddingError, FakeEmbeddingProvider


@pytest.fixture(autouse=True)
async def _clean_chunks(admin):
    await admin.execute("TRUNCATE agent.document_chunks")
    yield
    await admin.execute("TRUNCATE agent.document_chunks")


class CountingProvider(FakeEmbeddingProvider):
    def __init__(self) -> None:
        super().__init__()
        self.batches: list[int] = []

    async def embed_documents(self, texts):
        self.batches.append(len(texts))
        return await super().embed_documents(texts)


class FailingProvider(FakeEmbeddingProvider):
    async def embed_documents(self, texts):
        raise EmbeddingError()


def make_doc(pages: int = 3, marker: str = "base") -> ExtractedDocument:
    body = "\n\n".join(f"{marker} parrafo {i} " + "texto " * 80 for i in range(8))
    sections = [
        ExtractedSection(index=i, kind="page", label=f"Pagina {i + 1}", page=i + 1, text=f"pagina{i} {body}")
        for i in range(pages)
    ]
    return ExtractedDocument(mime="application/pdf", sections=sections)


def meta(tenant, doc_id, sha="s" * 64) -> DocumentIndexMeta:
    return DocumentIndexMeta(document_id=doc_id, tenant_id=tenant, source_sha256=sha, title="Doc", category="other")


async def test_index_document_stores_chunks_with_pages(app, admin):
    tenant, doc_id = uuid.uuid4(), uuid.uuid4()
    provider = CountingProvider()
    n = await index_document(app.state.session_factory, provider, meta(tenant, doc_id), make_doc(), embed_batch=4)
    assert n > 3
    assert max(provider.batches) <= 4 and sum(provider.batches) == n
    rows = await admin.fetch(
        "SELECT chunk_index, page, embedding_model, embedding_dim, source_sha256, title FROM agent.document_chunks "
        "WHERE document_id = $1 ORDER BY chunk_index",
        doc_id,
    )
    assert [r["chunk_index"] for r in rows] == list(range(n))
    assert {r["page"] for r in rows} == {1, 2, 3}
    assert {(r["embedding_model"], r["embedding_dim"], r["source_sha256"], r["title"]) for r in rows} == {
        ("fake-bow-v1", 1536, "s" * 64, "Doc")
    }


async def test_index_is_idempotent_and_force_reindexes(app):
    tenant, doc_id = uuid.uuid4(), uuid.uuid4()
    provider = CountingProvider()
    sf = app.state.session_factory
    n = await index_document(sf, provider, meta(tenant, doc_id), make_doc())
    calls = len(provider.batches)
    assert await index_document(sf, provider, meta(tenant, doc_id), make_doc()) == n
    assert len(provider.batches) == calls  # sin llamar al proveedor
    await index_document(sf, provider, meta(tenant, doc_id), make_doc(), force=True)
    assert len(provider.batches) > calls
    # otro sha256 (el original cambio) reindexa y reemplaza
    await index_document(sf, provider, meta(tenant, doc_id, sha="z" * 64), make_doc(pages=1, marker="nuevo"))
    async with sf() as s:
        sha, model, count = await DocumentChunkRepository(s, tenant).indexed_state(doc_id)
    assert (sha, model) == ("z" * 64, "fake-bow-v1") and 0 < count < n


async def test_embedding_error_propagates_and_keeps_previous_chunks(app):
    tenant, doc_id = uuid.uuid4(), uuid.uuid4()
    sf = app.state.session_factory
    n = await index_document(sf, FakeEmbeddingProvider(), meta(tenant, doc_id), make_doc())
    with pytest.raises(EmbeddingError):
        await index_document(sf, FailingProvider(), meta(tenant, doc_id), make_doc(), force=True)
    async with sf() as s:
        assert (await DocumentChunkRepository(s, tenant).indexed_state(doc_id))[2] == n  # no se perdio el indice previo


async def test_empty_document_indexes_zero_chunks(app):
    tenant, doc_id = uuid.uuid4(), uuid.uuid4()
    empty = ExtractedDocument(mime="text/plain", sections=[])
    assert await index_document(app.state.session_factory, FakeEmbeddingProvider(), meta(tenant, doc_id), empty) == 0
