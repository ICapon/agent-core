"""Ganchos post-turno (services/turn_hooks.py): sus eventos salen antes de `done`; un gancho roto no tumba el turno."""

import json
import uuid

from pydantic import BaseModel

from agent_core.core.security import Principal
from agent_core.schemas.chat import ChatIn, ChatTitleEvent
from agent_core.services import turn_hooks
from agent_core.services.chat import ChatService


def _events(frames: list[str]) -> list[tuple[str, dict]]:
    out = []
    for block in "".join(frames).strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


async def _run_turn(app) -> list[tuple[str, dict]]:
    svc = ChatService(app.state.session_factory, app.state.graph)
    turn = await svc.start_turn(ChatIn(message="hola"), Principal(uuid.uuid4(), uuid.uuid4()))
    return _events([f async for f in svc.stream(turn)])


async def test_no_hooks_keeps_event_sequence(app, monkeypatch):
    monkeypatch.setattr(turn_hooks, "TURN_HOOKS", [])
    assert [e for e, _ in await _run_turn(app)] == ["meta", "delta", "delta", "delta", "done"]


async def test_hook_events_are_emitted_before_done(app, monkeypatch):
    seen: list[turn_hooks.TurnContext] = []

    async def title_hook(ctx: turn_hooks.TurnContext):
        seen.append(ctx)
        return [ChatTitleEvent(conversation_id=ctx.turn.conversation_id, title="Saludo")]

    monkeypatch.setattr(turn_hooks, "TURN_HOOKS", [title_hook])
    events = await _run_turn(app)
    assert [e for e, _ in events] == ["meta", "delta", "delta", "delta", "title", "done"]
    conv_id = events[0][1]["conversation_id"]
    assert events[-2][1] == {"conversation_id": conv_id, "title": "Saludo"}
    (ctx,) = seen
    assert ctx.assistant_seq == events[-1][1]["seq"] == 2
    assert str(ctx.assistant_message_id) == events[-1][1]["message_id"]
    assert ctx.assistant_text == "Hola, soy el agente."
    assert ctx.turn.message == "hola"


async def test_failing_or_invalid_hooks_do_not_break_the_turn(app, monkeypatch):
    class NotAnEvent(BaseModel):
        x: int = 1

    async def broken(ctx):
        raise RuntimeError("fallo simulado del gancho")

    async def unknown(ctx):
        return [NotAnEvent()]

    async def nothing(ctx):
        return None

    async def title(ctx):
        return [ChatTitleEvent(conversation_id=ctx.turn.conversation_id, title="Ok")]

    monkeypatch.setattr(turn_hooks, "TURN_HOOKS", [broken, unknown, nothing, title])
    events = await _run_turn(app)
    assert [e for e, _ in events] == ["meta", "delta", "delta", "delta", "title", "done"]
