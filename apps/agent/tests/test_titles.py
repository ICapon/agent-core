"""Titulo automatico (KAN-99): LLM fake, sin llamadas reales."""

import asyncio
import json
import uuid

import pytest
from fakes import FakeChatModel

from agent_core.core.security import Principal
from agent_core.repositories.conversations import ConversationRepository
from agent_core.schemas.chat import ChatIn
from agent_core.services import titles, turn_hooks
from agent_core.services.chat import ChatService
from agent_core.services.titles import clean_title


def _events(frames: list[str]) -> list[tuple[str, dict]]:
    out = []
    for block in "".join(frames).strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


@pytest.fixture
def title_llm(monkeypatch):
    llm = FakeChatModel(tokens=['"Pedido de pizzas."'])
    monkeypatch.setattr(titles, "get_cheap_llm", lambda: llm)
    return llm


async def _turn(app, principal, message="hola", conversation_id=None):
    svc = ChatService(app.state.session_factory, app.state.graph)
    turn = await svc.start_turn(ChatIn(message=message, conversation_id=conversation_id), principal)
    return turn, _events([f async for f in svc.stream(turn)])


async def _conv(app, principal, conversation_id):
    async with app.state.session_factory() as session:
        return await ConversationRepository(session, principal).get(conversation_id)


def test_clean_title():
    assert clean_title('"Pedido de pizzas."\nExtra') == "Pedido de pizzas"
    assert clean_title("Titulo: Ventas de hoy") == "Ventas de hoy"
    assert len(clean_title("x" * 200)) == 60


async def test_first_exchange_generates_title_before_done(app, title_llm):
    p = Principal(uuid.uuid4(), uuid.uuid4())
    turn, events = await _turn(app, p, "quiero ver mis pizzas")
    assert [e for e, _ in events][-2:] == ["title", "done"]
    assert events[-2][1] == {"conversation_id": str(turn.conversation_id), "title": "Pedido de pizzas"}
    conv = await _conv(app, p, turn.conversation_id)
    assert (conv.title, conv.title_source) == ("Pedido de pizzas", "auto")
    assert len(title_llm.calls) == 1


async def test_second_turn_does_not_retitle(app, title_llm):
    p = Principal(uuid.uuid4(), uuid.uuid4())
    turn, _ = await _turn(app, p)
    _, events = await _turn(app, p, "otra", turn.conversation_id)
    assert "title" not in [e for e, _ in events]
    assert len(title_llm.calls) == 1


async def test_user_rename_is_protected(app, title_llm):
    p = Principal(uuid.uuid4(), uuid.uuid4())
    svc = ChatService(app.state.session_factory, app.state.graph)
    async with app.state.session_factory() as session, session.begin():
        conv = await ConversationRepository(session, p).create(title="Mio")
        await ConversationRepository(session, p).rename(conv.id, "Mi titulo")
    turn = await svc.start_turn(ChatIn(message="hola", conversation_id=conv.id), p)
    events = _events([f async for f in svc.stream(turn)])
    assert "title" not in [e for e, _ in events]
    assert title_llm.calls == []
    assert (await _conv(app, p, conv.id)).title == "Mi titulo"


async def test_rename_during_generation_wins(app, monkeypatch):
    p = Principal(uuid.uuid4(), uuid.uuid4())
    holder: dict = {}

    async def slow_generate(user_text, assistant_text):
        async with app.state.session_factory() as session, session.begin():  # el usuario renombra a mitad
            await ConversationRepository(session, p).rename(holder["id"], "Manual")
        return "Automatico"

    monkeypatch.setattr(titles, "generate_title", slow_generate)
    svc = ChatService(app.state.session_factory, app.state.graph)
    turn = await svc.start_turn(ChatIn(message="hola"), p)
    holder["id"] = turn.conversation_id
    events = _events([f async for f in svc.stream(turn)])
    assert "title" not in [e for e, _ in events]
    assert (await _conv(app, p, turn.conversation_id)).title == "Manual"


async def test_llm_failure_or_timeout_keeps_turn_and_provisional_title(app, monkeypatch, settings):
    p = Principal(uuid.uuid4(), uuid.uuid4())
    async def boom(user_text, assistant_text):
        raise RuntimeError("fallo simulado del LLM")

    monkeypatch.setattr(titles, "generate_title", boom)
    turn, events = await _turn(app, p, "hola mundo")
    assert [e for e, _ in events] == ["meta", "delta", "delta", "delta", "done"]
    assert (await _conv(app, p, turn.conversation_id)).title == "hola mundo"

    async def hang(user_text, assistant_text):
        await asyncio.sleep(30)

    monkeypatch.setattr(titles, "generate_title", hang)
    monkeypatch.setattr(settings, "title_timeout_seconds", 0.05)
    _, events = await _turn(app, p, "otro")
    names = [e for e, _ in events]
    assert names[-1] == "done" and "title" not in names


async def test_no_model_configured_is_noop(app):
    p = Principal(uuid.uuid4(), uuid.uuid4())
    _, events = await _turn(app, p)  # tests: proveedor anthropic sin API key
    assert "title" not in [e for e, _ in events]
    assert turn_hooks.TURN_HOOKS[0] is titles.title_hook
