"""Conexion del worker con las piezas reales (KAN-320, F3b).

- A (KAN-318): `services.documents_client.HttpDocumentsClient` (cliente generado `agent_core_app_api`).
- B (KAN-319): `agent_core.documents.extractors.extract_document`.
- C (KAN-321): `agent_core.documents.indexing.index_document` y `agent_core.repositories.document_chunks.DocumentChunkRepository`.

Transacciones: `DocumentChunkRepository` no abre transacciones propias (todo va en la del llamador); `index_document` y
`ChunkIndexer` abren `session.begin()` y el repositorio hace lock advisory + DELETE + INSERT dentro de ella.
El worker solo queda desactivado si no hay `AGENT_CORE_SERVICE_TOKEN` (sin cliente de la App API).
"""

import uuid
from typing import Any

import structlog
from fastapi import FastAPI
from langchain_core.language_models import BaseChatModel

from agent_core.core.config import Settings
from agent_core.documents.extractors import extract_document
from agent_core.documents.indexing import index_document
from agent_core.documents.types import DocumentIndexMeta, ExtractedDocument, VisionOcr
from agent_core.documents.vision import build_vision_ocr, llm_for_model
from agent_core.documents.worker import DocumentIndexer, Extractor, WorkerDeps
from agent_core.repositories.document_chunks import DocumentChunkRepository
from agent_core.repositories.document_usage import DbUsageStore
from agent_core.services.documents_client import build_documents_client
from agent_core.services.embeddings import EmbeddingProvider, get_embedding_provider

log = structlog.get_logger()


def load_extractor() -> Extractor:
    async def _extract(data: bytes, *, mime: str, filename: str | None, vision: VisionOcr | None) -> ExtractedDocument:
        return await extract_document(data, mime=mime, filename=filename, vision=vision)

    return _extract


class ChunkIndexer:
    """`DocumentIndexer` sobre C: `index_document` (embeddings fuera de la transaccion) y el repositorio de chunks."""

    def __init__(self, session_factory: Any, provider: EmbeddingProvider) -> None:
        self._sf = session_factory
        self._provider = provider

    async def index(self, meta: DocumentIndexMeta, doc: ExtractedDocument) -> int:
        return await index_document(self._sf, self._provider, meta, doc)

    async def update_metadata(self, meta: DocumentIndexMeta) -> int:
        async with self._sf() as session, session.begin():
            return await DocumentChunkRepository(session, meta.tenant_id).update_document_metadata(meta)

    async def delete(self, tenant_id: uuid.UUID, document_id: uuid.UUID) -> int:
        async with self._sf() as session, session.begin():
            return await DocumentChunkRepository(session, tenant_id).delete_document(document_id)


def load_indexer(session_factory: Any) -> DocumentIndexer:
    return ChunkIndexer(session_factory, get_embedding_provider())


def classifier_llm(settings: Settings, injected: BaseChatModel | None) -> BaseChatModel:
    """LLM del clasificador: keywords con provider=fake; modelo propio si esta configurado; si no el del agente."""
    if settings.llm_provider == "fake":
        from agent_core.documents.classifier.fake import KeywordClassifierLLM

        return KeywordClassifierLLM()
    if settings.documents_classifier_model or injected is None:
        return llm_for_model(settings.documents_classifier_model)
    return injected


def build_worker_deps(app: FastAPI, settings: Settings, llm: BaseChatModel | None) -> WorkerDeps | None:
    client = build_documents_client(getattr(app.state, "business_client", None))
    if client is None:
        log.warning("documents_worker_disabled", reason="sin AGENT_CORE_SERVICE_TOKEN (no hay cliente de la App API)")
        return None
    extractor = load_extractor()
    indexer = load_indexer(app.state.session_factory)
    return WorkerDeps(
        client=client,
        llm=classifier_llm(settings, llm),
        extractor=extractor,
        indexer=indexer,
        vision=build_vision_ocr(settings),
        min_confidence=settings.documents_classify_min_confidence,
        batch=settings.documents_worker_batch,
        concurrency=settings.documents_worker_concurrency,
        usage=DbUsageStore(app.state.session_factory),  # KAN-324: cuotas diarias y consumo por tenant
        max_documents_per_day=settings.documents_daily_max_documents,
        max_vision_pages_per_day=settings.documents_daily_max_vision_pages,
    )
