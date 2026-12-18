"""Modelos ORM de la memoria larga del agente (`agent.memories`, pgvector). Dueno: KAN-105 (migracion 0004).

Plan Confluence 2228237 (seccion 3): una fila por regla/preferencia/hecho del negocio, con alcance de tenant
(`restaurant_id` NULL) o de restaurante. `tenant_id` sale siempre del JWT / config del turno. El embedding guarda su
modelo y dimension por fila (A1) para poder reindexar si cambia el proveedor. Borrado logico (`deleted_at`); la purga
dura la hace un job (`repositories.memories.purge_deleted_memories`).

pgvector vive en el esquema `public` (igual que en la BD compartida con la App API, ver migracion 0004); el rol
`agent_rw` tiene `search_path = agent`, por eso el tipo y el operador de distancia se califican con `VECTOR_SCHEMA`.
No se usa el paquete `pgvector` de Python: el tipo `Vector` de abajo serializa en el formato de texto de pgvector.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import UserDefinedType

from agent_core.db.base import Base

MEMORY_KINDS = ("rule", "preference", "fact")
# Dimension fija de la columna (OpenAI text-embedding-3-small, A1). HNSW exige dimension fija; cambiarla es migracion.
EMBEDDING_DIM = 1536
VECTOR_SCHEMA = "public"
# Operador de distancia coseno de pgvector, calificado (agent_rw no tiene `public` en su search_path).
COSINE_DISTANCE_OP = f"OPERATOR({VECTOR_SCHEMA}.<=>)"


class Vector(UserDefinedType):
    """Columna `vector(n)` de pgvector. Se envia/lee en el formato de texto de pgvector (`[0.1,0.2,...]`)."""

    cache_ok = True

    def __init__(self, dim: int) -> None:
        self.dim = dim

    def get_col_spec(self, **_kw) -> str:
        return f"{VECTOR_SCHEMA}.vector({self.dim})"

    def bind_processor(self, dialect):
        def process(value: Sequence[float] | None) -> str | None:
            if value is None:
                return None
            return "[" + ",".join(repr(float(x)) for x in value) + "]"

        return process

    def result_processor(self, dialect, coltype):
        def process(value: str | None) -> list[float] | None:
            if value is None:
                return None
            body = value.strip()[1:-1]
            return [float(x) for x in body.split(",")] if body else []

        return process


class Memory(Base):
    __tablename__ = "memories"
    __table_args__ = (
        CheckConstraint(f"kind IN {MEMORY_KINDS}", name="kind"),
        # La dimension registrada es la real del vector (se reindexa por fila si cambia el modelo).
        CheckConstraint(f"{VECTOR_SCHEMA}.vector_dims(embedding) = embedding_dim", name="embedding_dim"),
        # Listado/recuperacion por alcance (tenant y restaurante); solo filas vivas.
        Index(
            "ix_memories_tenant_restaurant",
            "tenant_id",
            "restaurant_id",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        # Vecinos mas cercanos por coseno. El filtro por tenant va en el WHERE (con iterative scan de pgvector 0.8).
        Index(
            "ix_memories_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Del JWT / config del turno, nunca de argumentos del modelo. Sin FK: el negocio vive en `public` (Nest).
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    # NULL = alcance tenant (aplica a todos sus restaurantes); valor = solo ese restaurante (plan 2228237 D7).
    restaurant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    kind: Mapped[str] = mapped_column(String(16), server_default="rule")
    content: Mapped[str] = mapped_column(Text)
    # deferred: los listados no traen los 1536 floats; solo se cargan si se piden.
    embedding: Mapped[list[float]] = mapped_column(Vector(EMBEDDING_DIM), deferred=True)
    embedding_model: Mapped[str] = mapped_column(String(100))
    embedding_dim: Mapped[int] = mapped_column(Integer)
    # FK logica a agent.messages (trazabilidad): la memoria sobrevive al borrado de la conversacion.
    source_message_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def scope(self) -> str:
        """`tenant` (aplica a todo el negocio) o `restaurant` (solo a `restaurant_id`)."""
        return "tenant" if self.restaurant_id is None else "restaurant"
