"""KAN-97: tool calls/results como partes tipadas, uso (modelo/tokens/latencia) y eventos SSE tool_*/usage.

LLM guionado (sin red): cada llamada al modelo consume un paso del guion (texto y/o tool calls).
"""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from langchain_core.callbacks import AsyncCallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatGenerationChunk, ChatResult
from langchain_core.tools import tool
from langgraph.prebuilt import ToolNode, create_react_agent
from pydantic import ConfigDict, Field

from agent_core.core.security import Principal
from agent_core.schemas.chat import SSE_EVENT_MODELS, ChatIn
from agent_core.schemas.parts import TOOL_RESULT_SUMMARY_MAX, parse_parts
from agent_core.services import chat as chat_mod
from agent_core.services.chat import ChatService


class ScriptedModel(BaseChatModel):
    """Cada paso: {"text": [...], "calls": [(id, name, args)], "usage": (in, out)}."""

    model_config = ConfigDict(arbitrary_types_allowed=True)
    script: list[dict[str, Any]] = Field(default_factory=list)
    step: int = 0
    model_name_: str | None = "scripted-1"
    fail_on_step: int | None = None

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Any, **kwargs: Any) -> "ScriptedModel":
        return self

    def _generate(self, messages: list[BaseMessage], stop=None, run_manager=None, **kwargs: Any) -> ChatResult:
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=""))])

    async def _astream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> AsyncIterator[ChatGenerationChunk]:
        if self.fail_on_step == self.step:
            raise RuntimeError("fallo simulado del LLM")
        step = self.script[min(self.step, len(self.script) - 1)]
        self.step += 1
        meta = {"model_name": self.model_name_} if self.model_name_ else {}
        for tok in step.get("text", []):
            yield ChatGenerationChunk(message=AIMessageChunk(content=tok, response_metadata=meta))
        for i, (cid, name, args) in enumerate(step.get("calls", [])):
            raw = json.dumps(args)
            half = len(raw) // 2  # args fragmentados, como en un stream real
            first = {"id": cid, "name": name, "args": raw[:half], "index": i}
            rest = {"id": None, "name": None, "args": raw[half:], "index": i}
            yield ChatGenerationChunk(message=AIMessageChunk(content="", tool_call_chunks=[first]))
            yield ChatGenerationChunk(message=AIMessageChunk(content="", tool_call_chunks=[rest]))
        if "usage" in step:
            i, o = step["usage"]
            yield ChatGenerationChunk(
                message=AIMessageChunk(
                    content="", usage_metadata={"input_tokens": i, "output_tokens": o, "total_tokens": i + o}
                )
            )


@tool
def get_restaurant(restaurant_id: str) -> str:
    """Devuelve el restaurante."""
    return f"Tacos El Gordo ({restaurant_id})"


@tool
def big_tool() -> str:
    """Devuelve un resultado enorme."""
    return "x" * 5000


@tool
def failing_tool() -> str:
    """Siempre falla."""
    raise ValueError("boom")


def _service(app, model: ScriptedModel) -> ChatService:
    tools = [get_restaurant, big_tool, failing_tool]
    graph = create_react_agent(model, ToolNode(tools, handle_tool_errors=True), checkpointer=app.state.graph.checkpointer)
    return ChatService(app.state.session_factory, graph)


async def _run(svc: ChatService, msg: str = "hola"):
    turn = await svc.start_turn(ChatIn(message=msg), Principal(uuid.uuid4(), uuid.uuid4()))
    frames = [f async for f in svc.stream(turn)]
    events = []
    for block in "".join(frames).strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        events.append((lines["event"], json.loads(lines["data"])))
    return turn, events


async def _row(admin, conv_id):
    r = await admin.fetchrow(
        "SELECT content, status, model, input_tokens, output_tokens, latency_ms FROM agent.messages "
        "WHERE conversation_id = $1 AND role = 'assistant'",
        conv_id,
    )
    return {**dict(r), "content": json.loads(r["content"])}


async def test_tool_calls_results_and_usage_are_streamed_and_persisted(app, admin, monkeypatch):
    ticks = iter([100.0, 102.5])
    monkeypatch.setattr(chat_mod, "_now", lambda: next(ticks))
    call = ("call_1", "get_restaurant", {"restaurant_id": "r1"})
    model = ScriptedModel(
        script=[
            {"text": ["Reviso. "], "calls": [call], "usage": (100, 10)},
            {"text": ["Listo."], "usage": (150, 20)},
        ]
    )
    turn, events = await _run(_service(app, model))
    names = [e for e, _ in events]
    assert names == ["meta", "delta", "tool_call", "tool_result", "delta", "usage", "done"]
    assert set(names) <= set(SSE_EVENT_MODELS)
    by_name = dict(events)
    assert by_name["tool_call"] == {
        "type": "tool_call",
        "id": "call_1",
        "name": "get_restaurant",
        "args": {"restaurant_id": "r1"},
    }
    result = by_name["tool_result"]
    assert result["id"] == "call_1" and result["ok"] is True and "Tacos El Gordo" in result["summary"]
    assert by_name["usage"] == {"model": "scripted-1", "input_tokens": 250, "output_tokens": 30, "latency_ms": 2500}

    row = await _row(admin, turn.conversation_id)
    assert [p["type"] for p in row["content"]] == ["text", "tool_call", "tool_result", "text"]
    parse_parts(row["content"])  # cumple el contrato de partes
    assert row["content"][0]["text"] == "Reviso. " and row["content"][3]["text"] == "Listo."
    assert (row["status"], row["model"], row["input_tokens"], row["output_tokens"], row["latency_ms"]) == (
        "complete",
        "scripted-1",
        250,
        30,
        2500,
    )


async def test_big_result_is_truncated_and_failed_tool_marks_ok_false(app, admin):
    model = ScriptedModel(
        script=[
            {"calls": [("c1", "big_tool", {}), ("c2", "failing_tool", {})]},
            {"text": ["Hecho."]},
        ]
    )
    turn, events = await _run(_service(app, model))
    results = [d for e, d in events if e == "tool_result"]
    by_id = {r["id"]: r for r in results}  # las tools corren en paralelo: el orden de resultados no es fijo
    assert set(by_id) == {"c1", "c2"}
    assert len(by_id["c1"]["summary"]) == TOOL_RESULT_SUMMARY_MAX and by_id["c1"]["ok"] is True
    assert by_id["c2"]["ok"] is False
    names = [e for e, _ in events]
    assert names.index("tool_call") < names.index("tool_result")
    row = await _row(admin, turn.conversation_id)
    assert [p["type"] for p in row["content"]] == ["tool_call", "tool_call", "tool_result", "tool_result", "text"]
    assert all(len(p["summary"]) <= TOOL_RESULT_SUMMARY_MAX for p in row["content"] if p["type"] == "tool_result")


async def test_no_usage_event_when_provider_reports_nothing(app, admin):
    model = ScriptedModel(script=[{"text": ["Hola"]}], model_name_=None)
    turn, events = await _run(_service(app, model))
    assert [e for e, _ in events] == ["meta", "delta", "done"]
    row = await _row(admin, turn.conversation_id)
    assert row["model"] is None and row["input_tokens"] is None and row["latency_ms"] is not None


async def test_error_keeps_tool_parts_and_status(app, admin):
    call = ("c1", "get_restaurant", {"restaurant_id": "r"})
    model = ScriptedModel(script=[{"text": ["Voy. "], "calls": [call]}], fail_on_step=1)
    turn, events = await _run(_service(app, model))
    assert events[-1][0] == "error"
    names = [e for e, _ in events]
    assert "tool_call" in names and "tool_result" in names
    row = await _row(admin, turn.conversation_id)
    assert row["status"] == "error"
    assert [p["type"] for p in row["content"]] == ["text", "tool_call", "tool_result"]


@pytest.mark.filterwarnings("ignore::pytest.PytestUnraisableExceptionWarning")
async def test_interrupted_saves_pending_tool_call(app, admin):
    call = ("c1", "get_restaurant", {"restaurant_id": "r"})
    svc = _service(app, ScriptedModel(script=[{"text": ["Voy. "], "calls": [call]}]))
    turn = await svc.start_turn(ChatIn(message="x"), Principal(uuid.uuid4(), uuid.uuid4()))
    gen = svc.stream(turn)
    await anext(gen)  # meta
    await anext(gen)  # delta
    await gen.aclose()
    row = await _row(admin, turn.conversation_id)
    assert row["status"] == "interrupted" and row["content"][0] == {"type": "text", "text": "Voy. "}
    assert row["latency_ms"] is not None
