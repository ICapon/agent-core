"""Modelos ORM de las propuestas de cambio (`agent.change_proposals`, human-in-the-loop). Dueno: KAN-107 (migracion 0005).

Plan Confluence 2555905 (D8) y 2555935 (T-T5): el agente NUNCA publica cambios; las tools de escritura insertan una
propuesta `pending` y pausan el grafo con `interrupt()`. Lo que se aprueba es lo que esta en `after` (validado por
codigo al crear la propuesta), no texto del modelo. Aprobada queda en `approved`: aplicarla contra las plataformas es
KAN-144: `applied` solo si la plataforma lo confirma al releer; si no, `error` con detalle en `apply_result`.

`tenant_id` sale del JWT / config del turno, nunca de argumentos del modelo. Sin FK al negocio (vive en Nest).
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, Index, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from agent_core.db.base import Base

PROPOSAL_KINDS = ("holiday_hours", "closure", "price_change", "pause", "meta_post", "meta_comment_reply")
PROPOSAL_STATUSES = ("pending", "approved", "rejected", "applied", "expired", "error")


class ChangeProposal(Base):
    __tablename__ = "change_proposals"
    __table_args__ = (
        CheckConstraint(f"kind IN {PROPOSAL_KINDS}", name="kind"),
        CheckConstraint(f"status IN {PROPOSAL_STATUSES}", name="status"),
        # Idempotencia: `interrupt()` re-ejecuta la tool al reanudar; la misma tool call no crea otra propuesta
        # (acotada por conversacion: los proveedores reutilizan ids, migracion 0008).
        Index(
            "uq_change_proposals_tenant_conversation_tool_call",
            "tenant_id",
            text("coalesce(conversation_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            "tool_call_id",
            unique=True,
            postgresql_where=text("tool_call_id IS NOT NULL"),
        ),
        Index("ix_change_proposals_tenant_created", "tenant_id", "created_at"),
        Index("ix_change_proposals_pending_expires", "expires_at", postgresql_where=text("status = 'pending'")),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    restaurant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    # FK logica a agent.conversations (= thread_id del checkpointer): se usa para reanudar el grafo.
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    kind: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
    summary: Mapped[str] = mapped_column(Text)
    before: Mapped[dict[str, Any]] = mapped_column(JSONB)
    after: Mapped[dict[str, Any]] = mapped_column(JSONB)
    tool_call_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    decided_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    apply_result: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
