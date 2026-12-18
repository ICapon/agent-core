"""Modelo ORM de los chunks de documentos (`agent.document_chunks`, pgvector). Dueno: KAN-321 (migracion 0010).

Un chunk = fragmento de un documento (`document_id` = media_asset_id de la App API, FK logica) con su embedding. El
aislamiento es por `tenant_id` (= organization_id de la App API); sale siempre del JWT / claim, nunca de argumentos del
modelo. Reutiliza el tipo `Vector` y las constantes de `models_memory` (que no se editan).
"""

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, Index, Integer, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from agent_core.db.base import Base
from agent_core.db.models_memory import EMBEDDING_DIM, VECTOR_SCHEMA, Vector

DOCUMENT_CATEGORIES = (
    "expense_receipt",
    "supplier_invoice",
    "sales_report",
    "bank_statement",
    "payroll",
    "tax_document",
    "inventory_sheet",
    "contract",
    "menu_or_price_list",
    "other",
)


class DocumentChunk(Base):
    __tablename__ = "document_chunks"
    __table_args__ = (
        UniqueConstraint("document_id", "chunk_index", name="uq_document_chunks_document_chunk"),
        CheckConstraint("chunk_index >= 0", name="chunk_index"),
        CheckConstraint("page IS NULL OR page >= 1", name="page"),
        CheckConstraint("period_from IS NULL OR period_to IS NULL OR period_to >= period_from", name="period"),
        CheckConstraint("char_length(text) > 0", name="text"),
        CheckConstraint(f"category IS NULL OR category IN {DOCUMENT_CATEGORIES}", name="category"),
        CheckConstraint(f"{VECTOR_SCHEMA}.vector_dims(embedding) = embedding_dim", name="embedding_dim"),
        Index("ix_document_chunks_tenant_document", "tenant_id", "document_id"),
        Index("ix_document_chunks_tenant_filters", "tenant_id", "category", "restaurant_id"),
        Index(
            "ix_document_chunks_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
            postgresql_where=text(f"embedding_model = 'text-embedding-3-small' AND embedding_dim = {EMBEDDING_DIM}"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    document_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    restaurant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    category: Mapped[str | None] = mapped_column(String(32), nullable=True)
    period_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    period_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    chunk_index: Mapped[int] = mapped_column(Integer)
    section_index: Mapped[int] = mapped_column(Integer)
    page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sheet: Mapped[str | None] = mapped_column(String(200), nullable=True)
    text: Mapped[str] = mapped_column(Text)
    token_count: Mapped[int] = mapped_column(Integer)
    source_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # deferred: los listados no traen los 1536 floats.
    embedding: Mapped[list[float]] = mapped_column(Vector(EMBEDDING_DIM), deferred=True)
    embedding_model: Mapped[str] = mapped_column(String(100))
    embedding_dim: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
