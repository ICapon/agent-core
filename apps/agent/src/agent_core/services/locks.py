"""Lock por conversacion (KAN-110, plan Confluence 2228237 riesgo de concurrencia): un turno a la vez por hilo.

Decision: fila con TTL en `agent.conversation_locks` (migracion 0007) en lugar de advisory lock de Postgres. Un
advisory de sesion obliga a retener una conexion del pool durante todo el turno (limita la concurrencia al tamano del
pool) y se filtraria si el generador SSE nunca llega a iniciarse (cliente que corta antes del primer byte); la fila
con `expires_at` no retiene conexiones y se recupera sola tras una caida o un stream que nunca arranco.

- `acquire` es atomico (`INSERT ... ON CONFLICT DO UPDATE ... WHERE expires_at <= ahora`): de dos peticiones
  simultaneas solo una obtiene la fila; la otra recibe 409 (`ConversationBusyError`).
- `release` solo borra si el `owner` coincide (un turno con el lock ya vencido y retomado por otro no lo pisa).
- El TTL (`conversation_lock_ttl_seconds`) debe ser mayor que la duracion maxima de un turno.
- El reloj se inyecta (`now`) para tests sin sleeps.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from agent_core.services.errors import ConflictError


class ConversationBusyError(ConflictError):
    """409: ya hay un turno en curso en la conversacion. Codigo documentado: `conversation_busy`."""

    code = "conversation_busy"
    detail = "La conversacion tiene un turno en curso; espera a que termine e intenta de nuevo"


async def acquire_conversation_lock(
    session: AsyncSession,
    conversation_id: uuid.UUID,
    tenant_id: uuid.UUID,
    ttl_seconds: int,
    now: datetime | None = None,
) -> uuid.UUID:
    """Toma el lock y devuelve el `owner` (token para liberarlo). Lanza ConversationBusyError si esta tomado."""
    now = now or datetime.now(UTC)
    owner = uuid.uuid4()
    row = (
        await session.execute(
            text(
                "INSERT INTO agent.conversation_locks (conversation_id, tenant_id, owner, expires_at) "
                "VALUES (:c, :t, :o, :exp) "
                "ON CONFLICT (conversation_id) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at "
                "WHERE agent.conversation_locks.expires_at <= :now AND agent.conversation_locks.tenant_id = :t "
                "RETURNING owner"
            ),
            {"c": conversation_id, "t": tenant_id, "o": owner, "exp": now + timedelta(seconds=ttl_seconds), "now": now},
        )
    ).first()
    if row is None:
        raise ConversationBusyError()
    return owner


async def release_conversation_lock(session: AsyncSession, conversation_id: uuid.UUID, owner: uuid.UUID) -> bool:
    """Libera el lock si sigue siendo nuestro. Devuelve si borro algo."""
    res = await session.execute(
        text("DELETE FROM agent.conversation_locks WHERE conversation_id = :c AND owner = :o"),
        {"c": conversation_id, "o": owner},
    )
    return (res.rowcount or 0) > 0
