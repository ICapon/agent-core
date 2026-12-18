"""Cableado de A6 en el chat (orquestador): rechazo del guard visible como delta y rate limit con 429."""

import uuid

import pytest
from test_chat import CHAT, auth, messages_of, parse_sse

from agent_core.core.config import get_settings
from agent_core.core.ratelimit import get_rate_limiter


@pytest.fixture(autouse=True)
def _reset_limiter():
    get_rate_limiter().reset()
    yield
    get_rate_limiter().reset()


@pytest.mark.asyncio
async def test_guard_rejection_is_streamed_and_saved(client, admin, token_factory):
    user, tenant = uuid.uuid4(), uuid.uuid4()
    too_long = "a" * (get_settings().chat_max_input_chars + 1)
    r = await client.post(CHAT, json={"message": too_long}, headers=auth(token_factory, user, tenant))
    assert r.status_code == 200
    events = parse_sse(r.text)
    names = [e for e, _ in events]
    assert names[0] == "meta" and names[-1] == "done"
    deltas = [d["text"] for e, d in events if e == "delta"]
    assert deltas and "".join(deltas).strip()  # el usuario ve el motivo del rechazo
    conv = next(d for e, d in events if e == "done")["conversation_id"]
    saved = await messages_of(admin, conv)
    assert saved[-1]["role"] == "assistant" and saved[-1]["status"] == "complete"
    assert saved[-1]["content"][0]["text"] == "".join(deltas)


@pytest.mark.asyncio
async def test_rate_limit_returns_429_with_retry_after(client, token_factory, monkeypatch):
    monkeypatch.setattr(get_settings(), "rate_limit_user_per_minute", 2)
    user, tenant = uuid.uuid4(), uuid.uuid4()
    headers = auth(token_factory, user, tenant)
    for _ in range(2):
        assert (await client.post(CHAT, json={"message": "hola"}, headers=headers)).status_code == 200
    r = await client.post(CHAT, json={"message": "hola"}, headers=headers)
    assert r.status_code == 429
    assert "retry-after" in r.headers
