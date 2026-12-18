"""Grafo: guard -> route (intencion) -> recall (memoria) -> agente `general` (ReAct con todos los grupos de tools) -> fin.

Puntos de extension: los nodos viven en `agents/nodes/` y las tools en `agents/tools/registry.py` (registro aditivo de
grupos). Este archivo solo compone; los cambios estructurales (nuevos agentes) los hace el orquestador.
"""

from langgraph.graph import END, START, StateGraph
from langgraph.prebuilt import create_react_agent

from agent_core.agents.context import make_context_hook
from agent_core.agents.llm import get_llm
from agent_core.agents.nodes import NodeDeps
from agent_core.agents.nodes.guard import GUARD_PATHS, after_guard, make_guard_node
from agent_core.agents.nodes.recall import MemoryAgentState, make_memory_prompt, make_recall_node
from agent_core.agents.nodes.route import AGENTS, make_route_node, select_agent
from agent_core.agents.prompts import build_system_prompt
from agent_core.agents.state import AgentState
from agent_core.agents.tools.registry import build_tools, tools_for
from agent_core.core.config import get_settings


def build_graph(
    checkpointer=None,
    llm=None,
    max_context_messages: int | None = None,
    business_client=None,
    session_factory=None,
):
    """`llm` permite inyectar un modelo falso en tests; por defecto se usa el proveedor configurado.
    `business_client` (BusinessClient) habilita las tools de negocio; en tests se pasa un fake.
    `session_factory` queda disponible para nodos y tools que persisten (memoria, propuestas)."""
    llm = llm or get_llm()
    deps = NodeDeps(llm=llm, business_client=business_client, session_factory=session_factory)
    # El estado conserva todo el historial; el LLM solo ve los ultimos N mensajes (ver agents/context.py).
    hook = make_context_hook(max_context_messages or get_settings().context_max_messages)
    tools = build_tools(business_client, session_factory=session_factory)
    prompt = make_memory_prompt(build_system_prompt(get_settings().agent_persona))  # sistema + reglas recuperadas
    general = create_react_agent(
        llm, tools_for("general", tools), prompt=prompt, state_schema=MemoryAgentState, pre_model_hook=hook
    )

    g = StateGraph(AgentState)
    g.add_node("guard", make_guard_node(deps))
    g.add_node("route", make_route_node(deps))
    g.add_node("recall", make_recall_node(deps))
    g.add_node("general", general)
    g.add_edge(START, "guard")
    g.add_conditional_edges("guard", after_guard, GUARD_PATHS)
    g.add_edge("route", "recall")
    g.add_conditional_edges("recall", select_agent, list(AGENTS))
    g.add_edge("general", END)
    return g.compile(checkpointer=checkpointer)
