"""KAN-324 (F7): cuotas diarias por tenant, aplazamiento sin perdida de datos, metricas por etapa y consumo/costo."""

import asyncio
import uuid
from typing import Any

import pytest
from documents_fakes import (
    TENANT,
    FakeDocumentsClient,
    FakeDownloader,
    FakeExtractor,
    FakeIndexer,
    make_doc,
    make_job,
    result,
    scripted,
)
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from agent_core.core.config import get_settings
from agent_core.core.observability import metrics
from agent_core.db.maintenance import delete_tenant_data
from agent_core.documents.usage import QuotaExceeded, capture_llm_usage, estimate_cost_usd, estimate_embedding_tokens
from agent_core.documents.vision import ClaudeVisionOcr, FakeVisionOcr
from agent_core.documents.worker import (
    QUOTA_ERROR_CODE,
    QUOTA_MIN_RETRY_SECONDS,
    WorkerDeps,
    run_documents_worker_once,
    seconds_until_usage_reset,
)
from agent_core.repositories.document_usage import DbUsageStore, MemoryUsageStore, utc_today


def make_deps(client, **kw) -> WorkerDeps:
    return WorkerDeps(
        client=client,
        llm=kw.pop("llm", None) or scripted(result()),
        extractor=kw.pop("extractor", None) or FakeExtractor(),
        indexer=kw.pop("indexer", None) or FakeIndexer(),
        downloader=FakeDownloader(),
        concurrency=1,
        **kw,
    )


def setup(n: int = 1, job_type: str = "classify", **kw):
    jobs = [make_job(job_type, **kw) for _ in range(n)]
    client = FakeDocumentsClient(jobs)
    for j in jobs:
        client.add_download(j)
    return jobs, client


@pytest.fixture(autouse=True)
def _reset_metrics():
    metrics.reset()


# --- Cuota de documentos --------------------------------------------------------------------------------------------


async def test_documents_quota_reached_defers_before_downloading_anything():
    (job,), client = setup()
    store = MemoryUsageStore(documents=2)
    extractor, indexer = FakeExtractor(), FakeIndexer()
    deps = make_deps(client, extractor=extractor, indexer=indexer, usage=store, max_documents_per_day=2)
    await run_documents_worker_once(deps)

    (doc_id, upd), = client.classification_updates
    assert doc_id == job.document_id
    # Aplazado, no perdido: fallo reintentable (la API lo deja `pending` con backoff), con mensaje legible.
    assert (upd.classification_status, upd.error_code, upd.retryable) == ("failed", QUOTA_ERROR_CODE, True)
    assert "limite diario de documentos" in (upd.error_detail or "")
    # No consume intento: la API aplaza a una fecha fija (hasta el reinicio de contadores), sin backoff exponencial.
    assert upd.retry_after_seconds is not None and QUOTA_MIN_RETRY_SECONDS <= upd.retry_after_seconds <= 86400
    assert upd.to_payload()["retry_after_seconds"] == upd.retry_after_seconds
    assert not extractor.calls and not indexer.indexed and not client.index_updates
    assert metrics.get("documents_quota_deferred_total", kind="documents") == 1
    assert metrics.get("documents_job_total", type="classify", outcome="deferred_quota") == 1
    assert (await store.get(job.tenant_id)).documents == 2  # no consumio nada


async def test_each_classified_document_consumes_one_and_the_next_is_deferred():
    jobs, client = setup(2)
    store = MemoryUsageStore()
    deps = make_deps(client, llm=scripted(result(), result()), usage=store, max_documents_per_day=1)
    await run_documents_worker_once(deps)

    statuses = [(d, u.classification_status, u.error_code) for d, u in client.classification_updates]
    assert statuses == [(jobs[0].document_id, "classified", None), (jobs[1].document_id, "failed", QUOTA_ERROR_CODE)]
    assert (await store.get(TENANT)).documents == 1
    assert len(client.index_updates) == 1  # solo el primero se indexa


async def test_quota_is_per_tenant():
    other = uuid.uuid4()
    (job,), client = setup(tenant_id=other)
    store = MemoryUsageStore(documents=5)
    store.counters[(other, "documents")] = 0
    deps = make_deps(client, usage=store, max_documents_per_day=5)
    await run_documents_worker_once(deps)
    assert client.classification_updates[0][1].classification_status == "classified"
    assert job.tenant_id == other


async def test_zero_limit_means_unlimited():
    _jobs, client = setup()
    deps = make_deps(client, usage=MemoryUsageStore(documents=10_000), max_documents_per_day=0)
    await run_documents_worker_once(deps)
    assert client.classification_updates[0][1].classification_status == "classified"


async def test_reindex_only_jobs_are_not_subject_to_the_documents_quota():
    # Ya clasificado (reintento de indexado, enmienda 2): no llama al LLM y no cuenta como documento nuevo.
    _jobs, client = setup(classification_status="classified", category="supplier_invoice")
    store = MemoryUsageStore(documents=99)
    deps = make_deps(client, usage=store, max_documents_per_day=1)
    await run_documents_worker_once(deps)
    (_, idx), = client.index_updates
    assert idx.index_status == "indexed" and not client.classification_updates


# --- Cuota de paginas de vision -------------------------------------------------------------------------------------


class OcrExtractor:
    """Extractor que transcribe `pages` paginas con la vision que recibe (como el de PDFs escaneados)."""

    def __init__(self, pages: int) -> None:
        self.pages = pages

    async def __call__(self, data: bytes, *, mime: str, filename: str | None, vision: Any):
        for _ in range(self.pages):
            await vision.transcribe(b"img", "image/png")
        return make_doc()


async def test_vision_pages_quota_defers_the_job_without_losing_it():
    (job,), client = setup()
    store = MemoryUsageStore(vision_pages=0)
    deps = make_deps(
        client, extractor=OcrExtractor(3), vision=FakeVisionOcr(), usage=store, max_vision_pages_per_day=2
    )
    await run_documents_worker_once(deps)

    (doc_id, upd), = client.classification_updates
    assert doc_id == job.document_id
    assert (upd.error_code, upd.retryable) == (QUOTA_ERROR_CODE, True)
    assert "paginas escaneadas" in (upd.error_detail or "")
    assert (await store.get(job.tenant_id)).vision_pages == 2  # las dos primeras se consumieron, la 3a se nego
    assert metrics.get("documents_quota_deferred_total", kind="vision_pages") == 1
    assert metrics.get("documents_vision_pages_total", tenant_id=str(job.tenant_id)) == 2


async def test_vision_within_quota_counts_pages_and_classifies():
    (job,), client = setup()
    store = MemoryUsageStore()
    deps = make_deps(client, extractor=OcrExtractor(2), vision=FakeVisionOcr(), usage=store, max_vision_pages_per_day=5)
    await run_documents_worker_once(deps)
    assert client.classification_updates[0][1].classification_status == "classified"
    assert (await store.get(job.tenant_id)).vision_pages == 2


async def test_vision_quota_on_reindex_uses_the_index_failure_path():
    (_job,), client = setup(classification_status="classified", category="supplier_invoice")
    deps = make_deps(
        client, extractor=OcrExtractor(1), vision=FakeVisionOcr(), usage=MemoryUsageStore(vision_pages=3),
        max_vision_pages_per_day=3,
    )  # fmt: skip
    await run_documents_worker_once(deps)
    (_, idx), = client.index_updates
    assert (idx.index_status, idx.error_code, idx.retryable) == ("failed", QUOTA_ERROR_CODE, True)
    assert idx.retry_after_seconds is not None and idx.retry_after_seconds >= QUOTA_MIN_RETRY_SECONDS
    assert "paginas escaneadas" in (idx.error_detail or "")
    assert not client.classification_updates


async def test_quota_vision_raises_quota_exceeded_directly():
    store = MemoryUsageStore(vision_pages=1)
    from agent_core.documents.usage import QuotaVision

    guard = QuotaVision(FakeVisionOcr(), store, TENANT, limit=1)
    with pytest.raises(QuotaExceeded) as exc:
        await guard.transcribe(b"x", "image/png")
    assert exc.value.kind == "vision_pages" and guard.pages == 0


# --- Metricas por etapa, resultados y reintentos ---------------------------------------------------------------------


async def test_stage_durations_sizes_and_results_are_recorded():
    (job,), client = setup(attempt=2)
    deps = make_deps(client)
    await run_documents_worker_once(deps)

    for stage in ("download", "extract", "classify", "index"):
        assert metrics.get("documents_stage_seconds_count", stage=stage, outcome="ok") == 1, stage
        assert metrics.get("documents_stage_seconds_sum", stage=stage, outcome="ok") >= 0
    assert metrics.get("documents_processed_bytes_total", mime="text/plain") == len(b"contenido")
    assert metrics.get("documents_processed_sections_total", mime="text/plain") == 1
    assert metrics.get("documents_classified_total", category="supplier_invoice", status="classified") == 1
    assert metrics.get("documents_job_retried_total", type="classify") == 1  # attempt > 1
    assert metrics.get("documents_job_seconds_count", type="classify") == 1
    assert job.attempt == 2


async def test_needs_review_rate_and_retry_counters():
    jobs, client = setup(2)
    deps = make_deps(
        client, llm=scripted(result(confidence=0.4), result(confidence=0.95)), extractor=FakeExtractor()
    )
    await run_documents_worker_once(deps)
    assert metrics.get("documents_classified_total", category="supplier_invoice", status="needs_review") == 1
    assert metrics.get("documents_classified_total", category="supplier_invoice", status="classified") == 1

    _jobs, client2 = setup()
    await run_documents_worker_once(make_deps(client2, extractor=FakeExtractor(error=RuntimeError("boom"))))
    assert metrics.get("documents_retry_total", code="extraction_failed") == 1
    assert len(jobs) == 2


async def test_failed_stage_is_recorded_with_error_outcome():
    _jobs, client = setup()
    await run_documents_worker_once(make_deps(client, extractor=FakeExtractor(error=RuntimeError("boom"))))
    assert metrics.get("documents_stage_seconds_count", stage="extract", outcome="error") == 1


# --- Tokens y costo ----------------------------------------------------------------------------------------------------


class UsageLLM(BaseChatModel):
    """Chat model que reporta `usage_metadata` como los reales (para verificar la captura de tokens)."""

    @property
    def _llm_type(self) -> str:
        return "usage-fake"

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        msg = AIMessage(
            content="texto",
            usage_metadata={"input_tokens": 1000, "output_tokens": 200, "total_tokens": 1200},
            response_metadata={"model_name": "usage-fake"},  # los modelos reales lo informan; el handler agrupa por el
        )
        return ChatResult(generations=[ChatGeneration(message=msg)])


async def test_capture_llm_usage_sums_tokens_of_the_block():
    llm = UsageLLM()
    with capture_llm_usage() as usage:
        await llm.ainvoke("a")
        await llm.ainvoke("b")
    assert (usage.input_tokens, usage.output_tokens) == (2000, 400)


def test_cost_estimate_uses_configurable_prices():
    s = get_settings()
    cost = estimate_cost_usd(s, llm_input=1_000_000, llm_output=1_000_000, embedding=1_000_000)
    assert cost == {
        "llm_input": s.documents_cost_usd_per_mtok_input,
        "llm_output": s.documents_cost_usd_per_mtok_output,
        "embedding": s.documents_cost_usd_per_mtok_embedding,
    }
    assert estimate_embedding_tokens(0) == 0 and estimate_embedding_tokens(9) == 3


async def test_vision_tokens_and_embeddings_are_accounted_per_tenant():
    (job,), client = setup()
    store = MemoryUsageStore()
    doc = make_doc("x" * 400)
    ocr = ClaudeVisionOcr(UsageLLM())

    class VisionExtractor:
        async def __call__(self, data, *, mime, filename, vision):
            await vision.transcribe(b"img", "image/png")
            return doc

    deps = make_deps(client, extractor=VisionExtractor(), vision=ocr, usage=store, max_vision_pages_per_day=10)
    await run_documents_worker_once(deps)
    tenant = str(job.tenant_id)
    assert metrics.get("documents_llm_tokens_total", tenant_id=tenant, direction="input") == 1000
    assert metrics.get("documents_llm_tokens_total", tenant_id=tenant, direction="output") == 200
    assert metrics.get("documents_embedding_tokens_total", tenant_id=tenant) == estimate_embedding_tokens(doc.char_count)
    assert metrics.get("documents_cost_usd_total", tenant_id=tenant, component="llm_input") > 0
    usage = await store.get(job.tenant_id)
    assert (usage.llm_input_tokens, usage.llm_output_tokens, usage.vision_pages) == (1000, 200, 1)
    assert usage.embedding_tokens == estimate_embedding_tokens(doc.char_count)


# --- Almacen en BD (agent.document_usage_daily) -----------------------------------------------------------------------


@pytest.fixture
async def usage_db(app, admin):
    await admin.execute("TRUNCATE agent.document_usage_daily")
    yield DbUsageStore(app.state.session_factory)
    await admin.execute("TRUNCATE agent.document_usage_daily")


async def test_db_store_enforces_the_limit_atomically_under_concurrency(usage_db):
    tenant = uuid.uuid4()
    results = await asyncio.gather(*(usage_db.try_consume(tenant, "documents", 3) for _ in range(10)))
    assert sum(results) == 3
    assert (await usage_db.get(tenant)).documents == 3


async def test_db_store_isolates_tenants_and_zero_is_unlimited(usage_db):
    a, b = uuid.uuid4(), uuid.uuid4()
    assert await usage_db.try_consume(a, "vision_pages", 1)
    assert not await usage_db.try_consume(a, "vision_pages", 1)
    assert await usage_db.try_consume(b, "vision_pages", 1)
    for _ in range(5):
        assert await usage_db.try_consume(a, "documents", 0)
    usage = await usage_db.get(a)
    assert (usage.documents, usage.vision_pages) == (5, 1)


async def test_db_store_accumulates_tokens_and_rejects_unknown_counters(usage_db, admin):
    tenant = uuid.uuid4()
    await usage_db.add_tokens(tenant, llm_input=10, llm_output=5)
    await usage_db.add_tokens(tenant, llm_input=1, embedding=7)
    usage = await usage_db.get(tenant)
    assert (usage.llm_input_tokens, usage.llm_output_tokens, usage.embedding_tokens) == (11, 5, 7)
    assert await admin.fetchval("SELECT day FROM agent.document_usage_daily WHERE tenant_id = $1", tenant) == utc_today()
    with pytest.raises(ValueError):
        await usage_db.try_consume(tenant, "llm_input_tokens", 5)


async def test_deleting_a_tenant_removes_its_usage(usage_db, app, admin):
    tenant, other = uuid.uuid4(), uuid.uuid4()
    await usage_db.try_consume(tenant, "documents", 5)
    await usage_db.try_consume(other, "documents", 5)
    async with app.state.session_factory() as s, s.begin():
        await delete_tenant_data(s, tenant)
    assert await admin.fetchval("SELECT count(*) FROM agent.document_usage_daily WHERE tenant_id = $1", tenant) == 0
    assert await admin.fetchval("SELECT count(*) FROM agent.document_usage_daily WHERE tenant_id = $1", other) == 1


async def test_worker_with_db_store_defers_when_tenant_is_at_limit(usage_db):
    (job,), client = setup()
    for _ in range(2):
        await usage_db.try_consume(job.tenant_id, "documents", 0)
    deps = make_deps(client, usage=usage_db, max_documents_per_day=2)
    await run_documents_worker_once(deps)
    assert client.classification_updates[0][1].error_code == QUOTA_ERROR_CODE


async def test_logs_have_stages_and_usage_but_never_document_content(monkeypatch):
    import structlog
    from structlog.testing import capture_logs

    import agent_core.documents.worker as worker_mod

    # El logger del modulo puede estar cacheado por `configure_logging`: uno nuevo respeta `capture_logs`.
    monkeypatch.setattr(worker_mod, "log", structlog.get_logger())

    secret = "CONTENIDO-SECRETO-DEL-DOCUMENTO"
    (job,), client = setup()
    deps = make_deps(client, extractor=FakeExtractor(doc=make_doc(secret)), usage=MemoryUsageStore())
    with capture_logs() as logs:
        await run_documents_worker_once(deps)
    stages = [e["stage"] for e in logs if e["event"] == "document_stage"]
    assert stages == ["download", "extract", "classify", "index"]
    done = next(e for e in logs if e["event"] == "document_job_done")
    assert done["tenant_id"] == str(job.tenant_id) and done["outcome"] == "classified" and done["duration_ms"] >= 0
    assert secret not in str(logs)


def test_quota_error_code_matches_the_api_enum_and_retry_window_follows_utc_midnight():
    from datetime import UTC, datetime

    assert QUOTA_ERROR_CODE == "quota_exceeded"
    # A las 23:00 UTC faltan 3600 s (+30 de margen); justo antes de medianoche rige el minimo; a medianoche, ~1 dia.
    assert seconds_until_usage_reset(datetime(2026, 12, 6, 23, 0, tzinfo=UTC)) == 3630
    assert seconds_until_usage_reset(datetime(2026, 12, 6, 23, 59, 58, tzinfo=UTC)) == QUOTA_MIN_RETRY_SECONDS
    assert seconds_until_usage_reset(datetime(2026, 12, 6, 0, 0, tzinfo=UTC)) == 86400
