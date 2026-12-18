import uuid
from datetime import timedelta

import pytest

from agent_core.core.security import TokenError, decode_access_token

CHAT = "/api/agent/v1/chat"
BODY = {"message": "hola"}


def test_decode_valid_token(token_factory):
    uid, tid = uuid.uuid4(), uuid.uuid4()
    p = decode_access_token(token_factory(uid, tid))
    assert (p.user_id, p.tenant_id) == (uid, tid)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"secret": "otra-clave-otra-clave-otra-clave-0123456789"},
        {"ttl": timedelta(minutes=-1)},
        {"drop": ("tenant_id",)},
        {"drop": ("sub",)},
        {"drop": ("exp",)},
        {"extra": {"sub": "no-es-uuid"}},
        {"extra": {"type": "refresh"}},
    ],
    ids=["bad-signature", "expired", "no-tenant", "no-sub", "no-exp", "bad-sub", "wrong-type"],
)
def test_decode_rejects_invalid(token_factory, kwargs):
    with pytest.raises(TokenError):
        decode_access_token(token_factory(**kwargs))


def test_decode_rejects_garbage():
    with pytest.raises(TokenError):
        decode_access_token("no.es.jwt")


async def test_health_is_public(client):
    r = await client.get("/api/agent/v1/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


async def test_chat_without_token_is_401(client):
    r = await client.post(CHAT, json=BODY)
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == "Bearer"


async def test_chat_with_invalid_token_is_401(client, token_factory):
    r = await client.post(CHAT, json=BODY, headers={"Authorization": f"Bearer {token_factory(ttl=timedelta(seconds=-5))}"})
    assert r.status_code == 401


async def test_chat_with_non_bearer_scheme_is_401(client, token_factory):
    r = await client.post(CHAT, json=BODY, headers={"Authorization": f"Basic {token_factory()}"})
    assert r.status_code == 401


async def test_chat_with_bearer_is_accepted(client, token_factory):
    r = await client.post(CHAT, json=BODY, headers={"Authorization": f"Bearer {token_factory()}"})
    assert r.status_code == 200


async def test_chat_with_cookie_is_accepted(client, token_factory, settings):
    client.cookies.set(settings.access_cookie_name, token_factory())
    r = await client.post(CHAT, json=BODY)
    assert r.status_code == 200
