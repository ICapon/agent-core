"""Indexado de un documento extraido: chunking + embeddings + reemplazo en `agent.document_chunks` (KAN-321).

Los embeddings se calculan por lotes FUERA de la transaccion (nunca con locks ni conexion retenidos mientras se espera
al proveedor, igual que `embed_document` en memorias); solo despues se abre la transaccion que reemplaza los chunks.
"""

import logging

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.core.config import get_settings
from agent_core.documents.chunker import chunk_document
from agent_core.documents.types import DocumentIndexMeta, ExtractedDocument
from agent_core.repositories.document_chunks import ChunkToStore, DocumentChunkRepository
from agent_core.services.embeddings import EmbeddingProvider

logger = logging.getLogger(__name__)


async def index_document(
    session_factory: async_sessionmaker[AsyncSession],
    provider: EmbeddingProvider,
    meta: DocumentIndexMeta,
    doc: ExtractedDocument,
    *,
    force: bool = False,
    embed_batch: int = 64,
) -> int:
    """Indexa `doc` y devuelve el numero de chunks guardados. Idempotente: si ya hay chunks con el mismo sha256 y modelo
    (y `meta.source_sha256` esta informado) devuelve el numero existente sin llamar al proveedor, salvo `force`.
    Propaga `EmbeddingError` / `EmbeddingUnavailableError` del proveedor."""
    if not force and meta.source_sha256:
        async with session_factory() as session:
            sha, model, count = await DocumentChunkRepository(session, meta.tenant_id).indexed_state(meta.document_id)
        if count and sha == meta.source_sha256 and model == provider.model:
            logger.info("document_index_skipped", extra={"document_id": str(meta.document_id), "chunks": count})
            return count

    settings = get_settings()
    chunks = chunk_document(
        doc,
        target_tokens=settings.documents_chunk_target_tokens,
        max_tokens=settings.documents_chunk_max_tokens,
        overlap_tokens=settings.documents_chunk_overlap_tokens,
    )
    batch = max(1, embed_batch)
    vectors: list[list[float]] = []
    for start in range(0, len(chunks), batch):
        vectors.extend(await provider.embed_documents([c.text for c in chunks[start : start + batch]]))
    to_store = [ChunkToStore(chunk=c, embedding=v) for c, v in zip(chunks, vectors, strict=True)]

    async with session_factory() as session, session.begin():
        stored = await DocumentChunkRepository(session, meta.tenant_id).replace_document_chunks(
            meta, to_store, embedding_model=provider.model, embedding_dim=provider.dim
        )
    logger.info(
        "document_indexed",
        extra={"document_id": str(meta.document_id), "chunks": stored, "sections": len(doc.sections)},
    )
    return stored
