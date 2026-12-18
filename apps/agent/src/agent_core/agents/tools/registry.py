"""Registro de tools del agente por grupo. Punto de extension (plan Confluence 1933376, seccion 3.1).

Es ADITIVO y extensible: cada grupo se alimenta desde su propio modulo y este archivo solo se edita para sumar UNA linea
por grupo en el dict `factories` de `build_tools` (y, si el agente debe verlo, el nombre en `AGENT_TOOL_GROUPS`). `graph.py` arma cada agente
con los grupos de `AGENT_TOOL_GROUPS`; `tools_for` concatena los grupos de un agente en orden.

Para sumar un grupo nuevo (p. ej. `calendar`):
1. Crea `agents/tools/calendar.py` con `make_calendar_tools(business_client, session_factory) -> list[BaseTool]`.
2. Suma `"calendar"` a `ToolGroup`, una entrada en `factories` y el nombre en `AGENT_TOOL_GROUPS["general"]`
   (o crea otro agente en `AGENT_TOOL_GROUPS` y en `graph.py`/`nodes/route.py`).
3. Si necesita guia en el prompt, anadela en `agents/prompts` y concatenala en `build_system_prompt`.

Grupos actuales:
- memory:    memoria larga (`tools/memory.py`).
- proposals: propuestas con aprobacion humana; las tools las aportan los handlers registrados en `agent_core/proposals`
             (hoy Meta/Facebook) via `tools/proposals.py`.
- documents: busqueda en documentos subidos con citas y listado/resumen de solo lectura (`tools/documents.py`).
- help:      ayuda/meta (`tools/help.py`): lista las tools activas del registro.
"""

from collections.abc import Callable
from typing import TYPE_CHECKING, Literal

from langchain_core.tools import BaseTool

from agent_core.agents.tools.documents import make_document_tools
from agent_core.agents.tools.help import make_help_tools
from agent_core.agents.tools.memory import make_memory_tools
from agent_core.agents.tools.proposals import make_proposal_tools
from agent_core.services.documents_reader import build_documents_reader

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

    from agent_core.services.business_client import BusinessClient

ToolGroup = Literal["memory", "proposals", "documents", "help"]
ToolGroups = dict[ToolGroup, list[BaseTool]]

# Que grupos ve cada agente del grafo.
AGENT_TOOL_GROUPS: dict[str, tuple[ToolGroup, ...]] = {
    "general": ("memory", "proposals", "documents", "help"),
}


def build_tools(
    business_client: "BusinessClient | None" = None,
    *,
    session_factory: "async_sessionmaker[AsyncSession] | None" = None,
) -> ToolGroups:
    """Tools por grupo. Sin `business_client` (sin AGENT_CORE_SERVICE_TOKEN) no hay tools que usen la App API.
    `session_factory` queda disponible para los grupos que persisten (memoria, propuestas, documentos)."""
    reader = build_documents_reader(business_client)  # None sin cliente de negocio
    factories: dict[ToolGroup, Callable[[], list[BaseTool]]] = {
        "memory": lambda: make_memory_tools(session_factory),  # sin session_factory no hay tools de memoria
        "proposals": lambda: make_proposal_tools(business_client, session_factory),
        "documents": lambda: make_document_tools(session_factory, reader=reader),
    }
    groups: ToolGroups = {name: make() for name, make in factories.items()}
    groups["help"] = []
    # La ayuda lista las tools activas del registro (lazy: incluye al propio grupo help).
    groups["help"] = make_help_tools(
        lambda: list({t.name: t for a in AGENT_TOOL_GROUPS for t in tools_for(a, groups)}.values()), session_factory
    )
    return groups


def tools_for(agent: str, groups: ToolGroups) -> list[BaseTool]:
    """Tools del agente `agent` (concatena sus grupos en orden)."""
    return [t for g in AGENT_TOOL_GROUPS[agent] for t in groups.get(g, [])]
