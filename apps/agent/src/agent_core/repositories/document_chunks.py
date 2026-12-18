"""Acceso a `agent.document_chunks` (chunks + embeddings de documentos). Dueno: KAN-321.

Mismo patron que `MemoryRepository`: TODA consulta filtra por el `tenant_id` fijado en el constructor, que llega del
claim del job o de la config del turno, nunca de argumentos del modelo. El repositorio no llama al proveedor de
embeddings (se calculan antes, fuera de la transaccion). Los logs nunca incluyen el texto de los chunks.
"""

import uuid
from collections.abc import Sequence
from datetime import date

from pydantic import BaseModel
from sqlalchemy import Float, and_, bindparam, delete, func, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from agent_core.db.models_documents import DocumentChunk
from agent_core.db.models_memory import COSINE_DISTANCE_OP, Vector
from agent_core.documents.types import Chunk, ChunkHit, DocumentIndexMeta

MAX_TOP_K = 20


class ChunkToStore(BaseModel):
    chunk: Chunk
    embedding: list[float]


class DocumentChunkRepository:
    def __init__(self, session: AsyncSession, tenant_id: uuid.UUID) -> None:
        self.session = session
        self.tenant_id = tenant_id

    def _mine(self, document_id: uuid.UUID):
        return and_(DocumentChunk.tenant_id == self.tenant_id, DocumentChunk.document_id == document_id)

    async def _lock_document(self, document_id: uuid.UUID) -> None:
        """Lock advisory (de transaccion) por (tenant, documento): dos indexados del mismo documento se serializan."""
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"document_chunks:{self.tenant_id}:{document_id}"},
        )

    def _check_meta(self, meta: DocumentIndexMeta) -> None:
        if meta.tenant_id != self.tenant_id:
            raise ValueError("El tenant de los metadatos no coincide con el del repositorio")

    async def replace_document_chunks(
        self,
        meta: DocumentIndexMeta,
        chunks: list[ChunkToStore],
        *,
        embedding_model: str,
        embedding_dim: int,
    ) -> int:
        """Reemplaza TODOS los chunks del documento (lock advisory + DELETE + INSERT en la transaccion del llamador:
        nunca queda una mezcla de versiones). Devuelve el numero insertado."""
        self._check_meta(meta)
        for item in chunks:
            if len(item.embedding) != embedding_dim:
                raise ValueError(f"Embedding de dimension {len(item.embedding)}; se esperaba {embedding_dim}")
        await self._lock_document(meta.document_id)
        await self.session.execute(delete(DocumentChunk).where(self._mine(meta.document_id)))
        self.session.add_all(
            DocumentChunk(
                id=uuid.uuid4(),
                tenant_id=self.tenant_id,
                document_id=meta.document_id,
                restaurant_id=meta.restaurant_id,
                category=meta.category,
                period_from=meta.period_from,
                period_to=meta.period_to,
                title=meta.title,
                chunk_index=item.chunk.chunk_index,
                section_index=item.chunk.section_index,
                page=item.chunk.page,
                sheet=item.chunk.sheet,
                text=item.chunk.text,
                token_count=item.chunk.token_count,
                source_sha256=meta.source_sha256,
                embedding=item.embedding,
                embedding_model=embedding_model,
                embedding_dim=embedding_dim,
            )
            for item in chunks
        )
        await self.session.flush()
        return len(chunks)

    async def delete_document(self, document_id: uuid.UUID) -> int:
        """Borra los chunks del documento (de este tenant). Idempotente: 0 si no habia."""
        await self._lock_document(document_id)
        res = await self.session.execute(delete(DocumentChunk).where(self._mine(document_id)))
        return res.rowcount or 0  # type: ignore[attr-defined]

    async def update_document_metadata(self, meta: DocumentIndexMeta) -> int:
        """Actualiza los metadatos desnormalizados de los chunks existentes (sin re-embeddings). Devuelve filas."""
        self._check_meta(meta)
        await self._lock_document(meta.document_id)
        res = await self.session.execute(
            update(DocumentChunk)
            .where(self._mine(meta.document_id))
            .values(
                restaurant_id=meta.restaurant_id,
                category=meta.category,
                period_from=meta.period_from,
                period_to=meta.period_to,
                title=meta.title,
            )
        )
        return res.rowcount or 0  # type: ignore[attr-defined]

    async def indexed_state(self, document_id: uuid.UUID) -> tuple[str | None, str | None, int]:
        """(source_sha256, embedding_model, n_chunks) para decidir si re-indexar. (None, None, 0) si no hay chunks."""
        row = (
            await self.session.execute(
                select(func.max(DocumentChunk.source_sha256), func.max(DocumentChunk.embedding_model), func.count())
                .where(self._mine(document_id))
            )
        ).one()
        return row[0], row[1], int(row[2])

    async def search(
        self,
        *,
        query_embedding: list[float],
        model: str,
        dim: int,
        top_k: int = 8,
        min_score: float = 0.2,
        categories: Sequence[str] | None = None,
        exclude_categories: Sequence[str] = (),
        period_from: date | None = None,
        period_to: date | None = None,
        restaurant_id: uuid.UUID | None = None,
        document_ids: Sequence[uuid.UUID] | None = None,
    ) -> list[ChunkHit]:
        """Top-k por similitud coseno (1 - distancia). `tenant_id` siempre en el WHERE; solo compara vectores del
        mismo modelo/dimension y descarta los que no llegan a `min_score`."""
        top_k = max(1, min(top_k, MAX_TOP_K))
        # pgvector >= 0.8 (lo exige la migracion 0006): el HNSW sigue escaneando hasta reunir k filas pese al filtro.
        await self.session.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))
        distance = DocumentChunk.embedding.op(COSINE_DISTANCE_OP, return_type=Float)(
            bindparam("query_embedding", query_embedding, type_=Vector(dim))
        )
        conditions = [
            DocumentChunk.tenant_id == self.tenant_id,
            DocumentChunk.embedding_model == model,
            DocumentChunk.embedding_dim == dim,
        ]
        if categories:
            conditions.append(DocumentChunk.category.in_(list(categories)))
        if exclude_categories:
            # Un chunk sin categoria no se excluye (NULL no es una categoria sensible).
            conditions.append(
                or_(DocumentChunk.category.is_(None), DocumentChunk.category.not_in(list(exclude_categories)))
            )
        if restaurant_id is not None:
            conditions.append(or_(DocumentChunk.restaurant_id.is_(None), DocumentChunk.restaurant_id == restaurant_id))
        if document_ids is not None:
            conditions.append(DocumentChunk.document_id.in_(list(document_ids)))
        if period_from is not None or period_to is not None:
            low = func.coalesce(DocumentChunk.period_from, DocumentChunk.period_to)
            high = func.coalesce(DocumentChunk.period_to, DocumentChunk.period_from)
            conditions.append(low.is_not(None))  # sin periodo no coincide
            if period_from is not None:
                conditions.append(high >= period_from)
            if period_to is not None:
                conditions.append(low <= period_to)
        stmt = (
            select(
                DocumentChunk.id,
                DocumentChunk.document_id,
                DocumentChunk.title,
                DocumentChunk.category,
                DocumentChunk.page,
                DocumentChunk.sheet,
                DocumentChunk.text,
                DocumentChunk.period_from,
                DocumentChunk.period_to,
                DocumentChunk.restaurant_id,
                distance.label("distance"),
            )
            .where(*conditions)
            .order_by(distance)
            .limit(top_k)
        )
        hits = [
            ChunkHit(
                chunk_id=r.id,
                document_id=r.document_id,
                title=r.title,
                category=r.category,
                page=r.page,
                sheet=r.sheet,
                text=r.text,
                score=1.0 - float(r.distance),
                period_from=r.period_from,
                period_to=r.period_to,
                restaurant_id=r.restaurant_id,
            )
            for r in (await self.session.execute(stmt)).all()
        ]
        return [h for h in hits if h.score >= min_score]
