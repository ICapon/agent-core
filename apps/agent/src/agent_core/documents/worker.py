"""Worker del pipeline de documentos (KAN-320, contrato 3.1 y 5.5): el pegamento entre A, B, C y el clasificador.

    claim -> (classify) download -> extract (B) -> classify (D) -> PATCH classification -> index (C) -> PATCH index
    classify con classification_status != pending (reintento de indexado): download -> extract -> index -> PATCH index,
        SIN llamar al LLM (enmienda 2)
    sync_metadata -> indexer.update_metadata -> PATCH index
    delete_index  -> indexer.delete        -> PATCH index purged

Todo es por Protocolos inyectables (`WorkerDeps`): el cliente de documentos (A), el extractor (B) y el indexador (C)
se conectan en `documents/integration.py`; los tests usan fakes. El worker nunca lanza: un job que falla se reporta a
la API (`failed` reintentable o definitivo) o, si no se puede reportar, expira su lease y se reclama de nuevo.
Los logs no incluyen texto del documento.

KAN-324 (F7): observabilidad y control de costo.
- Duracion por etapa (`documents_stage_seconds_*{stage=download|extract|classify|index}`), bytes y secciones procesadas,
  resultados por categoria/estado (`documents_classified_total`), reintentos (`documents_retry_total`,
  `documents_job_retried_total`) y consumo por tenant (tokens LLM/vision/embeddings, paginas de vision, costo estimado).
- Cuotas diarias por tenant (`AGENT_CORE_DOCUMENTS_DAILY_*`): al agotarse, el job se aplaza como fallo REINTENTABLE (la API
  lo deja `pending` con backoff y un mensaje legible) y no se pierde nada. Ver `documents/usage.py` y
  docs/documents-module.md.
"""

import asyncio
import contextlib
import hashlib
import time
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from datetime import time as time_of_day
from typing import Any, Literal, Protocol

import httpx
import structlog
from fastapi import FastAPI
from langchain_core.language_models import BaseChatModel
from structlog.contextvars import bound_contextvars

from agent_core.core.config import Settings, get_settings
from agent_core.core.observability import metrics
from agent_core.documents.classifier import ClassificationFailed, classify_document
from agent_core.documents.classifier.prompt import ClassificationHints
from agent_core.documents.types import (
    ClassificationOutcome,
    DocumentIndexMeta,
    ExtractedDocument,
    ExtractionError,
    VisionOcr,
)
from agent_core.documents.usage import (
    LlmUsage,
    QuotaExceeded,
    QuotaVision,
    capture_llm_usage,
    estimate_cost_usd,
    estimate_embedding_tokens,
)
from agent_core.repositories.document_usage import UsageStore
from agent_core.services.documents_client import (
    ClassificationUpdate,
    DocumentConflict,
    DocumentDownload,
    DocumentJob,
    DocumentNotFound,
    DocumentsClient,
    DocumentsClientError,
    IndexUpdate,
)
from agent_core.services.embeddings import EmbeddingError, EmbeddingUnavailableError

log = structlog.get_logger()

DOWNLOAD_TIMEOUT_SECONDS = 60.0

# Mensajes cortos y fijos por codigo: nunca contenido del documento (`error_detail` es visible para el usuario).
_ERROR_DETAILS = {
    "unsupported_format": "El formato del archivo no es compatible.",
    "corrupt_file": "No se pudo abrir el archivo (danado, cifrado o con contrasena).",
    "too_large": "El archivo excede el tamano permitido.",
    "needs_ocr": "El documento no tiene texto y no hay OCR disponible.",
    "extraction_failed": "No se pudo extraer el contenido del documento.",
    "classification_failed": "No se pudo clasificar el documento.",
    "llm_unavailable": "El servicio de IA no esta disponible por ahora.",
    "indexing_failed": "No se pudo indexar el documento para busqueda.",
}


# Codigo con el que se aplaza un job por tope diario (`DocumentErrorCode.quota_exceeded`, enmienda al contrato): la
# API lo reprograma a `retry_after_seconds` y NO cuenta intento, asi que un tenant sin cupo no acaba en `max_attempts`.
QUOTA_ERROR_CODE = "quota_exceeded"
QUOTA_MIN_RETRY_SECONDS = 300
_QUOTA_DETAILS = {
    "documents": "Se alcanzo el limite diario de documentos de tu cuenta; se reintentara automaticamente mas tarde.",
    "vision_pages": "Se alcanzo el limite diario de paginas escaneadas (OCR) de tu cuenta; se reintentara mas tarde.",
}


@contextlib.contextmanager
def _stage(name: str) -> Iterator[None]:
    """Mide una etapa del pipeline: `documents_stage_seconds_{sum,count}{stage,outcome}`. Sin contenido."""
    start = time.perf_counter()
    outcome = "ok"
    try:
        yield
    except BaseException:
        outcome = "error"
        raise
    finally:
        elapsed = time.perf_counter() - start
        metrics.observe("documents_stage", elapsed, stage=name, outcome=outcome)
        log.info("document_stage", stage=name, outcome=outcome, duration_ms=round(elapsed * 1000))


def _record_usage(
    deps: "WorkerDeps", tenant_id: uuid.UUID, *, llm: LlmUsage | None = None, vision_pages: int = 0, embedding_tokens: int = 0
) -> None:
    """Metricas y log de consumo por tenant (las cuotas de paginas de vision ya se consumieron en `QuotaVision`).
    La persistencia de tokens es best-effort y se agenda aparte para no bloquear el job: ver `_persist_tokens`."""
    llm = llm or LlmUsage()
    if not (llm.input_tokens or llm.output_tokens or vision_pages or embedding_tokens):
        return
    tenant = str(tenant_id)
    cost = estimate_cost_usd(
        get_settings(), llm_input=llm.input_tokens, llm_output=llm.output_tokens, embedding=embedding_tokens
    )
    metrics.add("documents_llm_tokens_total", llm.input_tokens, tenant_id=tenant, direction="input")
    metrics.add("documents_llm_tokens_total", llm.output_tokens, tenant_id=tenant, direction="output")
    metrics.add("documents_embedding_tokens_total", embedding_tokens, tenant_id=tenant)
    metrics.add("documents_vision_pages_total", vision_pages, tenant_id=tenant)
    for component, usd in cost.items():
        metrics.add("documents_cost_usd_total", usd, tenant_id=tenant, component=component)
    log.info(
        "document_usage",
        tenant_id=tenant,
        llm_input_tokens=llm.input_tokens,
        llm_output_tokens=llm.output_tokens,
        embedding_tokens=embedding_tokens,
        vision_pages=vision_pages,
        est_cost_usd=round(sum(cost.values()), 6),
    )


async def _persist_tokens(deps: "WorkerDeps", tenant_id: uuid.UUID, *, llm: LlmUsage | None = None, embedding: int = 0) -> None:
    """Suma los tokens al consumo diario del tenant (`agent.document_usage_daily`). Nunca rompe el job."""
    if deps.usage is None:
        return
    llm = llm or LlmUsage()
    try:
        await deps.usage.add_tokens(
            tenant_id, llm_input=llm.input_tokens, llm_output=llm.output_tokens, embedding=embedding
        )
    except Exception as exc:  # noqa: BLE001 - el consumo es informativo
        log.warning("document_usage_persist_failed", tenant_id=str(tenant_id), error=type(exc).__name__)


async def _account(
    deps: "WorkerDeps", tenant_id: uuid.UUID, *, llm: LlmUsage | None = None, vision_pages: int = 0, embedding_tokens: int = 0
) -> None:
    _record_usage(deps, tenant_id, llm=llm, vision_pages=vision_pages, embedding_tokens=embedding_tokens)
    await _persist_tokens(deps, tenant_id, llm=llm, embedding=embedding_tokens)


class DownloadTooLarge(Exception):
    """El archivo descargado supera el tamano declarado por la API."""


class Extractor(Protocol):
    """Implementado por B (`agent_core.documents.extractors.extract_document`); ver `integration.py`."""

    async def __call__(
        self, data: bytes, *, mime: str, filename: str | None, vision: VisionOcr | None
    ) -> ExtractedDocument: ...


class DocumentIndexer(Protocol):
    """Implementado sobre C (`index_document` + `DocumentChunkRepository`); ver `integration.py`."""

    async def index(self, meta: DocumentIndexMeta, doc: ExtractedDocument) -> int: ...

    async def update_metadata(self, meta: DocumentIndexMeta) -> int: ...

    async def delete(self, tenant_id: uuid.UUID, document_id: uuid.UUID) -> int: ...


class Downloader(Protocol):
    async def __call__(self, url: str, *, max_bytes: int) -> bytes: ...


async def http_download(url: str, *, max_bytes: int) -> bytes:
    """Descarga la URL presignada con tope de bytes (no confia en Content-Length)."""
    chunks: list[bytes] = []
    total = 0
    async with httpx.AsyncClient(timeout=DOWNLOAD_TIMEOUT_SECONDS) as client, client.stream("GET", url) as resp:
        resp.raise_for_status()
        async for chunk in resp.aiter_bytes():
            total += len(chunk)
            if total > max_bytes:
                raise DownloadTooLarge
            chunks.append(chunk)
    return b"".join(chunks)


@dataclass
class WorkerDeps:
    client: DocumentsClient
    llm: BaseChatModel
    extractor: Extractor
    indexer: DocumentIndexer
    downloader: Downloader = http_download
    vision: VisionOcr | None = None
    min_confidence: float = 0.85
    batch: int = 3
    concurrency: int = 2
    # KAN-324: cuotas diarias por tenant (0 = sin tope). `usage=None` desactiva las cuotas y el registro de consumo.
    usage: UsageStore | None = None
    max_documents_per_day: int = 0
    max_vision_pages_per_day: int = 0
    worker_id: str = field(default_factory=lambda: f"agent-{uuid.uuid4().hex[:8]}")


# --- Mapeo clasificacion -> API (contrato 5.3) ---------------------------------------------------------------------


def build_classification_update(
    job: DocumentJob, outcome: ClassificationOutcome, doc: ExtractedDocument
) -> ClassificationUpdate:
    r = outcome.result
    return ClassificationUpdate(
        claim_id=job.claim_id,
        classification_status=outcome.status,
        category=r.category,
        doc_type=r.doc_type,
        title=r.title,
        period_from=r.period_from,
        period_to=r.period_to,
        vendor=r.vendor,
        amount=f"{r.amount:.2f}" if r.amount is not None else None,
        currency=r.currency,
        classification_confidence=r.confidence,
        extracted_meta={
            "language": r.language,
            "reasons": r.reasons,
            "suggested_action": r.suggested_action,
            "quality_warnings": r.quality_warnings,
            "fields": r.fields,
            "sections": len(doc.sections),
            "truncated": doc.truncated or "truncated" in r.quality_warnings,
            "ocr_used": doc.ocr_used,
            "model": outcome.model,
            "prompt_version": outcome.prompt_version,
        },
    )


def _index_category(status: str, category: str | None) -> str | None:
    """Enmienda 4: solo `classified`/`confirmed` exponen categoria en el indice; `needs_review` (y el resto) va con None
    y `sync_metadata` la rellena al confirmarse. `search_documents` excluye `category IS NULL`."""
    return category if status in ("classified", "confirmed") else None


def _index_meta(job: DocumentJob, update: ClassificationUpdate | None = None) -> DocumentIndexMeta:
    """Metadatos desnormalizados de los chunks: los recien clasificados, o los del job (sync_metadata / reindexado)."""
    if update is not None:
        return DocumentIndexMeta(
            document_id=job.document_id,
            tenant_id=job.tenant_id,
            restaurant_id=job.restaurant_id,
            category=_index_category(update.classification_status, update.category),
            period_from=update.period_from,
            period_to=update.period_to,
            title=update.title or job.title or job.original_filename,
            source_sha256=job.checksum_sha256,
        )
    return DocumentIndexMeta(
        document_id=job.document_id,
        tenant_id=job.tenant_id,
        restaurant_id=job.restaurant_id,
        category=_index_category(job.classification_status, job.category),
        period_from=job.period_from,
        period_to=job.period_to,
        title=job.title or job.original_filename,
        source_sha256=job.checksum_sha256,
    )


# --- Procesamiento de jobs -----------------------------------------------------------------------------------------

FailureMode = Literal["classify", "index", "quiet"]


def seconds_until_usage_reset(now: datetime | None = None) -> int:
    """Segundos hasta el inicio del siguiente dia UTC (los contadores de `document_usage_daily` se reinician ahi),
    con un minimo para no martillar la API y un tope de un dia (limite de la API)."""
    now = now or datetime.now(UTC)
    tomorrow = datetime.combine(now.date() + timedelta(days=1), time_of_day.min, tzinfo=UTC)
    return max(QUOTA_MIN_RETRY_SECONDS, min(86400, int((tomorrow - now).total_seconds()) + 30))


async def _report_failure(
    deps: WorkerDeps,
    job: DocumentJob,
    code: str,
    *,
    retryable: bool,
    detail: str | None = None,
    retry_after_seconds: int | None = None,
) -> str:
    if retryable:
        metrics.inc("documents_retry_total", code=code)
    update = ClassificationUpdate(
        claim_id=job.claim_id,
        classification_status="failed",
        error_code=code,
        error_detail=detail or _ERROR_DETAILS.get(code, "Error al procesar el documento."),
        retryable=retryable,
        retry_after_seconds=retry_after_seconds,
    )
    try:
        await deps.client.update_classification(job.tenant_id, job.document_id, update)
    except (DocumentConflict, DocumentNotFound) as exc:
        log.info("document_job_abandoned", document_id=str(job.document_id), reason=type(exc).__name__)
        return "abandoned"
    return "retry" if retryable else "failed"


async def _report_index_failure(
    deps: WorkerDeps,
    job: DocumentJob,
    code: str,
    *,
    retryable: bool,
    detail: str | None = None,
    retry_after_seconds: int | None = None,
) -> str:
    """Fallo de indexado (enmienda 2): `PATCH index failed`; no toca la clasificacion ya guardada."""
    if retryable:
        metrics.inc("documents_retry_total", code=code)
    update = IndexUpdate(
        claim_id=job.claim_id,
        index_status="failed",
        error_code=code,
        error_detail=detail or _ERROR_DETAILS.get(code, "Error al indexar el documento."),
        retryable=retryable,
        retry_after_seconds=retry_after_seconds,
    )
    try:
        await deps.client.update_index(job.tenant_id, job.document_id, update)
    except (DocumentConflict, DocumentNotFound) as exc:
        log.info("document_job_abandoned", document_id=str(job.document_id), reason=type(exc).__name__)
        return "abandoned"
    return "retry" if retryable else "failed"


async def _fail(
    deps: WorkerDeps,
    job: DocumentJob,
    mode: FailureMode,
    code: str,
    *,
    retryable: bool,
    detail: str | None = None,
    retry_after_seconds: int | None = None,
) -> str:
    """Reporta un fallo segun la etapa: clasificacion (`classify`), indexado de un documento ya clasificado (`index`) o
    nada (`quiet`: jobs que no admiten `failed`; el lease vence y se reintenta)."""
    if mode == "classify":
        return await _report_failure(
            deps, job, code, retryable=retryable, detail=detail, retry_after_seconds=retry_after_seconds
        )
    if mode == "index":
        return await _report_index_failure(
            deps, job, code, retryable=retryable, detail=detail, retry_after_seconds=retry_after_seconds
        )
    return "retry" if retryable else "failed"


async def _defer_quota(deps: WorkerDeps, job: DocumentJob, mode: FailureMode, kind: str) -> str:
    """Tope diario agotado: el job se aplaza (`quota_exceeded` + `retry_after_seconds` hasta el reinicio de los
    contadores; la API lo deja `pending` sin consumir intento y conserva todo). Nunca se descarta ni se marca `failed`."""
    metrics.inc("documents_quota_deferred_total", kind=kind)
    log.warning(
        "document_quota_deferred",
        tenant_id=str(job.tenant_id),
        document_id=str(job.document_id),
        kind=kind,
        attempt=job.attempt,
    )
    await _fail(
        deps,
        job,
        mode,
        QUOTA_ERROR_CODE,
        retryable=True,
        detail=_QUOTA_DETAILS.get(kind),
        retry_after_seconds=seconds_until_usage_reset(),
    )
    return "deferred_quota"


async def _documents_quota_reached(deps: WorkerDeps, job: DocumentJob) -> bool:
    """Lectura barata antes de descargar nada: el tenant ya agoto sus documentos de hoy."""
    if deps.usage is None or deps.max_documents_per_day <= 0:
        return False
    try:
        return (await deps.usage.get(job.tenant_id)).documents >= deps.max_documents_per_day
    except Exception as exc:  # noqa: BLE001 - sin informacion de cuota no se bloquea el pipeline
        log.warning("document_quota_check_failed", tenant_id=str(job.tenant_id), error=type(exc).__name__)
        return False


async def _download_and_extract(
    deps: WorkerDeps, job: DocumentJob, mode: FailureMode
) -> tuple[ExtractedDocument | None, DocumentDownload | None, str]:
    """Descarga y extrae. Devuelve (doc, download, '') o (None, None, outcome) si el job termino (ya reportado)."""
    tenant_id, document_id = job.tenant_id, job.document_id
    try:
        download = await deps.client.get_download(tenant_id, document_id)
    except (DocumentNotFound, DocumentConflict):
        return None, None, "skipped"  # borrado o aun no `ready`: el lease vence y la API decide

    try:
        with _stage("download"):
            data = await deps.downloader(download.url, max_bytes=download.size_bytes + 1024)
    except DownloadTooLarge:
        return None, None, await _fail(deps, job, mode, "too_large", retryable=False)
    except Exception as exc:  # noqa: BLE001 - red/S3: reintentable
        log.warning("document_download_failed", document_id=str(document_id), error=type(exc).__name__)
        return None, None, await _fail(deps, job, mode, "extraction_failed", retryable=True)

    expected = download.checksum_sha256 or job.checksum_sha256
    if expected and hashlib.sha256(data).hexdigest() != expected:
        log.warning("document_checksum_mismatch", document_id=str(document_id))  # no bloquea: la imagen se normaliza

    vision = deps.vision
    guard: QuotaVision | None = None
    if vision is not None and deps.usage is not None:
        guard = QuotaVision(vision, deps.usage, tenant_id, deps.max_vision_pages_per_day)
        vision = guard
    size = len(data)
    llm_usage = LlmUsage()
    try:
        with _stage("extract"), capture_llm_usage() as llm_usage:
            doc = await deps.extractor(data, mime=download.content_type, filename=download.original_filename, vision=vision)
    except QuotaExceeded as exc:
        return None, None, await _defer_quota(deps, job, mode, exc.kind)
    except ExtractionError as exc:
        # NeedsOcr incluido: sin vision disponible no se reintenta (contrato 5.5).
        return None, None, await _fail(deps, job, mode, exc.code, retryable=False)
    except Exception as exc:  # noqa: BLE001
        log.warning("document_extract_crashed", document_id=str(document_id), error=type(exc).__name__)
        return None, None, await _fail(deps, job, mode, "extraction_failed", retryable=True)
    finally:
        del data
        await _account(deps, tenant_id, llm=llm_usage, vision_pages=guard.pages if guard else 0)
    metrics.add("documents_processed_bytes_total", size, mime=download.content_type)
    metrics.add("documents_processed_sections_total", len(doc.sections), mime=download.content_type)
    return doc, download, ""


async def _index_and_ack(deps: WorkerDeps, job: DocumentJob, meta: DocumentIndexMeta, doc: ExtractedDocument) -> str:
    """Indexa (C) y confirma con `PATCH index`. Devuelve '' si todo fue bien o el outcome de fallo (ya reportado)."""
    document_id = job.document_id
    try:
        with _stage("index"):
            chunk_count = await deps.indexer.index(meta, doc)
    except EmbeddingUnavailableError:
        return await _report_index_failure(deps, job, "llm_unavailable", retryable=True)
    except EmbeddingError:
        return await _report_index_failure(deps, job, "indexing_failed", retryable=True)
    except Exception as exc:  # noqa: BLE001
        log.warning("document_index_crashed", document_id=str(document_id), error=type(exc).__name__)
        return await _report_index_failure(deps, job, "indexing_failed", retryable=True)

    await _account(deps, job.tenant_id, embedding_tokens=estimate_embedding_tokens(doc.char_count))
    try:
        await deps.client.update_index(
            job.tenant_id,
            document_id,
            IndexUpdate(claim_id=job.claim_id, index_status="indexed", chunk_count=chunk_count),
        )
    except (DocumentConflict, DocumentNotFound) as exc:
        log.info("document_index_ack_abandoned", document_id=str(document_id), reason=getattr(exc, "code", "not_found"))
        return "abandoned"
    return ""


async def _process_classify(deps: WorkerDeps, job: DocumentJob) -> str:
    tenant_id, document_id = job.tenant_id, job.document_id
    # Enmienda 2: un job `classify` con estado distinto de `pending` es un reintento de indexado (la clasificacion ya
    # esta guardada): se reindexa con los metadatos del job y SIN llamar al LLM.
    reindex_only = job.classification_status != "pending"

    if not reindex_only and await _documents_quota_reached(deps, job):
        return await _defer_quota(deps, job, "classify", "documents")

    doc, download, code = await _download_and_extract(deps, job, "index" if reindex_only else "classify")
    if doc is None or download is None:
        return code

    if reindex_only:
        failed = await _index_and_ack(deps, job, _index_meta(job), doc)
        return failed or "reindexed"

    if deps.usage is not None:
        try:
            allowed = await deps.usage.try_consume(tenant_id, "documents", deps.max_documents_per_day)
        except Exception as exc:  # noqa: BLE001 - sin informacion de cuota no se bloquea el pipeline
            log.warning("document_quota_check_failed", tenant_id=str(tenant_id), error=type(exc).__name__)
            allowed = True
        if not allowed:
            return await _defer_quota(deps, job, "classify", "documents")

    hints = ClassificationHints(
        kind=job.kind,
        restaurant_id=str(job.restaurant_id) if job.restaurant_id else None,
        previous_category=job.category,
    )
    llm_usage = LlmUsage()
    try:
        with _stage("classify"), capture_llm_usage() as llm_usage:
            outcome = await classify_document(
                doc,
                llm=deps.llm,
                filename=download.original_filename or job.original_filename,
                hints=hints,
                min_confidence=deps.min_confidence,
            )
    except ClassificationFailed as exc:
        await _account(deps, tenant_id, llm=llm_usage)
        # `str(exc)` solo lleva el nombre de la clase de error del proveedor (nunca texto del documento): sin esto un 400
        # del proveedor es indistinguible de una caida.
        log.warning("document_classification_failed", code=exc.code, reason=str(exc)[:200])
        return await _report_failure(deps, job, exc.code, retryable=True)
    await _account(deps, tenant_id, llm=llm_usage)
    metrics.inc("documents_classified_total", category=outcome.result.category, status=outcome.status)

    update = build_classification_update(job, outcome, doc)
    try:
        await deps.client.update_classification(tenant_id, document_id, update)
    except DocumentConflict as exc:
        if exc.code == "document_edited":
            return await _index_after_edit(deps, job, doc)
        # claim_mismatch / document_deleted: otro proceso es dueno del documento, se abandona.
        log.info("document_job_abandoned", document_id=str(document_id), reason=exc.code)
        return "abandoned"
    except DocumentNotFound:
        log.info("document_job_abandoned", document_id=str(document_id), reason="not_found")
        return "abandoned"

    failed = await _index_and_ack(deps, job, _index_meta(job, update), doc)
    return failed or outcome.status


async def _index_after_edit(deps: WorkerDeps, job: DocumentJob, doc: ExtractedDocument) -> str:
    """Enmienda 3: el usuario edito/confirmo mientras se clasificaba. Sus datos ganan (no se guarda la clasificacion de
    la IA) pero el documento no debe quedar sin indexar: se indexa con los metadatos del claim y `category=None`; el
    `sync_metadata` posterior los completa. La API ya libero el claim, asi que el ack puede recibir `claim_mismatch` y
    se ignora. Limitacion: no hay lectura interna del documento editado (ver propuesta de enmienda)."""
    document_id = job.document_id
    meta = _index_meta(job).model_copy(update={"category": None})
    try:
        with _stage("index"):
            chunk_count = await deps.indexer.index(meta, doc)
        await _account(deps, job.tenant_id, embedding_tokens=estimate_embedding_tokens(doc.char_count))
    except Exception as exc:  # noqa: BLE001 - la edicion del usuario ya gano; el indexado se reintenta por otra via
        log.warning("document_index_after_edit_failed", document_id=str(document_id), error=type(exc).__name__)
        return "abandoned"
    try:
        await deps.client.update_index(
            job.tenant_id, document_id, IndexUpdate(claim_id=job.claim_id, index_status="indexed", chunk_count=chunk_count)
        )
    except (DocumentConflict, DocumentNotFound):
        pass  # claim liberado por la API tras `document_edited`
    log.info("document_indexed_after_edit", document_id=str(document_id), chunks=chunk_count)
    return "edited_indexed"


async def _process_sync_metadata(deps: WorkerDeps, job: DocumentJob) -> str:
    rows = await deps.indexer.update_metadata(_index_meta(job))
    if rows == 0:
        # Nunca se llego a indexar (p. ej. el usuario edito durante la clasificacion): indexa de cero, sin LLM. Los
        # fallos no se reportan (un `sync_metadata` no admite `failed`): el lease vence y se reintenta.
        doc, _download, code = await _download_and_extract(deps, job, "quiet")
        if doc is None:
            return code
        with _stage("index"):
            rows = await deps.indexer.index(_index_meta(job), doc)
        await _account(deps, job.tenant_id, embedding_tokens=estimate_embedding_tokens(doc.char_count))
    await deps.client.update_index(
        job.tenant_id, job.document_id, IndexUpdate(claim_id=job.claim_id, index_status="indexed", chunk_count=rows)
    )
    return "synced"


async def _process_delete_index(deps: WorkerDeps, job: DocumentJob) -> str:
    await deps.indexer.delete(job.tenant_id, job.document_id)
    await deps.client.update_index(
        job.tenant_id, job.document_id, IndexUpdate(claim_id=job.claim_id, index_status="purged")
    )
    return "purged"


async def process_job(deps: WorkerDeps, job: DocumentJob) -> str:
    """Procesa un job; nunca lanza. Devuelve el resultado (classified, needs_review, failed, retry, ...).
    Todos los logs del job llevan `tenant_id`, `document_id` y `job_type` (contexto de structlog)."""
    with bound_contextvars(tenant_id=str(job.tenant_id), document_id=str(job.document_id), job_type=job.job_type):
        return await _run_job(deps, job)


async def _run_job(deps: WorkerDeps, job: DocumentJob) -> str:
    outcome = "error"
    started = time.perf_counter()
    if job.attempt > 1:
        metrics.inc("documents_job_retried_total", type=job.job_type)
    try:
        if job.job_type == "classify":
            outcome = await _process_classify(deps, job)
        elif job.job_type == "sync_metadata":
            outcome = await _process_sync_metadata(deps, job)
        elif job.job_type == "delete_index":
            outcome = await _process_delete_index(deps, job)
        else:
            outcome = "unknown_type"
    except (DocumentConflict, DocumentNotFound):
        outcome = "abandoned"
    except Exception as exc:  # noqa: BLE001 - un job malo no tumba el lote; el lease vence y se reintenta
        log.warning(
            "document_job_crashed", job_type=job.job_type, document_id=str(job.document_id), error=type(exc).__name__
        )
    elapsed = time.perf_counter() - started
    metrics.inc("documents_job_total", type=job.job_type, outcome=outcome)
    metrics.observe("documents_job", elapsed, type=job.job_type)
    log.info(
        "document_job_done",
        job_type=job.job_type,
        tenant_id=str(job.tenant_id),
        document_id=str(job.document_id),
        outcome=outcome,
        attempt=job.attempt,
        size_bytes=job.size_bytes,
        mime=job.content_type,
        duration_ms=round(elapsed * 1000),
    )
    return outcome


async def run_documents_worker_once(deps: WorkerDeps) -> int:
    """Reclama y procesa un lote; devuelve el numero de jobs reclamados."""
    jobs = await deps.client.claim_jobs(limit=deps.batch, worker_id=deps.worker_id)
    if not jobs:
        return 0
    sem = asyncio.Semaphore(max(1, deps.concurrency))

    async def _run(job: DocumentJob) -> None:
        async with sem:
            await process_job(deps, job)

    await asyncio.gather(*(_run(j) for j in jobs))
    return len(jobs)


async def documents_worker_loop(app: Any, interval: int, deps: WorkerDeps) -> None:
    """Bucle del lifespan (como `_proposal_expiry_loop`): nunca debe tumbar el servicio."""
    while True:
        claimed = 0
        try:
            claimed = await run_documents_worker_once(deps)
        except asyncio.CancelledError:
            raise
        except (DocumentsClientError, httpx.HTTPError) as exc:
            log.warning("documents_worker_claim_failed", error=type(exc).__name__)
        except Exception:
            log.exception("documents_worker_failed")
        await asyncio.sleep(1 if claimed else interval)


def start_documents_worker(app: FastAPI, settings: Settings, llm: BaseChatModel | None) -> "asyncio.Task[None] | None":
    """Linea unica del lifespan de `main.py`. None si esta desactivado (intervalo 0) o falta algun adaptador."""
    if settings.documents_worker_interval_seconds <= 0:
        return None
    from agent_core.documents.integration import build_worker_deps

    deps = build_worker_deps(app, settings, llm)
    if deps is None:
        return None
    return asyncio.create_task(documents_worker_loop(app, settings.documents_worker_interval_seconds, deps))

