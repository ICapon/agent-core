"""Puntos de extension del grafo (C0): nodos en agents/nodes, registro de tools por grupo y graph_version.
Comportamiento heredado: route siempre elige "operations" y cada agente ve las mismas tools que antes."""

from langchain_core.messages import AIMessage, HumanMessage

from agent_core.agents.graph import build_graph
from agent_core.agents.nodes.guard import after_guard
from agent_core.agents.nodes.route import select_agent
from agent_core.agents.state import GRAPH_VERSION, AgentState
from agent_core.agents.tools.registry import AGENT_TOOL_GROUPS, build_tools, tools_for

# Las tools de memoria (KAN-105) solo existen con session_factory: ver tests/test_memory_tools.py.
# KAN-103: los stubs NotImplementedError (catalog/analytics) ya no se registran: sin client no hay tools activas.
LEGACY_OPERATIONS: set[str] = {"explain_capabilities", "summarize_conversation"}  # grupo help (KAN-104)
RETIRED_STUBS = {
    "propose_price_change",
    "propose_pause",
    "propose_holiday_hours",
    "sales_summary",
    "platform_profitability",
}
BUSINESS = {
    "list_clients", "list_restaurants", "get_restaurant", "get_branch", "list_platform_connections", "get_current_context",
    "get_menu", "search_products",
}


def _names(tools) -> set[str]:
    return {t.name for t in tools}


def test_registry_groups_and_agents():
    groups = build_tools(None)
    assert set(groups) == {"business", "memory", "proposals", "finance", "finance_read", "help", "analytics", "documents"}
    assert set(AGENT_TOOL_GROUPS) == {"operations", "analytics"}
    assert _names(tools_for("operations", groups)) == LEGACY_OPERATIONS
    assert _names(tools_for("analytics", groups)) == set()


def test_stubs_are_not_visible_to_the_model():
    groups = build_tools(object())
    names = _names(tools_for("operations", groups)) | _names(tools_for("analytics", groups))
    assert not names & RETIRED_STUBS


def test_registry_business_tools_need_client():
    groups = build_tools(object())  # las fabricas no llaman al cliente al construir las tools
    assert _names(tools_for("operations", groups)) == LEGACY_OPERATIONS | BUSINESS


def test_route_and_guard_defaults():
    assert select_agent({"intent": "analytics"}) == "analytics"
    assert select_agent({"intent": "memory"}) == "operations"
    assert select_agent({}) == "operations"
    assert after_guard({}) == "route"


def test_graph_version_in_state():
    assert GRAPH_VERSION == 1
    assert "graph_version" in AgentState.__annotations__


def test_graph_composes_nodes(fake_llm):
    graph = build_graph(llm=fake_llm)
    assert {"guard", "route", "recall", "operations", "analytics"} <= set(graph.nodes)


async def test_graph_turn_keeps_legacy_behavior(fake_llm):
    graph = build_graph(llm=fake_llm)
    out = await graph.ainvoke({"messages": [HumanMessage("hola")]})
    assert out["intent"] == "operations"
    assert isinstance(out["messages"][-1], AIMessage)
    assert out["messages"][-1].content == "Hola, soy el agente."


def test_analytics_agent_can_read_registered_expenses():
    """'Cuanto gastamos esta semana' must not be answerable only with Uber sales: analytics also reads finance."""

    class HttpLike:
        _api = object()

    names = _names(tools_for("analytics", build_tools(HttpLike())))
    assert {"get_finance_summary", "list_pending_payables", "list_finance_entries"} <= names
    assert not names & {"propose_finance_entries", "confirm_finance_draft", "void_finance_entry"}
