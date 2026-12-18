"""Tools de ayuda/meta del agente. Dueno: KAN-104. Catalogo: Confluence 2555935 (T-T7).

- `explain_capabilities`: lista SOLO las tools activas realmente registradas (la lista sale del registro, no esta
  escrita a mano) y lo que el agente aun no puede hacer (bloqueado hasta tener datos/integraciones).
- `summarize_conversation`: resume la conversacion actual. Usa `conversations.summary` (resumen rodante, KAN-106) si
  existe y hay BD; si no, resume de forma determinista y acotada los ultimos mensajes del historial del turno.

Alcance: tenant/usuario/conversacion salen SIEMPRE de la config del turno (`configurable`), nunca de argumentos del
modelo.
"""

import uuid
from collections.abc import Callable, Sequence
from typing import Annotated, Any

import structlog
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import BaseTool, tool
from langgraph.prebuilt import InjectedState
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.agents.tools.memory import turn_scope
from agent_core.db.models import Conversation

log = structlog.get_logger()

SUMMARY_MAX_MESSAGES = 12
SUMMARY_MAX_LINE_CHARS = 240
SUMMARY_MAX_CHARS = 2400
DESCRIPTION_MAX_CHARS = 160

# Lo que el agente aun NO puede hacer (Confluence 2555935, seccion B: bloqueado por datos/integraciones).
NOT_YET_AVAILABLE: tuple[str, ...] = (
    "Crear o editar productos y menus: el menu vive en la plataforma (Uber Eats) y aqui solo se consulta una copia sincronizada.",
    "Analitica de ventas y rentabilidad por plataforma (requiere ingestion de ordenes).",
    "Cambios de precio y pausas en Rappi o DiDi Food: hoy solo Uber Eats tiene integracion de escritura (y siempre con aprobacion humana).",
)


def _short_description(t: BaseTool) -> str:
    text = " ".join((t.description or "").split())
    first = text.split(". ")[0].rstrip(".")
    return first[:DESCRIPTION_MAX_CHARS]


def _text(msg: BaseMessage) -> str:
    content = msg.content
    if isinstance(content, list):
        content = " ".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
    return " ".join(str(content).split())


def summarize_messages(messages: Sequence[BaseMessage]) -> str:
    """Resumen determinista y acotado: ultimos turnos usuario/agente (sin tool calls), truncados."""
    lines: list[str] = []
    for msg in messages:
        if isinstance(msg, HumanMessage):
            who = "Usuario"
        elif isinstance(msg, AIMessage):
            who = "Agente"
        else:
            continue
        text = _text(msg)
        if text:
            lines.append(f"{who}: {text[:SUMMARY_MAX_LINE_CHARS]}")
    out = "\n".join(lines[-SUMMARY_MAX_MESSAGES:])
    return out[-SUMMARY_MAX_CHARS:]


def make_help_tools(
    active_tools: Callable[[], Sequence[BaseTool]],
    session_factory: async_sessionmaker[AsyncSession] | None = None,
) -> list[BaseTool]:
    """`active_tools` devuelve las tools registradas en el momento de la llamada (lazy: incluye al propio grupo)."""

    async def stored_summary(config: RunnableConfig) -> str | None:
        scope = turn_scope(config)
        raw = ((config or {}).get("configurable") or {}).get("thread_id")
        if session_factory is None or scope is None or not raw:
            return None
        try:
            conversation_id = uuid.UUID(str(raw))
            async with session_factory() as session:
                value = await session.scalar(
                    select(Conversation.summary).where(
                        Conversation.id == conversation_id,
                        Conversation.tenant_id == scope.tenant_id,
                        Conversation.user_id == scope.user_id,
                    )
                )
        except Exception:  # el resumen guardado es opcional: ante cualquier fallo se resume el historial
            log.warning("help.stored_summary_failed", exc_info=True)
            return None
        return value.strip() if value and value.strip() else None

    @tool
    async def explain_capabilities() -> dict[str, Any]:
        """Explica que puede hacer este agente hoy (tools activas) y que aun no puede. Usala cuando el usuario
        pregunte que haces, en que puedes ayudar o si puedes hacer algo concreto."""
        seen: dict[str, str] = {}
        for t in active_tools():
            seen.setdefault(t.name, _short_description(t))
        return {
            "available": [{"name": n, "description": d} for n, d in sorted(seen.items())],
            "not_yet_available": list(NOT_YET_AVAILABLE),
        }

    @tool
    async def summarize_conversation(
        config: RunnableConfig,
        messages: Annotated[list[BaseMessage], InjectedState("messages")],
    ) -> dict[str, Any]:
        """Resume la conversacion actual. Usala cuando el usuario pida un resumen de lo hablado hasta ahora."""
        stored = await stored_summary(config)
        if stored:
            return {"source": "stored_summary", "summary": stored[:SUMMARY_MAX_CHARS]}
        summary = summarize_messages(messages)
        if not summary:
            return {"source": "history", "summary": "", "note": "Aun no hay mensajes que resumir."}
        return {"source": "history", "summary": summary}

    return [explain_capabilities, summarize_conversation]
