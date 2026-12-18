"""Compatibilidad de checkpoints con la version del grafo (KAN-110, plan Confluence 2228237 D4).

Cada turno escribe `graph_version` (GRAPH_VERSION) en el estado. Al reanudar una conversacion se compara con la del
checkpoint existente:

- Sin checkpoint (conversacion nueva o checkpoint podado/borrado): nada que hacer.
- Checkpoint sin `graph_version` (anterior a esta tarea): se trata como version `LEGACY_GRAPH_VERSION` (1).
- Misma version: se reanuda normal.
- Version distinta (incompatible): NO se reanuda el estado antiguo (un `interrupt()` o unos canales de otra forma de
  grafo podrian fallar o corromper el hilo). Se hace, en este orden y sin tocar `messages`:
    1. las propuestas `pending` de esa conversacion pasan a `expired` con una nota (no se puede reanudar su
       interrupt; el usuario debe pedirlas de nuevo),
    2. se borran los checkpoints del hilo,
    3. el turno arranca con un hilo limpio sembrado desde `messages` (ultimos `context_max_messages` en texto).
  El usuario recibe un aviso en el propio turno solo si habia propuestas pendientes invalidadas.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import structlog
from langchain_core.messages import AIMessage, AnyMessage, HumanMessage
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.agents.state import GRAPH_VERSION
from agent_core.core.security import Principal
from agent_core.db.maintenance import delete_thread_checkpoints
from agent_core.repositories.conversations import ConversationRepository

log = structlog.get_logger()

LEGACY_GRAPH_VERSION = 1

INCOMPATIBLE_NOTE = "La conversacion se reinicio por una actualizacion del agente"
INCOMPATIBLE_NOTICE = (
    "Nota: el agente se actualizo y las propuestas de cambio que estaban pendientes en esta conversacion ya no se "
    "pueden aprobar; vuelve a pedirlas."
)


@dataclass
class CompatResult:
    reset: bool = False
    seed: list[AnyMessage] = field(default_factory=list)
    expired_proposals: int = 0


def is_compatible(stored: Any) -> bool:
    version = LEGACY_GRAPH_VERSION if stored is None else stored
    return version == GRAPH_VERSION


async def check_thread_compat(
    graph: Any,
    session_factory: async_sessionmaker[AsyncSession],
    principal: Principal,
    conversation_id: uuid.UUID,
    before_seq: int,
    history_limit: int,
    now: datetime | None = None,
) -> CompatResult:
    """Detecta un checkpoint de otra version y, si lo es, lo reinicia de forma segura (ver docstring del modulo)."""
    config = {"configurable": {"thread_id": str(conversation_id)}}
    state = await graph.aget_state(config)
    values = getattr(state, "values", None) or {}
    if not values or is_compatible(values.get("graph_version")):
        return CompatResult()
    log.warning(
        "graph_version_mismatch",
        conversation_id=str(conversation_id),
        stored=values.get("graph_version"),
        current=GRAPH_VERSION,
    )
    async with session_factory() as session, session.begin():
        repo = ConversationRepository(session, principal)
        await repo.get(conversation_id)  # pertenencia (tenant/usuario) antes de tocar nada
        expired = await session.execute(
            text(
                "UPDATE agent.change_proposals SET status = 'expired', decision_note = :note, updated_at = :now "
                "WHERE tenant_id = :t AND conversation_id = :c AND status = 'pending'"
            ),
            {"t": principal.tenant_id, "c": conversation_id, "note": INCOMPATIBLE_NOTE, "now": now or datetime.now(UTC)},
        )
        await delete_thread_checkpoints(session, conversation_id)
        rows = await repo.list_messages(conversation_id, before_seq=before_seq, limit=history_limit)
    seed: list[AnyMessage] = []
    for m in reversed(rows[:history_limit]):  # `list_messages` devuelve limit + 1, mas nuevos primero
        if m.status != "complete" or m.role not in ("user", "assistant"):
            continue
        body = "".join(p.get("text", "") for p in m.content if isinstance(p, dict) and p.get("type") == "text")
        if body:
            seed.append(HumanMessage(body) if m.role == "user" else AIMessage(body))
    return CompatResult(True, seed, expired.rowcount or 0)
