"""Nodos del grafo supervisor (`agents/graph.py`). Cada nodo vive en su modulo y lo edita solo su dueno:

- `guard.py`  (KAN-100): guardrails y limites por turno antes de clasificar; puede cortar el turno.
- `route.py`  (KAN-100): clasificador de intencion -> agente especialista.
- `recall.py` (KAN-105): recuperacion de memoria larga antes del agente.

Cada modulo expone una fabrica `make_<nodo>_node(deps: NodeDeps)`; asi un nodo puede usar el LLM, el cliente de
negocio o la BD sin cambiar la firma de `build_graph` ni editar `graph.py` (que solo cambia el orquestador).
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from langchain_core.language_models import BaseChatModel
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

    from agent_core.services.business_client import BusinessClient


@dataclass(frozen=True)
class NodeDeps:
    """Dependencias que `build_graph` pasa a las fabricas de nodos."""

    llm: "BaseChatModel | Any"
    business_client: "BusinessClient | None" = None
    session_factory: "async_sessionmaker[AsyncSession] | None" = None
