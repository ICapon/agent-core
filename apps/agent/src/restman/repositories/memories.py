"""Acceso a `agent.memories` (memoria larga). Dueno: KAN-105.

Toda consulta filtra por `tenant_id`, que llega del JWT (API) o de la config del turno (tools/nodo `recall`), nunca de
argumentos del modelo. Una memoria de restaurante solo aplica cuando ese restaurante es el activo; las de tenant
aplican a todos sus restaurantes (plan Confluence 2228237 D7). Nunca se cruza tenant.

Los logs nunca incluyen el contenido de las memorias.
"""

import base64
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import cast

from sqlalchemy import CursorResult, Float, bindparam, delete, func, or_, select, text, tuple_
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.db.models_memory import COSINE_DISTANCE_OP, Memory, Vector
from agent_core.services.embeddings import DocumentEmbedding, EmbeddingProvider, embed_document
from agent_core.services.errors import ConflictError, InvalidCursorError, NotFoundError


class MemoryQuotaError(ConflictError):
    detail = "Se alcanzo el limite de memorias de este negocio; borra alguna antes de guardar otra"


class DuplicateMemoryError(ConflictError):
    detail = "Ya existe una memoria con ese contenido en este alcance"

    def __init__(self, existing: Memory) -> None:
        super().__init__()
        self.existing = existing


def encode_cursor(created_at: datetime, memory_id: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(f"{created_at.isoformat()}|{memory_id}".encode()).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode()
        ts, _, mid = raw.partition("|")
        return datetime.fromisoformat(ts), uuid.UUID(mid)
    except (ValueError, UnicodeDecodeError) as e:
        raise InvalidCursorError() from e


def _applies_to(restaurant_id: uuid.UUID | None):
    """Alcance aplicable: memorias del tenant + (si hay restaurante activo) las de ese restaurante."""
    if restaurant_id is None:
        return Memory.restaurant_id.is_(None)
    return or_(Memory.restaurant_id.is_(None), Memory.restaurant_id == restaurant_id)


def _same_scope(restaurant_id: uuid.UUID | None):
    return Memory.restaurant_id.is_(None) if restaurant_id is None else Memory.restaurant_id == restaurant_id


class MemoryRepository:
    def __init__(self, session: AsyncSession, tenant_id: uuid.UUID) -> None:
        self.session = session
        self.tenant_id = tenant_id

    def _alive(self):
        return (Memory.tenant_id == self.tenant_id, Memory.deleted_at.is_(None))

    async def get(self, memory_id: uuid.UUID) -> Memory:
        """404 si no existe, esta borrada o es de otro tenant (no filtra existencia)."""
        mem = (await self.session.execute(select(Memory).where(Memory.id == memory_id, *self._alive()))).scalar_one_or_none()
        if mem is None:
            raise NotFoundError("Memoria no encontrada")
        return mem

    async def list_memories(
        self,
        *,
        restaurant_id: uuid.UUID | None = None,
        include_tenant: bool = True,
        kind: str | None = None,
        limit: int = 20,
        cursor: tuple[datetime, uuid.UUID] | None = None,
    ) -> list[Memory]:
        """Mas recientes primero, keyset por (created_at, id); devuelve hasta `limit + 1` filas.

        Sin `restaurant_id`: todas las memorias vivas del tenant. Con `restaurant_id`: las de ese restaurante y, si
        `include_tenant`, tambien las de alcance tenant (las que aplican a ese restaurante)."""
        stmt = select(Memory).where(*self._alive())
        if restaurant_id is not None:
            stmt = stmt.where(_applies_to(restaurant_id) if include_tenant else Memory.restaurant_id == restaurant_id)
        if kind is not None:
            stmt = stmt.where(Memory.kind == kind)
        if cursor is not None:
            stmt = stmt.where(tuple_(Memory.created_at, Memory.id) < tuple_(*cursor))
        stmt = stmt.order_by(Memory.created_at.desc(), Memory.id.desc()).limit(limit + 1)
        return list((await self.session.execute(stmt)).scalars())

    async def count_alive(self) -> int:
        return (await self.session.execute(select(func.count()).select_from(Memory).where(*self._alive()))).scalar_one()

    async def find_same(
        self, content: str, restaurant_id: uuid.UUID | None, exclude_id: uuid.UUID | None = None
    ) -> Memory | None:
        """Memoria viva con el mismo contenido (sin distinguir mayusculas) en el mismo alcance."""
        stmt = select(Memory).where(
            *self._alive(), _same_scope(restaurant_id), func.lower(Memory.content) == content.lower()
        )
        if exclude_id is not None:
            stmt = stmt.where(Memory.id != exclude_id)
        return (await self.session.execute(stmt.limit(1))).scalar_one_or_none()

    async def ensure_not_duplicate(
        self, content: str, restaurant_id: uuid.UUID | None, exclude_id: uuid.UUID | None = None
    ) -> None:
        """`DuplicateMemoryError` si ya hay una memoria viva igual en el alcance. La existente se desliga de la
        sesion para que siga legible despues del rollback/cierre (la usan las tools para mostrarla)."""
        existing = await self.find_same(content, restaurant_id, exclude_id=exclude_id)
        if existing is not None:
            self.session.expunge(existing)
            raise DuplicateMemoryError(existing)

    async def ensure_can_create(self, content: str, restaurant_id: uuid.UUID | None, max_per_tenant: int) -> None:
        """Duplicado y cuota. Sin lock es solo un chequeo rapido (evita pagar un embedding que se va a rechazar);
        el autoritativo lo repite `create` con el lock del tenant tomado."""
        await self.ensure_not_duplicate(content, restaurant_id)
        if await self.count_alive() >= max_per_tenant:
            raise MemoryQuotaError()

    async def _lock_tenant(self) -> None:
        """Serializa las escrituras de contenido del tenant (altas y ediciones) hasta el fin de la transaccion: la
        cuota no se rebasa y el chequeo de duplicados no se adelanta a otra escritura concurrente. La transaccion
        que lo toma es corta: el embedding ya viene calculado (nunca se llama al proveedor con el lock tomado)."""
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"agent.memories:{self.tenant_id}"}
        )

    async def create(
        self,
        *,
        embedding: DocumentEmbedding,
        kind: str,
        restaurant_id: uuid.UUID | None,
        created_by: uuid.UUID,
        max_per_tenant: int,
        source_message_id: uuid.UUID | None = None,
    ) -> Memory:
        """Alta con el embedding ya calculado (`embedding.text` es el contenido, ya validado con
        `schemas.memories.clean_memory_content`). Lock del tenant -> duplicado -> cuota -> insert.
        409 si ya existe igual en el mismo alcance (`DuplicateMemoryError`) o si se rebasa la cuota del tenant.
        Para el flujo completo (chequeo rapido + embedding fuera de la transaccion) usa `create_memory`."""
        await self._lock_tenant()
        await self.ensure_can_create(embedding.text, restaurant_id, max_per_tenant)
        mem = Memory(
            tenant_id=self.tenant_id,
            restaurant_id=restaurant_id,
            kind=kind,
            content=embedding.text,
            embedding=embedding.vector,
            embedding_model=embedding.model,
            embedding_dim=embedding.dim,
            source_message_id=source_message_id,
            created_by=created_by,
        )
        self.session.add(mem)
        await self.session.flush()
        await self.session.refresh(mem)
        return mem

    async def update(
        self,
        memory_id: uuid.UUID,
        *,
        embedding: DocumentEmbedding | None = None,
        kind: str | None = None,
    ) -> Memory:
        """Edita contenido y/o tipo. El contenido nuevo llega con su embedding ya calculado (`embedding.text`,
        modelo actual); para el flujo completo usa `update_memory`."""
        mem = await self.get(memory_id)
        if embedding is not None and embedding.text != mem.content:
            # Mismo lock que `create`: el chequeo de duplicado no se adelanta a un alta/edicion concurrente.
            await self._lock_tenant()
            await self.ensure_not_duplicate(embedding.text, mem.restaurant_id, exclude_id=mem.id)
            mem.embedding = embedding.vector
            mem.embedding_model = embedding.model
            mem.embedding_dim = embedding.dim
            mem.content = embedding.text
        if kind is not None:
            mem.kind = kind
        mem.updated_at = func.now()
        await self.session.flush()
        await self.session.refresh(mem)
        return mem

    async def soft_delete(self, memory_id: uuid.UUID) -> Memory:
        """Borrado logico: deja de listarse y recuperarse; la purga dura la hace `purge_deleted_memories`."""
        mem = await self.get(memory_id)
        mem.deleted_at = func.now()
        mem.updated_at = func.now()
        await self.session.flush()
        await self.session.refresh(mem)
        return mem

    async def search(
        self,
        query_embedding: list[float],
        *,
        model: str,
        dim: int,
        restaurant_id: uuid.UUID | None,
        top_k: int,
        min_score: float,
    ) -> list[tuple[Memory, float]]:
        """Top-k por similitud coseno (1 - distancia) entre las memorias que aplican al restaurante activo.
        Solo compara vectores del mismo modelo/dimension; descarta las que no llegan a `min_score`."""
        # pgvector >= 0.8 (lo exige la migracion 0006_pgvector_min_version; antes el parametro no tiene efecto): si el planner usa el HNSW con el filtro por tenant, sigue escaneando hasta reunir k filas
        # (sin esto, un tenant pequeno podria quedarse sin resultados). Solo afecta a esta transaccion.
        await self.session.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))
        distance = Memory.embedding.op(COSINE_DISTANCE_OP, return_type=Float)(
            bindparam("query_embedding", query_embedding, type_=Vector(dim))
        )
        stmt = (
            select(Memory, distance.label("distance"))
            .where(
                *self._alive(),
                _applies_to(restaurant_id),
                Memory.embedding_model == model,
                Memory.embedding_dim == dim,
            )
            .order_by(distance)
            .limit(top_k)
        )
        rows = (await self.session.execute(stmt)).all()
        scored = [(mem, 1.0 - float(dist)) for mem, dist in rows]
        return [(mem, score) for mem, score in scored if score >= min_score]


EmbedderSource = EmbeddingProvider | Callable[[], EmbeddingProvider]


def _provider(embedder: EmbedderSource) -> EmbeddingProvider:
    """Proveedor o fabrica (resuelta solo cuando hace falta: puede lanzar `EmbeddingUnavailableError`)."""
    return embedder if isinstance(embedder, EmbeddingProvider) else embedder()


async def create_memory(
    session_factory: async_sessionmaker[AsyncSession],
    tenant_id: uuid.UUID,
    *,
    content: str,
    kind: str,
    restaurant_id: uuid.UUID | None,
    created_by: uuid.UUID,
    embedder: EmbedderSource,
    max_per_tenant: int,
    source_message_id: uuid.UUID | None = None,
) -> Memory:
    """Alta de una memoria sin retener transaccion ni lock durante la llamada al proveedor de embeddings (KAN-112):

    1. transaccion corta sin lock: duplicado y cuota (rapido; no se paga un embedding que se va a rechazar);
    2. embedding fuera de toda transaccion (lento: red);
    3. transaccion corta: lock del tenant, duplicado y cuota otra vez (autoritativos) e insert.

    Errores: `DuplicateMemoryError`/`MemoryQuotaError` (409), `EmbeddingUnavailableError` (503), `EmbeddingError`
    (502). Devuelve la memoria ya confirmada (desligada de la sesion; atributos cargados)."""
    async with session_factory() as session, session.begin():
        await MemoryRepository(session, tenant_id).ensure_can_create(content, restaurant_id, max_per_tenant)
    embedding = await embed_document(_provider(embedder), content)
    async with session_factory() as session, session.begin():
        return await MemoryRepository(session, tenant_id).create(
            embedding=embedding,
            kind=kind,
            restaurant_id=restaurant_id,
            created_by=created_by,
            max_per_tenant=max_per_tenant,
            source_message_id=source_message_id,
        )


async def update_memory(
    session_factory: async_sessionmaker[AsyncSession],
    tenant_id: uuid.UUID,
    memory_id: uuid.UUID,
    *,
    embedder: EmbedderSource,
    content: str | None = None,
    kind: str | None = None,
) -> Memory:
    """Edicion con el mismo patron que `create_memory`: 404 y duplicado rapidos primero, el embedding del contenido
    nuevo fuera de toda transaccion (solo si cambia) y luego una transaccion corta que lo guarda."""
    embedding = None
    async with session_factory() as session, session.begin():
        repo = MemoryRepository(session, tenant_id)
        mem = await repo.get(memory_id)  # 404 antes de exigir embeddings
        changes_content = content is not None and content != mem.content
        if changes_content:
            await repo.ensure_not_duplicate(content, mem.restaurant_id, exclude_id=mem.id)
    if changes_content:
        embedding = await embed_document(_provider(embedder), content)
    async with session_factory() as session, session.begin():
        return await MemoryRepository(session, tenant_id).update(memory_id, embedding=embedding, kind=kind)


async def purge_deleted_memories(session: AsyncSession, older_than_days: int, now: datetime | None = None) -> int:
    """Purga dura de memorias borradas logicamente hace mas de N dias (job de mantenimiento). Devuelve cuantas."""
    cutoff = (now or datetime.now(UTC)) - timedelta(days=older_than_days)
    result = await session.execute(delete(Memory).where(Memory.deleted_at.is_not(None), Memory.deleted_at < cutoff))
    return cast(CursorResult, result).rowcount or 0


async def delete_tenant_memories(session: AsyncSession, tenant_id: uuid.UUID) -> int:
    """Borra (duro) todas las memorias del tenant: baja del negocio. Devuelve cuantas."""
    result = await session.execute(delete(Memory).where(Memory.tenant_id == tenant_id))
    return cast(CursorResult, result).rowcount or 0
