"""Acceso a conversations/messages. Toda consulta filtra por tenant_id y user_id (del JWT)."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, text, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from agent_core.core.security import Principal
from agent_core.db.models import Conversation, Message
from agent_core.services.errors import NotFoundError


class ConversationRepository:
    def __init__(self, session: AsyncSession, principal: Principal) -> None:
        self.session = session
        self.tenant_id = principal.tenant_id
        self.user_id = principal.user_id

    def _owned(self):
        """Pertenencia (tenant/usuario del JWT) y no borrada logicamente: una borrada es un 404 como cualquier ajena."""
        return (
            Conversation.tenant_id == self.tenant_id,
            Conversation.user_id == self.user_id,
            Conversation.deleted_at.is_(None),
        )

    async def create(self, title: str | None = None, restaurant_id: uuid.UUID | None = None) -> Conversation:
        conv = Conversation(tenant_id=self.tenant_id, user_id=self.user_id, title=title, restaurant_id=restaurant_id)
        self.session.add(conv)
        await self.session.flush()
        await self.session.refresh(conv)
        return conv

    async def get(self, conversation_id: uuid.UUID) -> Conversation:
        """404 tanto si no existe como si es de otro tenant/usuario (no filtra existencia)."""
        conv = (
            await self.session.execute(select(Conversation).where(Conversation.id == conversation_id, *self._owned()))
        ).scalar_one_or_none()
        if conv is None:
            raise NotFoundError("Conversacion no encontrada")
        return conv

    async def list_conversations(
        self,
        limit: int = 20,
        cursor: tuple[datetime, uuid.UUID] | None = None,
        restaurant_id: uuid.UUID | None = None,
        archived: bool = False,
    ) -> list[Conversation]:
        """Mas recientes primero, keyset por (updated_at, id). Devuelve hasta `limit + 1` filas para detectar mas paginas.

        Por defecto solo las no archivadas; `archived=True` devuelve solo las archivadas. Las borradas nunca salen.
        """
        stmt = select(Conversation).where(*self._owned())
        stmt = stmt.where(Conversation.archived_at.is_not(None) if archived else Conversation.archived_at.is_(None))
        if restaurant_id is not None:
            stmt = stmt.where(Conversation.restaurant_id == restaurant_id)
        if cursor is not None:
            stmt = stmt.where(tuple_(Conversation.updated_at, Conversation.id) < tuple_(*cursor))
        stmt = stmt.order_by(Conversation.updated_at.desc(), Conversation.id.desc()).limit(limit + 1)
        return list((await self.session.execute(stmt)).scalars())

    async def rename(self, conversation_id: uuid.UUID, title: str) -> Conversation:
        """Renombra y marca `title_source='user'`: el titulo automatico ya no lo sobrescribe."""
        conv = await self.get(conversation_id)
        conv.title = title
        conv.title_source = "user"
        await self.session.flush()
        return conv

    async def set_archived(self, conversation_id: uuid.UUID, archived: bool) -> Conversation:
        """Archiva (archived_at = ahora) o desarchiva. No toca `updated_at`: el orden del listado no cambia."""
        conv = await self.get(conversation_id)
        if archived and conv.archived_at is None:
            conv.archived_at = datetime.now(UTC)
        elif not archived:
            conv.archived_at = None
        await self.session.flush()
        return conv

    async def delete(self, conversation_id: uuid.UUID) -> None:
        """Borrado logico (`deleted_at`). Los mensajes se purgan por el job de mantenimiento (30 dias, A3/D7)."""
        conv = await self.get(conversation_id)  # 404 si es de otro tenant/usuario o ya borrada
        conv.deleted_at = datetime.now(UTC)
        await self.session.flush()

    async def get_message(self, conversation_id: uuid.UUID, message_id: uuid.UUID) -> Message:
        await self.get(conversation_id)
        msg = (
            await self.session.execute(
                select(Message).where(Message.conversation_id == conversation_id, Message.id == message_id)
            )
        ).scalar_one_or_none()
        if msg is None:
            raise NotFoundError("Mensaje no encontrado")
        return msg

    async def list_messages(
        self, conversation_id: uuid.UUID, before_seq: int | None = None, limit: int = 50
    ) -> list[Message]:
        """Keyset por seq (nunca OFFSET): `seq < before_seq`, mas nuevos primero. Devuelve hasta `limit + 1` filas."""
        await self.get(conversation_id)  # valida pertenencia (tenant/usuario) antes de leer mensajes
        stmt = select(Message).where(Message.conversation_id == conversation_id)
        if before_seq is not None:
            stmt = stmt.where(Message.seq < before_seq)
        stmt = stmt.order_by(Message.seq.desc()).limit(limit + 1)
        return list((await self.session.execute(stmt)).scalars())

    async def add_message(
        self,
        conversation_id: uuid.UUID,
        role: str,
        content: list[dict[str, Any]],
        status: str = "complete",
        *,
        model: str | None = None,
        input_tokens: int | None = None,
        output_tokens: int | None = None,
        latency_ms: int | None = None,
    ) -> Message:
        """Inserta un mensaje con el siguiente seq (incremento atomico en la fila de la conversacion).

        `model`/`input_tokens`/`output_tokens`/`latency_ms` (KAN-97) solo aplican a mensajes del asistente."""
        row = (
            await self.session.execute(
                text(
                    "UPDATE agent.conversations SET last_seq = last_seq + 1, updated_at = now() "
                    "WHERE id = :id AND tenant_id = :t AND user_id = :u AND deleted_at IS NULL RETURNING last_seq"
                ),
                {"id": conversation_id, "t": self.tenant_id, "u": self.user_id},
            )
        ).first()
        if row is None:
            raise NotFoundError("Conversacion no encontrada")
        msg = Message(
            conversation_id=conversation_id,
            seq=row[0],
            role=role,
            content=content,
            status=status,
            model=model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            latency_ms=latency_ms,
        )
        self.session.add(msg)
        await self.session.flush()
        await self.session.refresh(msg)
        return msg

    async def add_edited_message(
        self, conversation_id: uuid.UUID, original: Message, content: list[dict[str, Any]]
    ) -> Message:
        """Rama por edicion: mensaje nuevo (siguiente seq) con `parent_message_id` = original; no muta el historial."""
        msg = await self.add_message(conversation_id, original.role, content)
        msg.parent_message_id = original.id
        await self.session.flush()
        return msg

    # --- Titulo automatico y resumen rodante (KAN-99 / KAN-106): funciones aditivas ---

    async def set_auto_title(self, conversation_id: uuid.UUID, title: str) -> bool:
        """Titulo automatico: solo si la conversacion sigue con `title_source='auto'` (un renombrado del usuario,
        incluso concurrente, lo protege). Devuelve True si lo aplico. No toca `updated_at`."""
        row = (
            await self.session.execute(
                text(
                    "UPDATE agent.conversations SET title = :title, title_source = 'auto' "
                    "WHERE id = :id AND tenant_id = :t AND user_id = :u AND deleted_at IS NULL "
                    "AND title_source = 'auto' RETURNING id"
                ),
                {"title": title, "id": conversation_id, "t": self.tenant_id, "u": self.user_id},
            )
        ).first()
        return row is not None

    async def list_messages_range(self, conversation_id: uuid.UUID, after_seq: int, up_to_seq: int) -> list[Message]:
        """Mensajes con `after_seq < seq <= up_to_seq` en orden ascendente (insumo del resumen rodante)."""
        await self.get(conversation_id)
        stmt = (
            select(Message)
            .where(Message.conversation_id == conversation_id, Message.seq > after_seq, Message.seq <= up_to_seq)
            .order_by(Message.seq)
        )
        return list((await self.session.execute(stmt)).scalars())

    async def set_summary(self, conversation_id: uuid.UUID, summary: str, upto_seq: int) -> bool:
        """Guarda el resumen rodante solo si avanza (`summary_upto_seq` nulo o menor): dos turnos concurrentes no
        retroceden el resumen. No toca `updated_at`. Devuelve True si lo aplico."""
        row = (
            await self.session.execute(
                text(
                    "UPDATE agent.conversations SET summary = :s, summary_upto_seq = :seq "
                    "WHERE id = :id AND tenant_id = :t AND user_id = :u AND deleted_at IS NULL "
                    "AND (summary_upto_seq IS NULL OR summary_upto_seq < :seq) RETURNING id"
                ),
                {"s": summary, "seq": upto_seq, "id": conversation_id, "t": self.tenant_id, "u": self.user_id},
            )
        ).first()
        return row is not None
