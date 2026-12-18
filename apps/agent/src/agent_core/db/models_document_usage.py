"""Modelo ORM del consumo diario del pipeline de documentos (`agent.document_usage_daily`). Dueno: KAN-324 (migracion 0011).

Una fila por (tenant_id, dia UTC) con contadores de documentos, paginas de vision y tokens. Solo contadores: nunca contenido.
El repositorio (`repositories/document_usage.py`) usa SQL con upsert atomico; este modelo mantiene los metadatos de
SQLAlchemy alineados con la migracion (`test_models_match_migrations`).
"""

import uuid
from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from agent_core.db.base import Base


class DocumentUsageDaily(Base):
    __tablename__ = "document_usage_daily"
    __table_args__ = (
        CheckConstraint("documents >= 0", name="documents"),
        CheckConstraint("vision_pages >= 0", name="vision_pages"),
        CheckConstraint("llm_input_tokens >= 0", name="llm_input_tokens"),
        CheckConstraint("llm_output_tokens >= 0", name="llm_output_tokens"),
        CheckConstraint("embedding_tokens >= 0", name="embedding_tokens"),
    )

    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    documents: Mapped[int] = mapped_column(BigInteger, server_default="0")
    vision_pages: Mapped[int] = mapped_column(BigInteger, server_default="0")
    llm_input_tokens: Mapped[int] = mapped_column(BigInteger, server_default="0")
    llm_output_tokens: Mapped[int] = mapped_column(BigInteger, server_default="0")
    embedding_tokens: Mapped[int] = mapped_column(BigInteger, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
