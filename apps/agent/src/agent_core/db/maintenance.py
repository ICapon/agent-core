"""Mantenimiento de datos del esquema `agent`: limpieza de checkpoints y borrado por tenant.

Los checkpoints son el estado interno de LangGraph (thread_id = conversation_id). Los mensajes visibles
viven en `messages` y NUNCA se tocan en la limpieza por antiguedad.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

CHECKPOINT_TABLES = ("checkpoint_writes", "checkpoint_blobs", "checkpoints")


async def _delete_threads(session: AsyncSession, thread_ids: list[str]) -> int:
    """Borra todos los checkpoints de los hilos dados. Devuelve cuantos hilos tenian checkpoints."""
    if not thread_ids:
        return 0
    n = (
        await session.execute(
            text("SELECT count(DISTINCT thread_id) FROM agent.checkpoints WHERE thread_id = ANY(:ids)"),
            {"ids": thread_ids},
        )
    ).scalar_one()
    for table in CHECKPOINT_TABLES:
        await session.execute(text(f"DELETE FROM agent.{table} WHERE thread_id = ANY(:ids)"), {"ids": thread_ids})
    return int(n)


# Hilos con un `interrupt()` pendiente: propuesta `pending` y no vencida de esa conversacion (thread_id = conversation_id).
# Su checkpoint es lo que reanuda la aprobacion, asi que NUNCA se poda ni se borra mientras siga vigente.
_PENDING_THREADS_SQL = (
    "SELECT conversation_id::text FROM agent.change_proposals "
    "WHERE status = 'pending' AND expires_at > :now AND conversation_id IS NOT NULL"
)


async def delete_thread_checkpoints(session: AsyncSession, conversation_id: uuid.UUID) -> int:
    """Borra todos los checkpoints de UNA conversacion (hilo). Devuelve 1 si tenia checkpoints, 0 si no."""
    return await _delete_threads(session, [str(conversation_id)])


async def cleanup_old_checkpoints(session: AsyncSession, older_than_days: int, now: datetime | None = None) -> int:
    """Mantenimiento de checkpoints (KAN-110, plan 2228237 D5 / A3). Devuelve el numero de hilos tocados.

    1. Huerfanos: hilos cuya conversacion ya no existe o esta borrada logicamente se borran enteros, salvo que tengan
       una propuesta pending vigente; las propuestas pending de una conversacion borrada pasan a `expired` (no hay
       hilo que reanudar) y su checkpoint se borra en la misma pasada.
    2. TTL: de los demas hilos se podan los checkpoints con `ts` anterior al corte CONSERVANDO el ultimo de cada
       (thread, namespace) y sin tocar los hilos con interrupt pendiente. Despues se borran los blobs que ningun
       checkpoint restante referencia y los writes de checkpoints desaparecidos.
    `messages` y `conversations` no se tocan (D2: manda `messages`; el checkpoint es reconstruible).
    """
    now = now or datetime.now(UTC)
    cutoff = now - timedelta(days=older_than_days)
    # 1. conversaciones borradas: sus propuestas pending ya no se pueden reanudar.
    await session.execute(
        text(
            "UPDATE agent.change_proposals p SET status = 'expired', updated_at = :now, "
            "decision_note = 'La conversacion fue eliminada' "
            "WHERE p.status = 'pending' AND p.conversation_id IS NOT NULL AND NOT EXISTS ("
            "SELECT 1 FROM agent.conversations c WHERE c.id = p.conversation_id AND c.deleted_at IS NULL)"
        ),
        {"now": now},
    )
    orphans = [
        r[0]
        for r in await session.execute(
            text(
                "SELECT DISTINCT k.thread_id FROM agent.checkpoints k WHERE NOT EXISTS ("
                "SELECT 1 FROM agent.conversations c WHERE c.id::text = k.thread_id AND c.deleted_at IS NULL) "
                f"AND k.thread_id NOT IN ({_PENDING_THREADS_SQL})"
            ),
            {"now": now},
        )
    ]
    touched = await _delete_threads(session, orphans)
    # 2. TTL: poda de intermedios viejos conservando el ultimo y los hilos con interrupt pendiente.
    pruned = [
        r[0]
        for r in await session.execute(
            text(
                "DELETE FROM agent.checkpoints k WHERE (k.checkpoint->>'ts')::timestamptz < :cutoff "
                f"AND k.thread_id NOT IN ({_PENDING_THREADS_SQL}) "
                "AND k.checkpoint_id < (SELECT max(m.checkpoint_id) FROM agent.checkpoints m "
                "WHERE m.thread_id = k.thread_id AND m.checkpoint_ns = k.checkpoint_ns) "
                "RETURNING k.thread_id"
            ),
            {"cutoff": cutoff, "now": now},
        )
    ]
    threads = sorted(set(pruned))
    if threads:
        await session.execute(
            text(
                "DELETE FROM agent.checkpoint_writes w WHERE w.thread_id = ANY(:ids) AND NOT EXISTS ("
                "SELECT 1 FROM agent.checkpoints k WHERE k.thread_id = w.thread_id "
                "AND k.checkpoint_ns = w.checkpoint_ns AND k.checkpoint_id = w.checkpoint_id)"
            ),
            {"ids": threads},
        )
        await session.execute(
            text(
                "DELETE FROM agent.checkpoint_blobs b WHERE b.thread_id = ANY(:ids) AND NOT EXISTS ("
                "SELECT 1 FROM agent.checkpoints k WHERE k.thread_id = b.thread_id "
                "AND k.checkpoint_ns = b.checkpoint_ns AND k.checkpoint->'channel_versions'->>b.channel = b.version)"
            ),
            {"ids": threads},
        )
    # Locks vencidos (turnos que murieron sin liberar): solo higiene, `acquire` ya los reutiliza.
    await session.execute(text("DELETE FROM agent.conversation_locks WHERE expires_at <= :now"), {"now": now})
    return touched + len(threads)


async def expire_proposals(session: AsyncSession, now: datetime | None = None) -> int:
    """Job de expiracion (KAN-107): las propuestas `pending` con `expires_at` vencido pasan a `expired` (en todos
    los tenants). Se llama dentro de una transaccion del llamador. Devuelve cuantas expiro."""
    from agent_core.repositories.proposals import (
        expire_due_proposals,  # import tardio: evita ciclos db <-> repositories
    )

    return await expire_due_proposals(session, now)


@dataclass(frozen=True)
class TenantDeletion:
    conversations: int
    messages: int
    checkpoint_threads: int
    proposals: int = 0
    memories: int = 0
    document_chunks: int = 0


async def _delete_tenant_owned(
    session: AsyncSession, tenant_id: uuid.UUID, user_id: uuid.UUID | None, conv_ids: list[uuid.UUID]
) -> tuple[int, int, int]:
    """Propuestas, memorias y chunks de documentos del tenant. Borrado de tenant completo: todas. Borrado de un usuario: solo las propuestas
    de sus conversaciones (las memorias y los documentos son del negocio, no del usuario, y se conservan)."""
    if user_id is None:
        p = await session.execute(text("DELETE FROM agent.change_proposals WHERE tenant_id = :t"), {"t": tenant_id})
        m = await session.execute(text("DELETE FROM agent.memories WHERE tenant_id = :t"), {"t": tenant_id})
        d = await session.execute(text("DELETE FROM agent.document_chunks WHERE tenant_id = :t"), {"t": tenant_id})  # KAN-321
        await session.execute(text("DELETE FROM agent.document_usage_daily WHERE tenant_id = :t"), {"t": tenant_id})  # KAN-324
        return p.rowcount or 0, m.rowcount or 0, d.rowcount or 0
    if not conv_ids:
        return 0, 0, 0
    p = await session.execute(
        text("DELETE FROM agent.change_proposals WHERE tenant_id = :t AND conversation_id = ANY(:ids)"),
        {"t": tenant_id, "ids": conv_ids},
    )
    return p.rowcount or 0, 0, 0


async def delete_tenant_data(
    session: AsyncSession, tenant_id: uuid.UUID, user_id: uuid.UUID | None = None
) -> TenantDeletion:
    """Borra conversations, messages (cascade) y checkpoints del tenant (opcionalmente solo de un usuario)."""
    where = "tenant_id = :t" + (" AND user_id = :u" if user_id else "")
    params: dict = {"t": tenant_id, **({"u": user_id} if user_id else {})}
    conv_ids = [r[0] for r in await session.execute(text(f"SELECT id FROM agent.conversations WHERE {where}"), params)]
    if not conv_ids:
        proposals, memories, chunks = await _delete_tenant_owned(session, tenant_id, user_id, [])
        return TenantDeletion(0, 0, 0, proposals, memories, chunks)
    msgs = (
        await session.execute(
            text("SELECT count(*) FROM agent.messages WHERE conversation_id = ANY(:ids)"), {"ids": conv_ids}
        )
    ).scalar_one()
    threads = await _delete_threads(session, [str(i) for i in conv_ids])
    proposals, memories, chunks = await _delete_tenant_owned(session, tenant_id, user_id, conv_ids)
    await session.execute(text("DELETE FROM agent.conversations WHERE id = ANY(:ids)"), {"ids": conv_ids})  # locks: CASCADE
    return TenantDeletion(len(conv_ids), int(msgs), threads, proposals, memories, chunks)
