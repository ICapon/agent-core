"""Puntos de extension del grafo: nodos en agents/nodes, registro de tools por grupo y graph_version."""

from langchain_core.messages import AIMessage, HumanMessage

from agent_core.agents.graph import build_graph
from agent_core.agents.nodes.guard import after_guard
from agent_core.agents.nodes.route import AGENTS, select_agent
from agent_core.agents.state import GRAPH_VERSION, AgentState
from agent_core.agents.tools.registry import AGENT_TOOL_GROUPS, build_tools, tools_for

HELP_TOOLS: set[str] = {"explain_capabilities", "summarize_conversation"}


def _names(tools) -> set[str]:
    return {t.name for t in tools}


def test_registry_groups_and_agents():
    groups = build_tools(None)
    assert set(groups) == {"memory", "proposals", "documents", "help"}
    assert set(AGENT_TOOL_GROUPS) == {"general"} == set(AGENTS)
    # Sin BD ni cliente de negocio solo quedan las tools de ayuda.
    assert _names(tools_for("general", groups)) == HELP_TOOLS


def test_registry_has_no_domain_specific_tools(app):
    groups = build_tools(object(), session_factory=app.state.session_factory)
    names = _names(tools_for("general", groups))
    assert HELP_TOOLS <= names
    assert {"remember_rule", "recall_rules", "search_documents", "propose_facebook_post"} <= names


def test_route_and_guard_defaults():
    for intent in ("general", "memory", "help", "smalltalk", None):
        assert select_agent({"intent": intent} if intent else {}) == "general"
    assert after_guard({}) == "route"


def test_graph_version_in_state():
    assert GRAPH_VERSION == 1
    assert "graph_version" in AgentState.__annotations__
    assert "tenant_id" in AgentState.__annotations__


def test_graph_composes_nodes(fake_llm):
    graph = build_graph(llm=fake_llm)
    assert {"guard", "route", "recall", "general"} <= set(graph.nodes)


async def test_graph_turn_uses_the_general_agent(fake_llm):
    graph = build_graph(llm=fake_llm)
    out = await graph.ainvoke({"messages": [HumanMessage("hola")]})
    assert out["intent"] == "general"
    assert isinstance(out["messages"][-1], AIMessage)
    assert out["messages"][-1].content == "Hola, soy el agente."
