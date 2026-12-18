"""Ganchos post-turno del chat (punto de extension C0, plan Confluence 1933376 seccion 3.1).

`ChatService.stream` los invoca tras guardar el mensaje del asistente de un turno correcto y ANTES del evento
`done` (que sigue siendo el ultimo). Cada gancho puede devolver eventos SSE del contrato (`SSE_EVENT_MODELS`, p. ej.
`ChatTitleEvent`) que se emiten en orden. Un gancho que falla se registra y se ignora: nunca tumba el turno.

Registro aditivo: cada gancho vive en su modulo (p. ej. `services/titles.py` KAN-99, `services/summary.py` KAN-106)
y se suma con UNA linea en `TURN_HOOKS`.
"""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

import structlog
from pydantic import BaseModel

from agent_core.schemas.chat import SSE_EVENT_NAMES
from agent_core.services.summary import summary_hook
from agent_core.services.titles import title_hook

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

    from agent_core.services.chat import Turn

log = structlog.get_logger()


@dataclass(frozen=True)
class TurnContext:
    """Lo que un gancho sabe del turno recien terminado (ya persistido)."""

    turn: Turn
    assistant_message_id: uuid.UUID
    assistant_seq: int
    assistant_text: str
    session_factory: async_sessionmaker[AsyncSession]


TurnHook = Callable[[TurnContext], Awaitable[Sequence[BaseModel] | None]]

TURN_HOOKS: list[TurnHook] = [
    # KAN-99: titulo automatico. KAN-106: resumen rodante. (una linea por gancho)
    title_hook,
    summary_hook,
]


async def run_turn_hooks(
    ctx: TurnContext, hooks: Sequence[TurnHook] | None = None
) -> list[tuple[str, dict[str, Any]]]:
    """Ejecuta los ganchos en orden y devuelve los eventos SSE `(nombre, data)` a emitir antes de `done`."""
    events: list[tuple[str, dict[str, Any]]] = []
    for hook in TURN_HOOKS if hooks is None else hooks:
        name = getattr(hook, "__name__", repr(hook))
        try:
            produced = await hook(ctx) or ()
        except Exception:  # un gancho nunca debe tumbar el turno
            log.exception("turn_hook_failed", hook=name, conversation_id=str(ctx.turn.conversation_id))
            continue
        for model in produced:
            event = SSE_EVENT_NAMES.get(type(model))
            if event is None:
                log.warning("turn_hook_unknown_event", hook=name, model=type(model).__name__)
                continue
            events.append((event, model.model_dump(mode="json")))
    return events
