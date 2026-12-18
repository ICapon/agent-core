# ruff: noqa: F811
"""KAN-110: mantenimiento de checkpoints (TTL, huerfanos, cascada), graph_version y lock por conversacion."""

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from langchain_core.messages import AIMessage
from test_proposals import (  # noqa: F401  (fixtures y helpers del flujo de propuestas)
    actor,
    biz,
    call,
    chat,
    future,
    llm,
    papp,
    pclient,
    propose_via_chat,
    rows,
)

from agent_core.agents.state import GRAPH_VERSION
from agent_core.db.maintenance import cleanup_old_checkpoints, delete_tenant_data, delete_thread_checkpoints
from agent_core.services.graph_compat import is_compatible
from agent_core.services.locks import ConversationBusyError, acquire_conversation_lock, release_conversation_lock

CHAT = "/api/agent/v1/chat"
NOW = datetime(2026, 11, 27, 12, 0, tzinfo=UTC)


def auth(token_factory, user, tenant) -> dict:
    return {"Authorization": f"Bearer {token_factory(user, tenant)}"}


async def turn(client, headers, message="hola", **extra) -> tuple[int, str]:
    r = await client.post(CHAT, json={"message": message, **extra}, headers=headers)
    return r.status_code, r.text


def conv_of(text: str) -> uuid.UUID:
    return uuid.UUID(text.split('"conversation_id": "')[1].split('"')[0])


async def count(admin, table: str, thread) -> int:
    return await admin.fetchval(f"SELECT count(*) FROM agent.{table} WHERE thread_id = $1", str(thread))


async def age(admin, conv, days: int) -> None:
    await admin.execute(
        "UPDATE agent.checkpoints SET checkpoint = jsonb_set(checkpoint, '{ts}', "
        "to_jsonb((now() - make_interval(days => $2))::text)) WHERE thread_id = $1",
        str(conv),
        days,
    )


async def run_cleanup(app, days=30, now=None) -> int:
    async with app.state.session_factory() as s, s.begin():
        return await cleanup_old_checkpoints(s, days, now)


async def state_of(app, conv):
    return await app.state.graph.aget_state({"configurable": {"thread_id": str(conv)}})


# ---------- TTL: poda conservando el ultimo ----------


async def test_ttl_prunes_intermediates_but_keeps_the_latest_checkpoint(client, app, admin, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    conv = conv_of(body)
    await turn(client, h, "otra", conversation_id=str(conv))
    before = await count(admin, "checkpoints", conv)
    assert before > 1
    latest = {
        r["checkpoint_ns"]: r["m"]
        for r in await admin.fetch(
            "SELECT checkpoint_ns, max(checkpoint_id) m FROM agent.checkpoints WHERE thread_id = $1 GROUP BY 1", str(conv)
        )
    }
    await age(admin, conv, 45)

    assert await run_cleanup(app) >= 1
    remaining = await admin.fetch("SELECT checkpoint_id, checkpoint_ns FROM agent.checkpoints WHERE thread_id = $1", str(conv))
    assert {r["checkpoint_ns"]: r["checkpoint_id"] for r in remaining} == latest
    assert len(remaining) == len(latest)
    # blobs/writes huerfanos fuera; el hilo sigue siendo usable y conserva su historial
    assert await admin.fetchval(
        "SELECT count(*) FROM agent.checkpoint_writes w WHERE thread_id = $1 AND NOT EXISTS ("
        "SELECT 1 FROM agent.checkpoints k WHERE k.thread_id = w.thread_id AND k.checkpoint_id = w.checkpoint_id)",
        str(conv),
    ) == 0
    st = await state_of(app, conv)
    assert len(st.values["messages"]) == 4
    status, _ = await turn(client, h, "sigo", conversation_id=str(conv))
    assert status == 200
    assert len((await state_of(app, conv)).values["messages"]) == 6
    # messages visibles intactos
    assert await admin.fetchval("SELECT count(*) FROM agent.messages WHERE conversation_id = $1", conv) == 6


async def test_ttl_ignores_recent_threads_and_is_idempotent(client, app, admin, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    conv = conv_of(body)
    n = await count(admin, "checkpoints", conv)
    await age(admin, conv, 10)
    assert await run_cleanup(app, 30) == 0
    assert await count(admin, "checkpoints", conv) == n
    await age(admin, conv, 45)
    await run_cleanup(app, 30)
    left = await count(admin, "checkpoints", conv)
    assert left >= 1
    assert await run_cleanup(app, 30) == 0  # segunda pasada: nada que podar
    assert await count(admin, "checkpoints", conv) == left


async def test_ttl_uses_injected_clock(client, app, admin, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    conv = conv_of(body)
    n = await count(admin, "checkpoints", conv)
    assert await run_cleanup(app, 30, now=datetime.now(UTC)) == 0
    assert await count(admin, "checkpoints", conv) == n
    await run_cleanup(app, 30, now=datetime.now(UTC) + timedelta(days=60))
    assert 1 <= await count(admin, "checkpoints", conv) <= n


async def test_ttl_keeps_threads_with_pending_interrupt_untouched(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, branch = actor()
    _, conv = await propose_via_chat(pclient, llm, h, rid, branch)
    n = await count(admin, "checkpoints", conv)
    await age(admin, conv, 90)
    await run_cleanup(papp)
    assert await count(admin, "checkpoints", conv) == n  # ni un checkpoint podado
    pid = (await rows(admin, tenant))[0]["id"]
    r = await pclient.post(f"/api/agent/v1/proposals/{pid}/approve", headers=h, json={})
    assert r.status_code == 200, r.text


async def test_ttl_prunes_thread_when_its_proposal_expired(pclient, papp, llm, actor, admin):
    h, _, _, rid, branch = actor()
    _, conv = await propose_via_chat(pclient, llm, h, rid, branch)
    n = await count(admin, "checkpoints", conv)
    await admin.execute("UPDATE agent.change_proposals SET expires_at = now() - interval '1 hour'")
    await age(admin, conv, 90)
    await run_cleanup(papp)
    assert 1 <= await count(admin, "checkpoints", conv) < n


# ---------- borrado por thread / huerfanos / cascada ----------


async def test_delete_conversation_endpoint_removes_checkpoints(client, admin, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    conv = conv_of(body)
    assert await count(admin, "checkpoints", conv) > 0
    assert (await client.delete(f"/api/agent/v1/conversations/{conv}", headers=h)).status_code == 204
    for t in ("checkpoints", "checkpoint_blobs", "checkpoint_writes"):
        assert await count(admin, t, conv) == 0


async def test_delete_thread_checkpoints_only_touches_that_thread(client, app, admin, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, b1 = await turn(client, h)
    _, b2 = await turn(client, h)
    c1, c2 = conv_of(b1), conv_of(b2)
    async with app.state.session_factory() as s, s.begin():
        assert await delete_thread_checkpoints(s, c1) == 1
    assert await count(admin, "checkpoints", c1) == 0
    assert await count(admin, "checkpoints", c2) > 0


async def test_cleanup_removes_orphans_and_expires_their_proposals(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, branch = actor()
    _, conv = await propose_via_chat(pclient, llm, h, rid, branch)
    other_h, _, _, other_rid, _ = actor()
    llm.script = [AIMessage("ok")]
    await chat(pclient, other_h, other_rid)
    other = await admin.fetchval("SELECT id FROM agent.conversations WHERE id <> $1", conv)
    # borrado logico directo (sin pasar por el endpoint): el checkpoint y la propuesta pending quedan huerfanos
    await admin.execute("UPDATE agent.conversations SET deleted_at = now() WHERE id = $1", conv)
    assert await count(admin, "checkpoints", conv) > 0
    await run_cleanup(papp)
    assert await count(admin, "checkpoints", conv) == 0
    assert (await rows(admin, tenant))[0]["status"] == "expired"
    assert await count(admin, "checkpoints", other) > 0  # la conversacion viva no se toca


async def test_delete_tenant_removes_proposals_and_memories_without_touching_other_tenants(
    pclient, papp, llm, actor, admin
):
    h1, t1, _, r1, b1 = actor()
    h2, t2, _, r2, b2 = actor()
    _, c1 = await propose_via_chat(pclient, llm, h1, r1, b1)
    _, c2 = await propose_via_chat(pclient, llm, h2, r2, b2)
    for t in (t1, t2):
        await admin.execute(
            "INSERT INTO agent.memories (id, tenant_id, content, embedding, embedding_model, embedding_dim, created_by) "
            "VALUES (gen_random_uuid(), $1, 'regla', array_fill(0.1::float4, ARRAY[1536])::vector, 'fake', 1536, $2)",
            t,
            uuid.uuid4(),
        )
    async with papp.state.session_factory() as s, s.begin():
        res = await delete_tenant_data(s, t1)
    assert (res.conversations, res.checkpoint_threads, res.proposals, res.memories) == (1, 1, 1, 1)
    assert await rows(admin, t1) == []
    assert await admin.fetchval("SELECT count(*) FROM agent.memories WHERE tenant_id = $1", t1) == 0
    assert await count(admin, "checkpoints", c1) == 0
    assert len(await rows(admin, t2)) == 1
    assert await admin.fetchval("SELECT count(*) FROM agent.memories WHERE tenant_id = $1", t2) == 1
    assert await count(admin, "checkpoints", c2) > 0


# ---------- lock por conversacion ----------


async def make_conv(admin, tenant=None) -> tuple[uuid.UUID, uuid.UUID]:
    tenant = tenant or uuid.uuid4()
    cid = await admin.fetchval(
        "INSERT INTO agent.conversations (id, tenant_id, user_id) VALUES (gen_random_uuid(), $1, $2) RETURNING id",
        tenant,
        uuid.uuid4(),
    )
    return cid, tenant


async def test_lock_is_exclusive_released_and_expires(app, admin):
    cid, tenant = await make_conv(admin)
    sf = app.state.session_factory
    async with sf() as s, s.begin():
        owner = await acquire_conversation_lock(s, cid, tenant, 60, NOW)
    async with sf() as s, s.begin():
        with pytest.raises(ConversationBusyError) as e:
            await acquire_conversation_lock(s, cid, tenant, 60, NOW + timedelta(seconds=59))
    assert e.value.status_code == 409 and e.value.code == "conversation_busy"
    # el owner equivocado no libera
    async with sf() as s, s.begin():
        assert not await release_conversation_lock(s, cid, uuid.uuid4())
    # vencido (TTL, proceso caido): otro turno lo recupera; el viejo ya no puede liberar el nuevo
    async with sf() as s, s.begin():
        new = await acquire_conversation_lock(s, cid, tenant, 60, NOW + timedelta(seconds=61))
    async with sf() as s, s.begin():
        assert not await release_conversation_lock(s, cid, owner)
        assert await release_conversation_lock(s, cid, new)
    async with sf() as s, s.begin():
        await acquire_conversation_lock(s, cid, tenant, 60, NOW)  # libre otra vez


async def test_concurrent_acquire_only_one_wins(app, admin):
    cid, tenant = await make_conv(admin)

    async def attempt():
        try:
            async with app.state.session_factory() as s, s.begin():
                return await acquire_conversation_lock(s, cid, tenant, 60, NOW)
        except ConversationBusyError:
            return None

    results = await asyncio.gather(*[attempt() for _ in range(8)])
    assert len([r for r in results if r is not None]) == 1


async def test_lock_is_per_conversation_and_cascades_on_delete(app, admin):
    a, tenant = await make_conv(admin)
    b, _ = await make_conv(admin, tenant)
    async with app.state.session_factory() as s, s.begin():
        await acquire_conversation_lock(s, a, tenant, 60, NOW)
        await acquire_conversation_lock(s, b, tenant, 60, NOW)  # otra conversacion no se bloquea
    await admin.execute("DELETE FROM agent.conversations WHERE id = $1", a)
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 1


async def test_second_turn_gets_409_while_first_is_running_then_lock_is_freed(client, admin, token_factory, fake_llm):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    conv = conv_of(body)
    fake_llm.gate = asyncio.Event()
    fake_llm.started = asyncio.Event()
    first = asyncio.create_task(turn(client, h, "largo", conversation_id=str(conv)))
    await asyncio.wait_for(fake_llm.started.wait(), 10)
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 1

    status, text = await turn(client, h, "concurrente", conversation_id=str(conv))
    assert status == 409
    assert json.loads(text) == {
        "detail": "La conversacion tiene un turno en curso; espera a que termine e intenta de nuevo"
    }
    # el 409 no guardo nada: solo los 2 mensajes del primer turno + el usuario del turno en curso
    assert await admin.fetchval("SELECT count(*) FROM agent.messages WHERE conversation_id = $1", conv) == 3

    fake_llm.gate.set()
    status, _ = await first
    assert status == 200
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 0
    fake_llm.gate = None
    status, _ = await turn(client, h, "ya", conversation_id=str(conv))
    assert status == 200


async def test_lock_is_released_when_the_turn_fails(client, admin, token_factory, fake_llm):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    fake_llm.fail_after = 1
    status, text = await turn(client, h)
    assert status == 200 and "event: error" in text
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 0


async def test_lock_is_released_when_the_client_leaves(app, admin, token_factory):
    from agent_core.core.security import Principal
    from agent_core.schemas.chat import ChatIn
    from agent_core.services.chat import ChatService

    svc = ChatService(app.state.session_factory, app.state.graph)
    principal = Principal(user_id=uuid.uuid4(), tenant_id=uuid.uuid4())
    t = await svc.start_turn(ChatIn(message="hola"), principal)
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 1
    gen = svc.stream(t)
    await anext(gen)
    await gen.aclose()
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 0


async def test_stale_lock_from_a_dead_process_does_not_block_forever(client, app, admin, token_factory):
    user, tenant = uuid.uuid4(), uuid.uuid4()
    h = auth(token_factory, user, tenant)
    _, body = await turn(client, h)
    conv = conv_of(body)
    await admin.execute(
        "INSERT INTO agent.conversation_locks (conversation_id, tenant_id, owner, expires_at) VALUES ($1, $2, $3, $4)",
        conv, tenant, uuid.uuid4(), datetime.now(UTC) - timedelta(seconds=1),
    )
    status, _ = await turn(client, h, "sigo", conversation_id=str(conv))
    assert status == 200
    await admin.execute(
        "INSERT INTO agent.conversation_locks (conversation_id, tenant_id, owner, expires_at) VALUES ($1, $2, $3, $4)",
        conv, tenant, uuid.uuid4(), datetime.now(UTC) + timedelta(minutes=5),
    )
    assert (await turn(client, h, "bloqueado", conversation_id=str(conv)))[0] == 409


async def test_lock_does_not_leak_across_tenants(client, admin, token_factory):
    h1 = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    h2 = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h1)
    conv = conv_of(body)
    await admin.execute(
        "INSERT INTO agent.conversation_locks (conversation_id, tenant_id, owner, expires_at) VALUES ($1, $2, $3, $4)",
        conv, (await admin.fetchval("SELECT tenant_id FROM agent.conversations WHERE id = $1", conv)), uuid.uuid4(),
        datetime.now(UTC) + timedelta(minutes=5),
    )
    # otro tenant: 404 (no 409), sin revelar que la conversacion existe ni que esta ocupada
    assert (await turn(client, h2, "x", conversation_id=str(conv)))[0] == 404


# ---------- graph_version ----------


def test_is_compatible():
    assert is_compatible(GRAPH_VERSION)
    assert is_compatible(None)  # checkpoints anteriores a KAN-110 se consideran version 1
    assert not is_compatible(GRAPH_VERSION + 1) and not is_compatible(0)


async def test_turn_persists_graph_version(client, app, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    assert (await state_of(app, conv_of(body))).values["graph_version"] == GRAPH_VERSION


async def test_same_version_resumes_without_reset(client, app, token_factory, fake_llm):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h)
    conv = conv_of(body)
    status, text = await turn(client, h, "sigo", conversation_id=str(conv))
    assert status == 200 and "se actualizo" not in text
    assert len((await state_of(app, conv)).values["messages"]) == 4


async def test_incompatible_version_resets_thread_seeded_from_messages(client, app, admin, token_factory, fake_llm):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    _, body = await turn(client, h, "primer mensaje")
    conv = conv_of(body)
    await app.state.graph.aupdate_state({"configurable": {"thread_id": str(conv)}}, {"graph_version": GRAPH_VERSION + 1})
    assert (await state_of(app, conv)).values["graph_version"] == GRAPH_VERSION + 1

    fake_llm.calls.clear()
    status, text = await turn(client, h, "segundo", conversation_id=str(conv))
    assert status == 200 and "event: error" not in text
    st = await state_of(app, conv)
    assert st.values["graph_version"] == GRAPH_VERSION
    seen = [m.content for m in fake_llm.calls[-1]]
    assert "primer mensaje" in seen and "segundo" in seen  # sembrado desde `messages`
    assert "primer mensaje" in [m.content for m in st.values["messages"]]
    # el historial visible no se toco
    assert await admin.fetchval("SELECT count(*) FROM agent.messages WHERE conversation_id = $1", conv) == 4


async def test_incompatible_version_invalidates_pending_proposal_and_warns(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, branch = actor()
    _, conv = await propose_via_chat(pclient, llm, h, rid, branch)
    await papp.state.graph.aupdate_state({"configurable": {"thread_id": str(conv)}}, {"graph_version": 99})
    llm.script = [AIMessage("hola de nuevo")]
    events = await chat(pclient, h, rid, "sigo", conversation_id=str(conv))
    names = [n for n, _ in events]
    assert names[-1] == "done" and "interrupt" not in names
    assert "se actualizo" in "".join(d["text"] for n, d in events if n == "delta")
    p = (await rows(admin, tenant))[0]
    assert p["status"] == "expired" and "actualizacion" in p["decision_note"]
    r = await pclient.post(f"/api/agent/v1/proposals/{p['id']}/approve", headers=h, json={})
    assert r.status_code == 409  # ya no se puede aprobar: no se reanuda un interrupt de otra version


async def test_graph_version_reset_is_tenant_scoped(client, app, admin, token_factory):
    t1, t2 = uuid.uuid4(), uuid.uuid4()
    h1, h2 = auth(token_factory, uuid.uuid4(), t1), auth(token_factory, uuid.uuid4(), t2)
    _, b1 = await turn(client, h1)
    _, b2 = await turn(client, h2)
    c1, c2 = conv_of(b1), conv_of(b2)
    await app.state.graph.aupdate_state({"configurable": {"thread_id": str(c1)}}, {"graph_version": 99})
    # el otro tenant intenta usar la conversacion con version vieja: 404 y el hilo no se reinicia
    assert (await turn(client, h2, "x", conversation_id=str(c1)))[0] == 404
    assert (await state_of(app, c1)).values["graph_version"] == 99
    assert (await state_of(app, c2)).values["graph_version"] == GRAPH_VERSION
