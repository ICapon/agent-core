"""Nodo `route`: clasifica la intencion del turno y elige el agente especialista. Dueno: KAN-100.

Clasificador estructurado (`with_structured_output`) con intent + confianza. Cualquier fallo (modelo sin soporte,
salida invalida, timeout) o confianza baja cae a "operations" (fallback seguro). La llamada va con el tag `nostream`
para que sus tokens no se mezclen con la respuesta que ve el usuario.

Solo hay dos agentes especialistas hoy: `analytics` y `operations`; memory/help/smalltalk siguen en `operations`
(sus tools viven en ese grupo) pero el intent queda en el estado para `recall` y para metricas.
"""

from collections.abc import Awaitable, Callable
from typing import Any, Literal

import structlog
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, Field

from agent_core.agents.nodes import NodeDeps
from agent_core.agents.nodes.recall import last_user_text
from agent_core.agents.prompts import PROMPT_VERSION, ROUTER_SYSTEM
from agent_core.agents.state import AgentState, Intent
from agent_core.core.config import get_settings
from agent_core.core.observability import metrics

log = structlog.get_logger()

AgentName = Literal["operations", "analytics"]
AGENTS: tuple[AgentName, ...] = ("operations", "analytics")
FALLBACK_INTENT: Intent = "operations"
_MAX_CLASSIFIER_CHARS = 2000


class IntentDecision(BaseModel):
    """Salida estructurada del clasificador."""

    intent: Intent = Field(description="Intencion del ultimo mensaje del usuario.")
    confidence: float = Field(ge=0.0, le=1.0, description="Confianza de 0 a 1.")


async def classify_intent(llm: Any, text: str, min_confidence: float | None = None) -> tuple[Intent, str]:
    """Devuelve (intent, motivo). Nunca lanza: ante cualquier problema, ('operations', motivo)."""
    s = get_settings()
    threshold = s.router_min_confidence if min_confidence is None else min_confidence
    if not text:
        return FALLBACK_INTENT, "empty"
    try:
        # Sin streaming: la clasificacion no debe emitir tokens (ni consumir el stream) del turno del usuario.
        if getattr(llm, "disable_streaming", None) is False and hasattr(llm, "model_copy"):
            llm = llm.model_copy(update={"disable_streaming": True})
        runnable = llm.with_structured_output(IntentDecision).with_config({"tags": ["nostream"]})
        decision = await runnable.ainvoke([SystemMessage(ROUTER_SYSTEM), HumanMessage(text[:_MAX_CLASSIFIER_CHARS])])
        if isinstance(decision, dict):
            decision = IntentDecision.model_validate(decision)
        if not isinstance(decision, IntentDecision):
            return FALLBACK_INTENT, "invalid_output"
    except Exception as exc:  # noqa: BLE001 - el clasificador nunca tumba el turno
        return FALLBACK_INTENT, f"error:{type(exc).__name__}"
    if decision.confidence < threshold:
        return FALLBACK_INTENT, "low_confidence"
    return decision.intent, "ok"


def make_route_node(deps: NodeDeps) -> Callable[[AgentState], Awaitable[dict[str, Any]]]:
    async def route(state: AgentState) -> dict[str, Any]:
        if not get_settings().router_classifier_enabled:
            return {"intent": FALLBACK_INTENT}
        intent, reason = await classify_intent(deps.llm, last_user_text(state.get("messages") or []))
        metrics.inc("route_total", intent=intent, reason=reason.split(":")[0])
        log.info("route_classified", intent=intent, reason=reason, prompt_version=PROMPT_VERSION)
        return {"intent": intent}

    return route


def select_agent(state: AgentState) -> AgentName:
    """Agente especialista para la intencion clasificada (operations por defecto)."""
    return "analytics" if state.get("intent") == "analytics" else "operations"
