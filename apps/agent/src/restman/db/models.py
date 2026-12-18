import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from agent_core.db.base import AGENT_SCHEMA, Base

MESSAGE_ROLES = ("user", "assistant", "system", "tool")
MESSAGE_STATUSES = ("complete", "interrupted", "error")
# auto: titulo generado (lo puede reemplazar el titulo automatico); user: puesto por el usuario (no se sobrescribe).
TITLE_SOURCES = ("auto", "user")


class Conversation(Base):
    __tablename__ = "conversations"
    __table_args__ = (
        Index("ix_conversations_tenant_user_updated", "tenant_id", "user_id", "updated_at"),
        Index("ix_conversations_tenant_user_restaurant_updated", "tenant_id", "user_id", "restaurant_id", "updated_at"),
        CheckConstraint(f"title_source IN {TITLE_SOURCES}", name="title_source"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # tenant_id / user_id vienen del JWT; no hay FK: las tablas de negocio viven en el esquema public (Nest).
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    title: Mapped[str | None] = mapped_column(String(200))
    # Origen del titulo (TITLE_SOURCES). Las conversaciones anteriores a 0003 quedan en `auto`.
    title_source: Mapped[str] = mapped_column(String(8), server_default="auto")
    # Restaurante sobre el que se creo la conversacion (validado contra el tenant del JWT). NULL = legacy/sin restaurante.
    restaurant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    # Ultimo seq asignado; se incrementa atomicamente al insertar un mensaje.
    last_seq: Mapped[int] = mapped_column(Integer, server_default="0")
    # Resumen rodante (memoria corta, C4): resume los mensajes con seq <= summary_upto_seq.
    summary: Mapped[str | None] = mapped_column(Text)
    summary_upto_seq: Mapped[int | None] = mapped_column(Integer)
    # Archivada: sale del listado por defecto (sin purga). Borrado logico: purga dura por job a los 30 dias.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    messages: Mapped[list["Message"]] = relationship(back_populates="conversation", passive_deletes=True)


# Listado de conversaciones (tenant, usuario, archivadas o no, mas recientes primero). Migracion 0003.
Index(
    "ix_conversations_tenant_user_archived_updated",
    Conversation.tenant_id,
    Conversation.user_id,
    Conversation.archived_at,
    Conversation.updated_at.desc(),
)


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("conversation_id", "seq", name="uq_messages_conversation_seq"),
        CheckConstraint(f"role IN {MESSAGE_ROLES}", name="role"),
        CheckConstraint(f"status IN {MESSAGE_STATUSES}", name="status"),
        # Indice parcial de la FK autorreferente: evita seq scans al borrar mensajes (cascade de la conversacion).
        Index(
            "ix_messages_parent_message_id",
            "parent_message_id",
            postgresql_where=text("parent_message_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{AGENT_SCHEMA}.conversations.id", ondelete="CASCADE")
    )
    seq: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(16))
    # Lista de partes tipadas (agent_core.schemas.parts): text, tool_call, tool_result, proposal_ref, attachment.
    content: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    # Version del esquema de partes de `content` (agent_core.schemas.parts.CONTENT_VERSION).
    content_version: Mapped[int] = mapped_column(Integer, server_default="1")
    status: Mapped[str] = mapped_column(String(16), server_default="complete")
    # Edicion/regeneracion: el mensaje nuevo apunta al que reemplaza (crea rama, no muta el historial).
    parent_message_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{AGENT_SCHEMA}.messages.id", ondelete="SET NULL")
    )
    # Uso del turno (mensajes del asistente). NULL si el proveedor no lo reporta o en mensajes anteriores a 0003.
    model: Mapped[str | None] = mapped_column(String(100))
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    conversation: Mapped[Conversation] = relationship(back_populates="messages")
