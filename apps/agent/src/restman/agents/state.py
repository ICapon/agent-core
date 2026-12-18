import uuid
from typing import Annotated, Any, Literal

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages
from typing_extensions import TypedDict

# Intenciones del clasificador de `route` (plan Confluence 2555905, seccion 5); fallback "operations".
Intent = Literal["operations", "analytics", "memory", "help", "smalltalk"]

# Version de la forma del estado/grafo. Se sube ante un cambio incompatible con los checkpoints existentes; el
# servicio detecta la version antigua y abre un thread nuevo sembrado desde `messages` (KAN-110, plan 2228237 D4).
GRAPH_VERSION = 1


class AgentState(TypedDict, total=False):
    messages: Annotated[list[AnyMessage], add_messages]
    restaurant_id: uuid.UUID
    user_id: uuid.UUID
    intent: Intent
    proposal_id: uuid.UUID | None  # cambio pendiente de aprobación
    graph_version: int  # GRAPH_VERSION con la que se escribio el checkpoint
    memory_rules: list[dict[str, Any]]  # reglas recuperadas por el nodo `recall` (KAN-105)
