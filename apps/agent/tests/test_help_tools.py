"""KAN-104: tools de ayuda (explain_capabilities, summarize_conversation). Sin red: LLM guionado."""

import uuid
from typing import Any

import pytest
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langgraph.prebuilt import create_react_agent
from pydantic import ConfigDict, Field

from agent_core.agents.tools.help import SUMMARY_MAX_CHARS, make_help_tools
from agent_core.agents.tools.registry import build_tools, tools_for
from agent_core.db.models import Conversation


class Scripted(BaseChatModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    script: list[AIMessage] = Field(default_factory=list)

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Any, **kwargs: Any) -> "Scripted":
        return self

    def _generate(self, messages: list[BaseMessage], stop=None, run_manager=None, **kwargs: Any) -> ChatResult:
        msg = self.script.pop(0) if self.script else AIMessage(content="listo")
        return ChatResult(generations=[ChatGeneration(message=msg)])


def call(name: str) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": {}, "id": f"c_{uuid.uuid4().hex[:6]}"}])


def by_name(tools, name):
    return next(t for t in tools if t.name == name)


def test_help_group_registered_for_operations_only():
    groups = build_tools(None)
    assert {t.name for t in groups["help"]} == {"explain_capabilities", "summarize_conversation"}
    assert {t.name for t in tools_for("operations", groups)} >= {"explain_capabilities", "summarize_conversation"}
    assert not {t.name for t in tools_for("analytics", groups)}


async def test_explain_capabilities_lists_only_registered_tools():
    groups = build_tools(object())  # con client: tools de negocio activas
    out = await by_name(groups["help"], "explain_capabilities").ainvoke({})
    names = {t["name"] for t in out["available"]}
    registered = {t.name for t in tools_for("operations", groups)}
    assert names == registered
    assert {"list_restaurants", "explain_capabilities"} <= names
    assert all(t["description"] for t in out["available"])
    # stubs retirados: ni listados como disponibles
    assert not names & {"propose_price_change", "propose_pause", "sales_summary"}
    assert out["not_yet_available"]
    # precios y pausas ya existen (con aprobacion): no se anuncian como no disponibles
    assert not any("Cambiar precios" in x or "Pausar o reanudar" in x for x in out["not_yet_available"])


async def test_explain_capabilities_follows_the_registry():
    tools = [by_name(build_tools(object())["business"], "list_clients")]
    out = await make_help_tools(lambda: tools)[0].ainvoke({})
    assert [t["name"] for t in out["available"]] == ["list_clients"]


async def test_summarize_from_history_is_bounded_and_deterministic():
    tool = by_name(make_help_tools(list), "summarize_conversation")
    msgs: list[BaseMessage] = []
    for i in range(30):
        msgs += [HumanMessage(f"pregunta {i} " + "x" * 500), AIMessage(f"respuesta {i}")]
    msgs.append(ToolMessage("secreto-de-tool", tool_call_id="t", name="otra"))
    out = await tool.coroutine(config={"configurable": {}}, messages=msgs)
    assert out["source"] == "history"
    assert len(out["summary"]) <= SUMMARY_MAX_CHARS
    assert "respuesta 29" in out["summary"] and "respuesta 0\n" not in out["summary"]
    assert "secreto-de-tool" not in out["summary"]
    assert out == await tool.coroutine(config={"configurable": {}}, messages=msgs)


async def test_summarize_empty_history():
    tool = by_name(make_help_tools(list), "summarize_conversation")
    out = await tool.coroutine(config={"configurable": {}}, messages=[])
    assert out["summary"] == "" and out["note"]


async def test_summarize_uses_stored_summary_scoped_to_turn(app):
    sf = app.state.session_factory
    tenant, user, other = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    async with sf() as s:
        conv = Conversation(tenant_id=tenant, user_id=user, summary="Resumen guardado del dueno")
        s.add(conv)
        await s.commit()
        conv_id = conv.id
    tool = by_name(make_help_tools(list, sf), "summarize_conversation")
    msgs = [HumanMessage("hola"), AIMessage("hola")]

    def cfg(t, u):
        return {"configurable": {"thread_id": str(conv_id), "tenant_id": str(t), "user_id": str(u)}}

    out = await tool.coroutine(config=cfg(tenant, user), messages=msgs)
    assert out == {"source": "stored_summary", "summary": "Resumen guardado del dueno"}
    # otro tenant/usuario: no ve el resumen ajeno, cae al historial
    assert (await tool.coroutine(config=cfg(other, user), messages=msgs))["source"] == "history"
    assert (await tool.coroutine(config=cfg(tenant, other), messages=msgs))["source"] == "history"


@pytest.mark.parametrize("name", ["explain_capabilities", "summarize_conversation"])
async def test_tools_work_inside_agent_with_fake_llm(name):
    tools = build_tools(None)["help"]
    llm = Scripted(script=[call(name), AIMessage(content="fin")])
    agent = create_react_agent(llm, tools)
    out = await agent.ainvoke({"messages": [HumanMessage("hola")]})
    tool_msgs = [m for m in out["messages"] if isinstance(m, ToolMessage)]
    assert len(tool_msgs) == 1 and tool_msgs[0].name == name and tool_msgs[0].status != "error"
    assert out["messages"][-1].content == "fin"
