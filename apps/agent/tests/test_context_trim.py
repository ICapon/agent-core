"""Recorte del contexto del LLM (sin llamadas reales: FakeChatModel)."""

from fakes import FakeChatModel
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from agent_core.agents.context import make_context_hook, trim_context
from agent_core.agents.graph import build_graph


def convo(n_turns: int):
    msgs = []
    for i in range(n_turns):
        msgs += [HumanMessage(content=f"q{i}"), AIMessage(content=f"a{i}")]
    return msgs


def test_short_history_is_untouched():
    msgs = convo(2)
    assert trim_context(msgs, 10) == msgs


def test_trim_keeps_last_and_starts_on_human():
    out = trim_context(convo(5), 5)  # 10 mensajes; 5 empezaria en AI -> arranca en humano
    assert isinstance(out[0], HumanMessage)
    assert [m.content for m in out] == ["q3", "a3", "q4", "a4"]


def test_trim_keeps_system_message():
    msgs = [SystemMessage(content="sys"), *convo(5)]
    out = trim_context(msgs, 4)
    assert out[0].content == "sys"
    assert isinstance(out[1], HumanMessage)
    assert out[-1].content == "a4"


def test_trim_never_leaves_orphan_tool_message():
    msgs = [
        HumanMessage(content="q0"),
        AIMessage(content="", tool_calls=[{"id": "t1", "name": "x", "args": {}}]),
        ToolMessage(content="r", tool_call_id="t1"),
        AIMessage(content="a0"),
        HumanMessage(content="q1"),
        AIMessage(content="a1"),
    ]
    out = trim_context(msgs, 4)  # los ultimos 4 empezarian en ToolMessage
    assert [m.content for m in out] == ["q1", "a1"]


def test_hook_only_sets_llm_input_messages():
    res = make_context_hook(2)({"messages": convo(3)})
    assert set(res) == {"llm_input_messages"}
    assert [m.content for m in res["llm_input_messages"]] == ["q2", "a2"]


async def test_graph_llm_sees_trimmed_context_but_state_keeps_everything():
    llm = FakeChatModel()
    graph = build_graph(llm=llm, max_context_messages=3)
    history = convo(5)  # 10 mensajes previos
    out = await graph.ainvoke({"messages": [*history, HumanMessage(content="ultima")]})
    seen = llm.calls[-1]
    contents = [m.content for m in seen if not isinstance(m, SystemMessage)]
    assert contents == ["q4", "a4", "ultima"]  # ventana de 3 sobre 11 mensajes
    assert any(isinstance(m, SystemMessage) for m in seen)  # el prompt de sistema se mantiene
    assert len(out["messages"]) == 12  # historial completo intacto en el estado


def test_hook_prepends_active_branch_block_only_when_configured():
    from agent_core.agents.context import BRANCH_ID_CONFIG_KEY, BRANCH_NAME_CONFIG_KEY

    cfg = {"configurable": {BRANCH_ID_CONFIG_KEY: "b-1", BRANCH_NAME_CONFIG_KEY: "Morelos <x>"}}
    out = make_context_hook(10)({"messages": convo(3)}, cfg)["llm_input_messages"]
    assert out[0].type == "system" and 'id="b-1"' in out[0].content and "Morelos &lt;x&gt;" in out[0].content
    assert len(out) == 7
    assert len(make_context_hook(10)({"messages": convo(3)}, {"configurable": {}})["llm_input_messages"]) == 6

