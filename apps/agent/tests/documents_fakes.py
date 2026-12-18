# ruff: noqa: C408, RUF012
"""Fakes de los Protocolos del pipeline de documentos (KAN-320): cliente de la App API, extractor, indexador, LLM."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.runnables import Runnable, RunnableLambda

from agent_core.documents.types import (
    ClassificationResult,
    DocumentIndexMeta,
    ExtractedDocument,
    ExtractedSection,
    VisionOcr,
)
from agent_core.services.documents_client import (
    ClassificationUpdate,
    DocumentConflict,
    DocumentDownload,
    DocumentJob,
    DocumentNotFound,
    IndexUpdate,
)

TENANT = uuid.UUID("1b4e28ba-2fa1-11d2-883f-0016d3cca427")


def make_job(job_type: str = "classify", **over: Any) -> DocumentJob:
    base: dict[str, Any] = dict(
        job_type=job_type,
        claim_id=uuid.uuid4(),
        lease_expires_at=datetime.now(UTC) + timedelta(minutes=15),
        attempt=1,
        tenant_id=TENANT,
        document_id=uuid.uuid4(),
        restaurant_id=None,
        kind="finance_document",
        content_type="text/plain",
        size_bytes=100,
        original_filename="doc.txt",
        checksum_sha256=None,
        classification_status="pending",
    )
    base.update(over)
    return DocumentJob.model_validate(base)


def make_doc(text: str = "FACTURA A-1\nFolio fiscal\nTotal: $100.00") -> ExtractedDocument:
    return ExtractedDocument(
        mime="text/plain",
        sections=[ExtractedSection(index=0, kind="section", label="Sección 1", text=text)],
        char_count=len(text),
    )


class ScriptedClassifierLLM(BaseChatModel):
    """`with_structured_output` devuelve, en orden, los elementos de `script`: un ClassificationResult/dict o una
    excepcion (que se lanza). `calls` guarda los mensajes recibidos para inspeccionar el prompt."""

    script: list[Any] = []
    calls: list[list[BaseMessage]] = []

    @property
    def _llm_type(self) -> str:
        return "scripted-classifier"

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=""))])

    def bind_tools(self, tools, **kwargs):
        return self

    def with_structured_output(self, schema: Any, **kwargs: Any) -> Runnable:
        def _next(messages):
            self.calls.append(list(messages))
            item = self.script.pop(0)
            if isinstance(item, Exception):
                raise item
            return item

        return RunnableLambda(_next)


def scripted(*items: Any) -> ScriptedClassifierLLM:
    return ScriptedClassifierLLM(script=list(items), calls=[])


def result(**over: Any) -> ClassificationResult:
    base: dict[str, Any] = dict(
        category="supplier_invoice",
        confidence=0.93,
        suggested_action="propose_finance_entry",
        vendor="Su Karne SA de CV",
        amount="1884.00",
        currency="MXN",
        language="es",
        reasons=["Folio fiscal y RFC"],
    )
    base.update(over)
    return ClassificationResult.model_validate(base)


class FakeDocumentsClient:
    """Implementa `DocumentsClient` en memoria. `jobs` se entregan una vez; registra los PATCH."""

    def __init__(self, jobs: list[DocumentJob] | None = None) -> None:
        self.jobs = list(jobs or [])
        self.downloads: dict[uuid.UUID, DocumentDownload] = {}
        self.classification_updates: list[tuple[uuid.UUID, ClassificationUpdate]] = []
        self.index_updates: list[tuple[uuid.UUID, IndexUpdate]] = []
        self.claim_calls: list[dict[str, Any]] = []
        self.raise_on_classification: Exception | None = None
        self.raise_on_download: Exception | None = None

    def add_download(self, job: DocumentJob, **over: Any) -> None:
        data: dict[str, Any] = dict(
            url=f"https://s3.test/{job.document_id}", expires_in=900, content_type=job.content_type,
            size_bytes=job.size_bytes, checksum_sha256=None, original_filename=job.original_filename,
        )
        data.update(over)
        self.downloads[job.document_id] = DocumentDownload.model_validate(data)

    async def claim_jobs(self, *, limit=3, job_types=None, worker_id=None):
        self.claim_calls.append({"limit": limit, "job_types": job_types, "worker_id": worker_id})
        taken, self.jobs = self.jobs[:limit], self.jobs[limit:]
        return taken

    async def get_download(self, tenant_id, document_id):
        if self.raise_on_download:
            raise self.raise_on_download
        if document_id not in self.downloads:
            raise DocumentNotFound("no existe")
        return self.downloads[document_id]

    async def update_classification(self, tenant_id, document_id, update):
        if self.raise_on_classification:
            raise self.raise_on_classification
        self.classification_updates.append((document_id, update))

    async def update_index(self, tenant_id, document_id, update):
        self.index_updates.append((document_id, update))


class FakeIndexer:
    def __init__(self, chunks: int = 3) -> None:
        self.chunks = chunks
        self.indexed: list[tuple[DocumentIndexMeta, ExtractedDocument]] = []
        self.metadata_updates: list[DocumentIndexMeta] = []
        self.deleted: list[tuple[uuid.UUID, uuid.UUID]] = []
        self.raise_on_index: Exception | None = None
        self.metadata_rows: int | None = None  # None = self.chunks

    async def index(self, meta, doc):
        if self.raise_on_index:
            raise self.raise_on_index
        self.indexed.append((meta, doc))
        return self.chunks

    async def update_metadata(self, meta):
        self.metadata_updates.append(meta)
        return self.chunks if self.metadata_rows is None else self.metadata_rows

    async def delete(self, tenant_id, document_id):
        self.deleted.append((tenant_id, document_id))
        return self.chunks


class FakeExtractor:
    def __init__(self, doc: ExtractedDocument | None = None, error: Exception | None = None) -> None:
        self.doc = doc or make_doc()
        self.error = error
        self.calls: list[dict[str, Any]] = []

    async def __call__(self, data: bytes, *, mime: str, filename: str | None, vision: VisionOcr | None):
        self.calls.append({"data": data, "mime": mime, "filename": filename, "vision": vision})
        if self.error:
            raise self.error
        return self.doc


class FakeDownloader:
    def __init__(self, data: bytes = b"contenido", error: Exception | None = None) -> None:
        self.data = data
        self.error = error
        self.urls: list[str] = []

    async def __call__(self, url: str, *, max_bytes: int) -> bytes:
        self.urls.append(url)
        if self.error:
            raise self.error
        return self.data


__all__ = [
    "DocumentConflict",
    "FakeDocumentsClient",
    "FakeDownloader",
    "FakeExtractor",
    "FakeIndexer",
    "ScriptedClassifierLLM",
    "make_doc",
    "make_job",
    "result",
    "scripted",
]
