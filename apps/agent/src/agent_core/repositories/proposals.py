"""Acceso a `agent.change_proposals`. Dueno: KAN-107.

Toda consulta filtra por `tenant_id` (del JWT o de la config del turno, nunca de argumentos del modelo): otro tenant
siempre ve "no encontrada". Las transiciones de estado son atomicas (`UPDATE ... WHERE status = 'pending'`), asi que
dos decisiones concurrentes no pueden ganar las dos.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select, tuple_, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from agent_core.db.models_proposals import ChangeProposal
from agent_core.repositories.memories import decode_cursor, encode_cursor
from agent_core.services.errors import ConflictError, NotFoundError

__all__ = ["ProposalNotPendingError", "ProposalRepository", "decode_cursor", "encode_cursor"]


class ProposalNotPendingError(ConflictError):
    detail = "La propuesta ya no esta pendiente (se decidio o expiro)"


class ProposalRepository:
    def __init__(self, session: AsyncSession, tenant_id: uuid.UUID) -> None:
        self.session = session
        self.tenant_id = tenant_id

    async def get(self, proposal_id: uuid.UUID) -> ChangeProposal:
        """404 si no existe o es de otro tenant (no filtra existencia)."""
        row = (
            await self.session.execute(
                select(ChangeProposal).where(ChangeProposal.id == proposal_id, ChangeProposal.tenant_id == self.tenant_id)
            )
        ).scalar_one_or_none()
        if row is None:
            raise NotFoundError("Propuesta no encontrada")
        return row

    async def get_by_tool_call(
        self, tool_call_id: str, restaurant_id: uuid.UUID, conversation_id: uuid.UUID | None
    ) -> ChangeProposal | None:
        """Propuesta ya creada por esa tool call (idempotencia al reanudar), acotada a la conversacion y al
        restaurante del turno: un id de tool call repetido en otra conversacion no reutiliza una propuesta ajena."""
        return (
            await self.session.execute(
                select(ChangeProposal).where(
                    ChangeProposal.tenant_id == self.tenant_id,
                    ChangeProposal.restaurant_id == restaurant_id,
                    ChangeProposal.conversation_id.is_(None)
                    if conversation_id is None
                    else ChangeProposal.conversation_id == conversation_id,
                    ChangeProposal.tool_call_id == tool_call_id,
                )
            )
        ).scalar_one_or_none()

    async def create(
        self,
        *,
        restaurant_id: uuid.UUID,
        conversation_id: uuid.UUID | None,
        kind: str,
        summary: str,
        before: dict[str, Any],
        after: dict[str, Any],
        created_by: uuid.UUID,
        tool_call_id: str | None,
        ttl: timedelta,
        now: datetime | None = None,
    ) -> ChangeProposal:
        """Inserta una propuesta `pending`. Con `tool_call_id` repetido devuelve la existente (no duplica)."""
        now = now or datetime.now(UTC)
        stmt = (
            pg_insert(ChangeProposal)
            .values(
                id=uuid.uuid4(),
                tenant_id=self.tenant_id,
                restaurant_id=restaurant_id,
                conversation_id=conversation_id,
                kind=kind,
                status="pending",
                summary=summary,
                before=before,
                after=after,
                tool_call_id=tool_call_id,
                created_by=created_by,
                expires_at=now + ttl,
            )
            .on_conflict_do_nothing()
            .returning(ChangeProposal.id)
        )
        new_id = (await self.session.execute(stmt)).scalar_one_or_none()
        if new_id is None:  # conflicto por (tenant_id, conversation_id, tool_call_id): ya existia
            assert tool_call_id is not None
            existing = await self.get_by_tool_call(tool_call_id, restaurant_id, conversation_id)
            if existing is None:  # misma tool call id en otro restaurante del tenant: no se reutiliza
                raise ConflictError("La tool call ya genero una propuesta en otro restaurante")
            return existing
        return await self.get(new_id)

    async def list_proposals(
        self,
        *,
        status: str | None = None,
        restaurant_id: uuid.UUID | None = None,
        conversation_id: uuid.UUID | None = None,
        limit: int = 20,
        cursor: tuple[datetime, uuid.UUID] | None = None,
    ) -> list[ChangeProposal]:
        """Mas recientes primero, keyset por (created_at, id); devuelve hasta `limit + 1` filas."""
        stmt = select(ChangeProposal).where(ChangeProposal.tenant_id == self.tenant_id)
        if status is not None:
            stmt = stmt.where(ChangeProposal.status == status)
        if restaurant_id is not None:
            stmt = stmt.where(ChangeProposal.restaurant_id == restaurant_id)
        if conversation_id is not None:
            stmt = stmt.where(ChangeProposal.conversation_id == conversation_id)
        if cursor is not None:
            stmt = stmt.where(tuple_(ChangeProposal.created_at, ChangeProposal.id) < tuple_(*cursor))
        stmt = stmt.order_by(ChangeProposal.created_at.desc(), ChangeProposal.id.desc()).limit(limit + 1)
        return list((await self.session.execute(stmt)).scalars())

    async def mark_apply_result(
        self, proposal_id: uuid.UUID, *, applied: bool, result: dict[str, Any], now: datetime | None = None
    ) -> bool:
        """`approved`/`error` -> `applied` | `error`. Se permite desde `error` para reintentar una aplicacion fallida
        (la App API es idempotente: lo ya aplicado vuelve como `applied`). Nunca desde `applied`. Devuelve si cambio."""
        now = now or datetime.now(UTC)
        res = await self.session.execute(
            update(ChangeProposal)
            .where(
                ChangeProposal.id == proposal_id,
                ChangeProposal.tenant_id == self.tenant_id,
                ChangeProposal.status.in_(("approved", "error")),
            )
            .values(
                status="applied" if applied else "error",
                apply_result=result,
                applied_at=now if applied else None,
                updated_at=now,
            )
        )
        return res.rowcount == 1

    async def mark_unsupported(
        self, proposal_id: uuid.UUID, *, result: dict[str, Any], now: datetime | None = None
    ) -> bool:
        """Horarios/cierres que la plataforma no puede publicar (sin conexion): la propuesta sigue `approved` y el
        motivo queda en `apply_result` (`publish_status=unsupported`). No es un error: no hay nada que reintentar."""
        now = now or datetime.now(UTC)
        res = await self.session.execute(
            update(ChangeProposal)
            .where(
                ChangeProposal.id == proposal_id,
                ChangeProposal.tenant_id == self.tenant_id,
                ChangeProposal.status.in_(("approved", "error")),
            )
            .values(status="approved", apply_result=result, updated_at=now)
        )
        return res.rowcount == 1

    async def expire_due(self, now: datetime | None = None) -> int:
        """Expira las pendientes vencidas de este tenant. Devuelve cuantas."""
        return await expire_due_proposals(self.session, now, tenant_id=self.tenant_id)

    async def expire_for_conversation(self, conversation_id: uuid.UUID, now: datetime | None = None) -> int:
        """Expira las pendientes de una conversacion de este tenant (p. ej. al borrarla). Devuelve cuantas."""
        now = now or datetime.now(UTC)
        res = await self.session.execute(
            update(ChangeProposal)
            .where(
                ChangeProposal.tenant_id == self.tenant_id,
                ChangeProposal.conversation_id == conversation_id,
                ChangeProposal.status == "pending",
            )
            .values(status="expired", updated_at=now)
            .returning(ChangeProposal.id)
        )
        return len(res.all())

    async def decide(
        self, proposal_id: uuid.UUID, decision: str, decided_by: uuid.UUID, note: str | None, now: datetime | None = None
    ) -> ChangeProposal:
        """Pasa `pending` -> `approved|rejected` de forma atomica. 404 si no es del tenant; 409 si ya no esta
        pendiente (decidida o expirada, incluso si el job aun no la marco: `expires_at` se compara aqui)."""
        if decision not in ("approved", "rejected"):
            raise ValueError(decision)
        now = now or datetime.now(UTC)
        updated = (
            await self.session.execute(
                update(ChangeProposal)
                .where(
                    ChangeProposal.id == proposal_id,
                    ChangeProposal.tenant_id == self.tenant_id,
                    ChangeProposal.status == "pending",
                    ChangeProposal.expires_at > now,
                )
                .values(status=decision, decided_by=decided_by, decided_at=now, decision_note=note, updated_at=now)
                .returning(ChangeProposal.id)
            )
        ).scalar_one_or_none()
        if updated is None:
            await self.get(proposal_id)  # 404 si no es de este tenant
            raise ProposalNotPendingError()
        self.session.expire_all()
        return await self.get(proposal_id)


async def expire_due_proposals(
    session: AsyncSession, now: datetime | None = None, *, tenant_id: uuid.UUID | None = None
) -> int:
    """Marca `expired` las propuestas `pending` con `expires_at` vencido (job de mantenimiento o por tenant)."""
    now = now or datetime.now(UTC)
    stmt = (
        update(ChangeProposal)
        .where(ChangeProposal.status == "pending", ChangeProposal.expires_at <= now)
        .values(status="expired", updated_at=now)
        .returning(ChangeProposal.id)
    )
    if tenant_id is not None:
        stmt = stmt.where(ChangeProposal.tenant_id == tenant_id)
    return len((await session.execute(stmt)).all())
