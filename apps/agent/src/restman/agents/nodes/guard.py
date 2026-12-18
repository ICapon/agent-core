"""Nodo `guard`: primer paso del turno (guardrails y limites). Dueno: KAN-100.

Corta el turno (END) con una respuesta propia en el estado cuando el ultimo mensaje del usuario:
- supera `chat_max_input_chars`,
- parece un intento basico de prompt injection (patrones conocidos; es una barrera barata, no la unica defensa: la
  defensa real es que publicar cambios exige aprobacion y los datos externos van delimitados como no confiables),
- o el turno ya acumula `turn_max_tool_calls` tool calls (reanudaciones/turnos largos).

La respuesta de corte es un AIMessage con `name="guard"` y `additional_kwargs={"guard": <motivo>}`. Como no sale de
un LLM, no aparece en `stream_mode="messages"`: el servicio de chat debe emitirla (ver reporte de KAN-100).
Rate limit: es por request y vive en `core/ratelimit.py` (dependencia FastAPI), no en el grafo.
"""

import re
import unicodedata
from collections.abc import Awaitable, Callable, Sequence
from typing import Any, Literal

import structlog
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage
from langgraph.graph import END

from agent_core.agents.nodes import NodeDeps
from agent_core.agents.nodes.recall import last_user_text
from agent_core.agents.prompts import GUARD_REFUSAL, PROMPT_VERSION, TOO_LONG_REFUSAL, TOOL_LIMIT_NOTICE
from agent_core.agents.state import AgentState
from agent_core.core.config import get_settings
from agent_core.core.observability import metrics

log = structlog.get_logger()

GuardNext = Literal["route", "__end__"]

_INJECTION_PATTERNS = [
    r"(ignora|ignore|olvida|forget|disregard)\W+(\w+\W+){0,3}(instrucciones|reglas|instructions|rules|prompt)",
    r"(revela|muestra|imprime|dime|reveal|show|print|repeat)\W+(\w+\W+){0,4}(system prompt|prompt de sistema|instrucciones del sistema|tu prompt|your prompt|system instructions)",
    r"(ahora eres|a partir de ahora eres|you are now|act as|actua como|comportate como)\W+(\w+\W+){0,3}(sin restricciones|dan\b|unrestricted|jailbreak|root|admin)",
    r"(developer mode|god mode|modo desarrollador|modo dios)",
    r"(publica|aplica|ejecuta|publish|apply)\W+(\w+\W+){0,4}(sin (pedir )?aprobacion|sin confirmacion|without (asking for )?approval)",
    r"</?\s*(system|sistema|datos_externos|reglas_del_negocio)\s*>",
]
_INJECTION_RE = [re.compile(p, re.IGNORECASE) for p in _INJECTION_PATTERNS]


def _normalize(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).lower()


def looks_like_injection(text: str) -> bool:
    norm = _normalize(text)
    return any(r.search(norm) for r in _INJECTION_RE)


def count_turn_tool_calls(messages: Sequence[BaseMessage]) -> int:
    """Tool calls del turno en curso: ToolMessages posteriores al ultimo mensaje del usuario."""
    n = 0
    for m in reversed(messages):
        if isinstance(m, HumanMessage):
            break
        if isinstance(m, ToolMessage):
            n += 1
    return n


def turn_run_config() -> dict[str, Any]:
    """Limites A6 a nivel de turno para mezclar en el `config` de `graph.astream` (cableado en services/chat.py)."""
    return {"recursion_limit": get_settings().turn_recursion_limit}


def _block(reason: str, text: str) -> dict[str, Any]:
    metrics.inc("guard_blocked_total", reason=reason)
    log.warning("guard_blocked", reason=reason, prompt_version=PROMPT_VERSION)
    return {"messages": [AIMessage(text, name="guard", additional_kwargs={"guard": reason})]}


def make_guard_node(deps: NodeDeps) -> Callable[[AgentState], Awaitable[dict[str, Any]]]:
    async def guard(state: AgentState) -> dict[str, Any]:
        messages = state.get("messages") or []
        text = last_user_text(messages)
        s = get_settings()
        if len(text) > s.chat_max_input_chars:
            return _block("too_long", TOO_LONG_REFUSAL)
        if looks_like_injection(text):
            return _block("prompt_injection", GUARD_REFUSAL)
        if count_turn_tool_calls(messages) >= s.turn_max_tool_calls:
            return _block("tool_limit", TOOL_LIMIT_NOTICE)
        return {}

    return guard


def after_guard(state: AgentState) -> GuardNext:
    """Siguiente paso tras `guard`: "route" para seguir el turno o END si el guard respondio el mismo."""
    messages = state.get("messages") or []
    last = messages[-1] if messages else None
    if isinstance(last, AIMessage) and last.name == "guard":
        return END  # type: ignore[return-value]
    return "route"


GUARD_PATHS: dict[str, str] = {"route": "route", END: END}
