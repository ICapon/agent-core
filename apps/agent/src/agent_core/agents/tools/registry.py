"""Registro de tools del agente por grupo. Punto de extension C0 (plan Confluence 1933376, seccion 3.1).

Cada grupo se alimenta desde su propio modulo; este archivo solo se edita para sumar UNA linea por grupo
(registro aditivo). `graph.py` arma cada agente especialista con los grupos de `AGENT_TOOL_GROUPS`.

- business:  lectura de negocio via App API (`tools/business.py`, KAN-102).
- memory:    memoria larga (`tools/memory.py`, KAN-105).
- proposals: propuestas con aprobacion humana (`tools/proposals.py`, KAN-107).
- finance:   contabilidad operativa: borradores y movimientos via App API (`tools/finance.py`, KAN-200/202).
- documents: busqueda en documentos subidos con citas (`tools/documents.py`, KAN-322) y listado/resumen de solo lectura
             (KAN-324). La propuesta de movimiento desde un documento vive en `finance` (`tools/document_finance.py`).
- help:      ayuda/meta (`tools/help.py`, KAN-104).
- analytics: analitica: `get_sales_summary` (tools/sales.py, KAN-156; los stubs de `tools/analytics.py` y `tools/catalog.py`
             quedan fuera del registro: el modelo no los ve; referencia para C8).
"""

from typing import TYPE_CHECKING, Literal

from langchain_core.tools import BaseTool

from agent_core.agents.tools.business import make_business_tools
from agent_core.agents.tools.document_finance import make_document_finance_tools
from agent_core.agents.tools.documents import make_document_tools
from agent_core.agents.tools.finance import make_finance_tools
from agent_core.agents.tools.help import make_help_tools
from agent_core.agents.tools.memory import make_memory_tools
from agent_core.agents.tools.proposals import make_proposal_tools
from agent_core.agents.tools.sales import make_sales_tools
from agent_core.services.documents_reader import build_documents_reader
from agent_core.services.finance_client import build_finance_source
from agent_core.services.sales_client import build_sales_source

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

    from agent_core.services.business_client import BusinessClient

ToolGroup = Literal["business", "memory", "proposals", "finance", "finance_read", "help", "analytics", "documents"]
ToolGroups = dict[ToolGroup, list[BaseTool]]

FINANCE_READ_TOOLS = frozenset({"get_finance_summary", "list_pending_payables", "list_finance_entries"})

# Que grupos ve cada agente especialista del grafo.
AGENT_TOOL_GROUPS: dict[str, tuple[ToolGroup, ...]] = {
    "operations": ("business", "memory", "proposals", "finance", "documents", "help"),
    # finance_read: solo lectura de contabilidad (gastos, utilidad, pendientes) para que "cuanto gastamos" no caiga en ventas Uber.
    "analytics": ("analytics", "finance_read", "documents"),
}


def build_tools(
    business_client: "BusinessClient | None" = None,
    *,
    session_factory: "async_sessionmaker[AsyncSession] | None" = None,
) -> ToolGroups:
    """Tools por grupo. Sin `business_client` (sin AGENT_CORE_SERVICE_TOKEN) no hay tools de negocio.
    `session_factory` queda disponible para los grupos que persisten (memoria, propuestas)."""
    reader = build_documents_reader(business_client)  # KAN-324: None hasta integrar con H (flag apagado)
    finance_source = build_finance_source(business_client)
    groups: ToolGroups = {
        "business": make_business_tools(business_client),
        "memory": make_memory_tools(session_factory),  # KAN-105: sin session_factory no hay tools de memoria
        "proposals": make_proposal_tools(business_client, session_factory),  # KAN-107
        "finance": [
            *make_finance_tools(business_client, finance_source),  # KAN-200/202
            *make_document_finance_tools(business_client, finance_source, reader),  # KAN-324: borrador desde documento
        ],
        # KAN-322: search_documents (sin BD no hay); KAN-324: list_documents/get_document_summary (sin lector no hay)
        "documents": make_document_tools(session_factory, reader=reader),
        "help": [],
        "finance_read": [],
        "analytics": make_sales_tools(business_client, build_sales_source(business_client)),  # KAN-156 (stubs retirados, KAN-103)
    }
    groups["finance_read"] = [t for t in groups["finance"] if t.name in FINANCE_READ_TOOLS]
    # KAN-104: la ayuda lista las tools activas del registro (lazy: incluye al propio grupo help).
    groups["help"] = make_help_tools(
        lambda: list({t.name: t for a in AGENT_TOOL_GROUPS for t in tools_for(a, groups)}.values()), session_factory
    )
    return groups


def tools_for(agent: str, groups: ToolGroups) -> list[BaseTool]:
    """Tools del agente `agent` (concatena sus grupos en orden)."""
    return [t for g in AGENT_TOOL_GROUPS[agent] for t in groups.get(g, [])]
