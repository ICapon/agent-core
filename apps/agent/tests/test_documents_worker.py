"""Worker del pipeline de documentos (KAN-320) con fakes de A (cliente), B (extractor) y C (indexador)."""

import uuid

import pytest
from documents_fakes import (
    FakeDocumentsClient,
    FakeDownloader,
    FakeExtractor,
    FakeIndexer,
    make_doc,
    make_job,
    result,
    scripted,
)
from sqlalchemy import text

from agent_core.core.observability import metrics
from agent_core.documents.classifier.fake import KeywordClassifierLLM
from agent_core.documents.types import CorruptFile, NeedsOcr, TooLarge
from agent_core.documents.vision import FakeVisionOcr
from agent_core.documents.worker import (
    DownloadTooLarge,
    WorkerDeps,
    documents_worker_loop,
    process_job,
    run_documents_worker_once,
    start_documents_worker,
)
from agent_core.services.documents_client import DocumentConflict
from agent_core.services.embeddings import EmbeddingError, EmbeddingUnavailableError


def make_deps(client, *, llm=None, extractor=None, indexer=None, downloader=None, **kw) -> WorkerDeps:
    return WorkerDeps(
        client=client,
        llm=llm or scripted(result()),
        extractor=extractor or FakeExtractor(),
        indexer=indexer or FakeIndexer(),
        downloader=downloader or FakeDownloader(),
        **kw,
    )


def setup(job_type="classify", **kw):
    job = make_job(job_type, **kw)
    client = FakeDocumentsClient([job])
    client.add_download(job)
    return job, client


async def test_classify_happy_path_downloads_extracts_classifies_indexes_and_acks():
    job, client = setup(category=None)
    vision, indexer, extractor = FakeVisionOcr(), FakeIndexer(chunks=4), FakeExtractor()
    deps = make_deps(client, indexer=indexer, extractor=extractor, vision=vision)
    assert await run_documents_worker_once(deps) == 1

    assert client.claim_calls == [{"limit": 3, "job_types": None, "worker_id": deps.worker_id}]
    assert extractor.calls[0]["mime"] == "text/plain" and extractor.calls[0]["vision"] is vision
    (doc_id, upd), = client.classification_updates
    assert doc_id == job.document_id and upd.classification_status == "classified" and upd.category == "supplier_invoice"
    meta, _ = indexer.indexed[0]
    assert meta.category == "supplier_invoice" and meta.tenant_id == job.tenant_id and meta.document_id == job.document_id
    (_, idx), = client.index_updates
    assert idx.index_status == "indexed" and idx.chunk_count == 4 and idx.claim_id == job.claim_id


async def test_low_confidence_is_needs_review_but_still_indexed():
    _job, client = setup()
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, llm=scripted(result(confidence=0.5)), indexer=indexer))
    assert client.classification_updates[0][1].classification_status == "needs_review"
    assert len(indexer.indexed) == 1


async def test_empty_queue_returns_zero():
    assert await run_documents_worker_once(make_deps(FakeDocumentsClient())) == 0


@pytest.mark.parametrize(
    "error,code",
    [(CorruptFile("x"), "corrupt_file"), (TooLarge("x"), "too_large"), (NeedsOcr("x"), "needs_ocr")],
)
async def test_extraction_errors_fail_without_retry(error, code):
    _job, client = setup()
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, extractor=FakeExtractor(error=error), indexer=indexer))
    (_, upd), = client.classification_updates
    assert (upd.classification_status, upd.error_code, upd.retryable) == ("failed", code, False)
    assert upd.error_detail and "secret" not in upd.error_detail
    assert not indexer.indexed and not client.index_updates


async def test_unexpected_extractor_crash_is_retryable():
    _job, client = setup()
    await run_documents_worker_once(make_deps(client, extractor=FakeExtractor(error=RuntimeError("boom"))))
    upd = client.classification_updates[0][1]
    assert (upd.error_code, upd.retryable) == ("extraction_failed", True)


async def test_download_errors():
    _job, client = setup()
    await run_documents_worker_once(make_deps(client, downloader=FakeDownloader(error=OSError("net"))))
    assert client.classification_updates[0][1].retryable is True

    _job, client = setup()
    await run_documents_worker_once(make_deps(client, downloader=FakeDownloader(error=DownloadTooLarge())))
    upd = client.classification_updates[0][1]
    assert (upd.error_code, upd.retryable) == ("too_large", False)


async def test_classification_failure_is_retryable_with_code():
    _job, client = setup()
    await run_documents_worker_once(make_deps(client, llm=scripted(ValueError("a"), ValueError("b"))))
    upd = client.classification_updates[0][1]
    assert (upd.error_code, upd.retryable) == ("classification_failed", True)

    _job, client = setup()
    await run_documents_worker_once(make_deps(client, llm=scripted(ConnectionError("down"))))
    assert client.classification_updates[0][1].error_code == "llm_unavailable"


@pytest.mark.parametrize(
    "error,code", [(EmbeddingError(), "indexing_failed"), (EmbeddingUnavailableError(), "llm_unavailable"), (RuntimeError("x"), "indexing_failed")]
)
async def test_indexing_errors_report_retryable_index_failure(error, code):
    _job, client = setup()
    indexer = FakeIndexer()
    indexer.raise_on_index = error
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    # La clasificacion se guarda y NO se pisa: el fallo de indexado va por `PATCH index failed` (enmienda 2).
    assert [u.classification_status for _, u in client.classification_updates] == ["classified"]
    (_, idx), = client.index_updates
    assert (idx.index_status, idx.error_code, idx.retryable) == ("failed", code, True)
    assert idx.chunk_count is None and idx.error_detail and "FACTURA" not in idx.error_detail


@pytest.mark.parametrize("code", ["claim_mismatch", "document_deleted"])
async def test_conflict_on_patch_abandons_without_indexing(code):
    _job, client = setup()
    client.raise_on_classification = DocumentConflict(code)
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    assert not indexer.indexed and not client.index_updates


async def test_download_conflict_or_missing_skips():
    job = make_job()
    client = FakeDocumentsClient([job])  # sin descarga registrada -> DocumentNotFound
    deps = make_deps(client)
    await run_documents_worker_once(deps)
    assert not client.classification_updates


async def test_sync_metadata_job():
    _job, client = setup("sync_metadata", category="payroll", title="Nomina", classification_status="classified")
    indexer = FakeIndexer(chunks=7)
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    meta, = indexer.metadata_updates
    assert meta.category == "payroll" and meta.title == "Nomina"
    (_, idx), = client.index_updates
    assert idx.index_status == "indexed" and idx.chunk_count == 7 and not client.classification_updates


async def test_delete_index_job():
    job, client = setup("delete_index")
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    assert indexer.deleted == [(job.tenant_id, job.document_id)]
    (_, idx), = client.index_updates
    assert idx.index_status == "purged" and idx.chunk_count is None


async def test_a_crashing_job_does_not_break_the_batch():
    bad, good = make_job(), make_job()
    client = FakeDocumentsClient([bad, good])
    client.add_download(bad)
    client.add_download(good)

    class Flaky(FakeIndexer):
        async def index(self, meta, doc):
            if meta.document_id == bad.document_id:
                raise RuntimeError("fallo")
            return await super().index(meta, doc)

    indexer = Flaky()
    deps = make_deps(client, llm=KeywordClassifierLLM(), indexer=indexer, concurrency=1)
    assert await run_documents_worker_once(deps) == 2
    ok = [(d, u.index_status) for d, u in client.index_updates]
    assert ok == [(bad.document_id, "failed"), (good.document_id, "indexed")]


async def test_metrics_are_counted():
    metrics.reset()
    _job, client = setup()
    await run_documents_worker_once(make_deps(client))
    assert metrics.get("documents_job_total", type="classify", outcome="classified") == 1


async def test_process_job_never_raises():
    job = make_job()

    class Broken(FakeDocumentsClient):
        async def get_download(self, *a):
            raise RuntimeError("x")

    assert await process_job(make_deps(Broken()), job) == "error"


async def test_loop_runs_and_can_be_cancelled():
    import asyncio

    _job, client = setup()
    task = asyncio.create_task(documents_worker_loop(None, 3600, make_deps(client)))
    for _ in range(50):
        if client.index_updates:
            break
        await asyncio.sleep(0.02)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert client.index_updates


async def test_loop_survives_claim_errors():
    import asyncio

    class FailingClaim(FakeDocumentsClient):
        n = 0

        async def claim_jobs(self, **kw):
            FailingClaim.n += 1
            raise RuntimeError("api caida")

    task = asyncio.create_task(documents_worker_loop(None, 0, make_deps(FailingClaim())))
    await asyncio.sleep(0.05)
    assert not task.done() and FailingClaim.n >= 1
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


def test_worker_disabled_when_interval_is_zero(app, settings):
    assert settings.documents_worker_interval_seconds == 0
    assert start_documents_worker(app, settings, None) is None


def test_worker_disabled_without_adapters(app, settings):
    """Con el intervalo activo pero sin adaptadores de B/C (o sin token) no arranca ni rompe el lifespan."""
    s = settings.model_copy(update={"documents_worker_interval_seconds": 5})
    original = app.state.business_client
    app.state.business_client = None
    try:
        assert start_documents_worker(app, s, None) is None
    finally:
        app.state.business_client = original


async def test_worker_really_starts_with_real_adapters(app, settings):
    """F3b: con token de servicio el worker arranca con el extractor y el indexador reales (ya no devuelve None)."""
    import asyncio

    from agent_core.documents.integration import ChunkIndexer, build_worker_deps
    from agent_core.services.documents_client import HttpDocumentsClient

    s = settings.model_copy(update={"documents_worker_interval_seconds": 3600})
    deps = build_worker_deps(app, s, None)
    assert deps is not None
    assert isinstance(deps.client, HttpDocumentsClient) and isinstance(deps.indexer, ChunkIndexer)
    assert deps.extractor.__name__ == "_extract" and deps.batch == s.documents_worker_batch
    task = start_documents_worker(app, s, None)
    assert isinstance(task, asyncio.Task)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


async def test_chunk_indexer_indexes_updates_and_deletes_in_real_transactions(app):
    """El indexador real (C) sobre pgvector: index -> update_metadata -> delete, cada operacion en su `session.begin()`."""
    from agent_core.documents.integration import ChunkIndexer
    from agent_core.documents.types import DocumentIndexMeta
    from agent_core.services.embeddings import FakeEmbeddingProvider

    tenant, doc_id = uuid.uuid4(), uuid.uuid4()
    idx = ChunkIndexer(app.state.session_factory, FakeEmbeddingProvider())
    meta = DocumentIndexMeta(document_id=doc_id, tenant_id=tenant, category=None, title="Factura", source_sha256="abc")
    n = await idx.index(meta, make_doc())
    assert n >= 1
    assert await idx.index(meta, make_doc()) == n  # idempotente por sha256 + modelo
    assert await idx.update_metadata(meta.model_copy(update={"category": "supplier_invoice", "title": "Nueva"})) == n
    async with app.state.session_factory() as session:
        rows = (await session.execute(
            text("SELECT DISTINCT category, title FROM agent.document_chunks WHERE document_id = :d"), {"d": doc_id}
        )).all()
    assert [tuple(r) for r in rows] == [("supplier_invoice", "Nueva")]
    assert await idx.delete(tenant, doc_id) == n
    assert await idx.delete(tenant, doc_id) == 0  # idempotente


def test_ids_are_uuid_typed():
    job = make_job()
    assert isinstance(job.document_id, uuid.UUID)
    assert make_doc().sections[0].label


# --- Enmiendas 2, 3 y 4 del contrato (seccion 11) ---------------------------------------------------------------------


async def test_reindex_retry_skips_the_llm_and_uses_job_metadata():
    """Enmienda 2: job `classify` con estado != pending -> solo reindexa, sin LLM ni PATCH de clasificacion."""
    llm = scripted()  # un solo uso del LLM haria fallar el test (script vacio)
    job, client = setup(classification_status="classified", category="payroll", title="Nomina", period_from="2026-12-01")
    indexer = FakeIndexer(chunks=5)
    deps = make_deps(client, llm=llm, indexer=indexer)
    await run_documents_worker_once(deps)
    assert not llm.calls and not client.classification_updates
    (meta, _), = indexer.indexed
    assert meta.category == "payroll" and meta.title == "Nomina" and str(meta.period_from) == "2026-12-01"
    (_, idx), = client.index_updates
    assert idx.index_status == "indexed" and idx.chunk_count == 5 and idx.claim_id == job.claim_id


async def test_reindex_retry_failure_reports_index_failed_not_classification():
    _job, client = setup(classification_status="needs_review")
    indexer = FakeIndexer()
    indexer.raise_on_index = EmbeddingError()
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    assert not client.classification_updates
    (_, idx), = client.index_updates
    assert (idx.index_status, idx.error_code, idx.retryable) == ("failed", "indexing_failed", True)


async def test_reindex_extraction_error_is_an_index_failure():
    _job, client = setup(classification_status="classified")
    await run_documents_worker_once(make_deps(client, extractor=FakeExtractor(error=CorruptFile("x"))))
    assert not client.classification_updates
    (_, idx), = client.index_updates
    assert (idx.index_status, idx.error_code, idx.retryable) == ("failed", "corrupt_file", False)


async def test_document_edited_still_indexes_without_category():
    """Enmienda 3: los datos del usuario ganan (no se guarda la IA) pero el documento no queda sin indexar."""
    job, client = setup(title="Mi factura", period_from="2026-11-01")
    client.raise_on_classification = DocumentConflict("document_edited")
    indexer = FakeIndexer(chunks=2)
    outcome = await process_job(make_deps(client, indexer=indexer), job)
    assert outcome == "edited_indexed"
    (meta, _), = indexer.indexed
    assert meta.category is None and meta.title == "Mi factura"
    (_, idx), = client.index_updates  # el ack se intenta; si la API ya libero el claim responde 409 y se ignora
    assert idx.index_status == "indexed" and idx.chunk_count == 2


async def test_document_edited_tolerates_released_claim_and_index_errors():
    job, client = setup()
    client.raise_on_classification = DocumentConflict("document_edited")

    async def released(*_a, **_k):
        raise DocumentConflict("claim_mismatch")

    client.update_index = released
    assert await process_job(make_deps(client), job) == "edited_indexed"
    indexer = FakeIndexer()
    indexer.raise_on_index = RuntimeError("x")
    job2, client2 = setup()
    client2.raise_on_classification = DocumentConflict("document_edited")
    assert await process_job(make_deps(client2, indexer=indexer), job2) == "abandoned"


async def test_needs_review_is_indexed_without_category():
    """Enmienda 4: category=None en el indice mientras no este `classified`/`confirmed`."""
    _job, client = setup()
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, llm=scripted(result(confidence=0.4)), indexer=indexer))
    assert client.classification_updates[0][1].category == "supplier_invoice"  # la API si guarda la sugerida
    assert indexer.indexed[0][0].category is None


async def test_sync_metadata_fills_category_when_confirmed_and_not_before():
    _job, client = setup("sync_metadata", category="payroll", classification_status="confirmed")
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    assert indexer.metadata_updates[0].category == "payroll"
    _job, client = setup("sync_metadata", category="payroll", classification_status="needs_review")
    indexer = FakeIndexer()
    await run_documents_worker_once(make_deps(client, indexer=indexer))
    assert indexer.metadata_updates[0].category is None


async def test_sync_metadata_without_chunks_indexes_from_scratch_without_llm():
    llm = scripted()
    _job, client = setup("sync_metadata", category="other", classification_status="classified")
    indexer = FakeIndexer(chunks=0)
    indexer.metadata_rows = 0
    await run_documents_worker_once(make_deps(client, llm=llm, indexer=indexer))
    assert not llm.calls and len(indexer.indexed) == 1
    assert client.index_updates[0][1].chunk_count == indexer.chunks


async def test_sync_metadata_from_scratch_failure_is_silent_and_retried_by_lease():
    job, client = setup("sync_metadata", classification_status="confirmed", category="payroll")
    indexer = FakeIndexer()
    indexer.metadata_rows = 0
    deps = make_deps(client, indexer=indexer, extractor=FakeExtractor(error=CorruptFile("x")))
    assert await process_job(deps, job) == "failed"
    assert not client.index_updates and not client.classification_updates


async def test_logs_do_not_contain_document_text(capsys):
    secret = "NOMINA-CONFIDENCIAL-12345"
    job, client = setup()
    indexer = FakeIndexer()
    indexer.raise_on_index = RuntimeError(secret)
    await process_job(make_deps(client, extractor=FakeExtractor(make_doc(secret)), indexer=indexer), job)
    assert secret not in capsys.readouterr().out
