# ruff: noqa: F811
"""KAN-86: hallazgos del code review final del chatbot (lock al reanudar, lock huerfano, idempotencia por
conversacion, borrado de conversacion con propuestas, interrupt colgado)."""

import uuid
from datetime import timedelta

from langchain_core.messages import AIMessage
from test_proposals import (  # noqa: F401  (fixtures y helpers del flujo de propuestas)
    CHAT,
    PROPS,
    actor,
    biz,
    llm,
    papp,
    parse_sse,
    pclient,
    propose_via_chat,
    rows,
    tool_messages,
)

from agent_core.services.locks import acquire_conversation_lock

# --- 1. Reanudar toma el lock de la conversacion ---------------------------------------------------------------------


async def test_decision_while_a_turn_is_running_is_recorded_without_resuming(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, _ = actor()
    event, conv = await propose_via_chat(pclient, llm, h, rid)
    async with papp.state.session_factory() as s, s.begin():
        owner = await acquire_conversation_lock(s, conv, tenant, 300)  # turno en curso simulado
    r = await pclient.post(f"{PROPS}/{event['proposal_id']}/approve", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "applied" and r.json()["conversation_resumed"] is False
    assert len(await tool_messages(papp, conv)) == 0  # el grafo no se toco
    # el lock del turno en curso sigue siendo suyo
    assert await admin.fetchval("SELECT owner FROM agent.conversation_locks WHERE conversation_id = $1", conv) == owner


async def test_resume_takes_and_releases_the_conversation_lock(pclient, papp, llm, actor, admin):
    h, _, _, rid, _ = actor()
    event, conv = await propose_via_chat(pclient, llm, h, rid)
    r = await pclient.post(f"{PROPS}/{event['proposal_id']}/approve", headers=h)
    assert r.json()["conversation_resumed"] is True
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks WHERE conversation_id = $1", conv) == 0
    llm.script = [AIMessage("ok")]  # un turno nuevo no recibe 409 por un lock filtrado
    r = await pclient.post(CHAT, json={"message": "hola", "conversation_id": str(conv)}, headers=h)
    assert r.status_code == 200


# --- 2. Lock huerfano: el generador SSE nunca arranca ----------------------------------------------------------------


async def test_lock_is_released_when_the_stream_generator_never_starts(papp, admin):
    from agent_core.api.v1.chat import chat as chat_endpoint
    from agent_core.core.security import Principal
    from agent_core.schemas.chat import ChatIn
    from agent_core.services.chat import ChatService

    svc = ChatService(papp.state.session_factory, papp.state.graph)
    principal = Principal(user_id=uuid.uuid4(), tenant_id=uuid.uuid4())
    response = await chat_endpoint(ChatIn(message="hola"), principal, svc)
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 1
    # el cliente corta antes del primer byte: nadie itera el body, solo corre la tarea de fondo de la respuesta
    assert response.background is not None
    await response.background()
    assert await admin.fetchval("SELECT count(*) FROM agent.conversation_locks") == 0
    await response.background()  # idempotente


# --- 3. Idempotencia por tool_call_id acotada a la conversacion ------------------------------------------------------


def fixed_call(call_id: str, **args) -> AIMessage:
    from test_proposals import future

    args = {"date": future(), "opens": "10:00", "closes": "15:00", "note": "x", **args}
    return AIMessage(content="", tool_calls=[{"name": "propose_holiday_hours", "args": args, "id": call_id}])


async def test_same_tool_call_id_in_two_conversations_creates_two_proposals(pclient, papp, llm, actor, admin):
    from test_proposals import chat

    h, tenant, _, rid, _ = actor()
    llm.script = [fixed_call("call_0"), AIMessage("Listo.")]
    first = await chat(pclient, h, rid)
    p1 = next(d["proposal_id"] for n, d in first if n == "interrupt")
    assert (await pclient.post(f"{PROPS}/{p1}/approve", headers=h)).json()["status"] == "applied"

    # otra conversacion, el proveedor repite el id `call_0`
    llm.script = [fixed_call("call_0"), AIMessage("Listo otra vez.")]
    second = await chat(pclient, h, rid)
    p2 = next(d["proposal_id"] for n, d in second if n == "interrupt")
    assert p1 != p2
    stored = {str(r["id"]): r["status"] for r in await rows(admin, tenant)}
    assert stored == {p1: "applied", p2: "pending"}  # la segunda NO hereda la aprobacion de la primera


async def test_resume_stays_idempotent_inside_the_same_conversation(pclient, papp, llm, actor, admin):
    from test_proposals import chat

    h, tenant, _, rid, _ = actor()
    llm.script = [fixed_call("call_0"), AIMessage("Listo.")]
    events = await chat(pclient, h, rid)
    pid = next(d["proposal_id"] for n, d in events if n == "interrupt")
    r = await pclient.post(f"{PROPS}/{pid}/approve", headers=h)
    assert r.json()["conversation_resumed"] is True
    assert len(await rows(admin, tenant)) == 1  # la re-ejecucion de la tool tras interrupt() no duplico


async def test_deleting_a_conversation_expires_its_pending_proposals_only(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, _ = actor()
    event, conv = await propose_via_chat(pclient, llm, h, rid)
    other, _ = await propose_via_chat(pclient, llm, h, rid)  # otra conversacion: no se toca
    assert (await pclient.delete(f"/api/agent/v1/conversations/{conv}", headers=h)).status_code == 204
    stored = {str(r["id"]): r["status"] for r in await rows(admin, tenant)}
    assert stored[event["proposal_id"]] == "expired" and stored[other["proposal_id"]] == "pending"
    r = await pclient.post(f"{PROPS}/{event['proposal_id']}/approve", headers=h)
    assert r.status_code == 409  # ya no es aprobable
    assert (await pclient.post(f"{PROPS}/{other['proposal_id']}/approve", headers=h)).status_code == 200


async def test_deleting_a_foreign_conversation_expires_nothing(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, _ = actor()
    _, conv = await propose_via_chat(pclient, llm, h, rid)
    h2, *_ = actor()  # otro tenant
    assert (await pclient.delete(f"/api/agent/v1/conversations/{conv}", headers=h2)).status_code == 404
    assert (await rows(admin, tenant))[0]["status"] == "pending"


# --- 6. Mensaje nuevo con un interrupt colgado en el hilo ------------------------------------------------------------


async def test_new_message_with_a_dangling_interrupt_answers_and_keeps_proposal_pending(pclient, papp, llm, actor, admin):
    h, tenant, _, rid, _ = actor()
    event, conv = await propose_via_chat(pclient, llm, h, rid)
    llm.script = [AIMessage("Claro, sigamos con otra cosa.")]
    r = await pclient.post(CHAT, json={"message": "mejor dime el horario", "conversation_id": str(conv)}, headers=h)
    assert r.status_code == 200, r.text
    names = [n for n, _ in parse_sse(r.text)]
    assert "error" not in names and names[-1] == "done", names
    # El turno nuevo parte limpio: el LLM recibe el historial sin la tool call colgada y responde (el fake no emite
    # deltas porque usa _generate; la respuesta queda en el estado del hilo).
    state = await papp.state.graph.aget_state({"configurable": {"thread_id": str(conv)}})
    last = state.values["messages"][-1]
    assert isinstance(last, AIMessage) and last.content == "Claro, sigamos con otra cosa." and not last.tool_calls
    assert not any(t.interrupts for t in state.tasks)  # el interrupt colgado se descarto; no queda nada que reanudar
    assert (await rows(admin, tenant))[0]["status"] == "pending"  # la propuesta sigue pendiente en BD
    # y aun se puede decidir: se registra la decision sin reanudar un hilo que ya siguio adelante
    r = await pclient.post(f"{PROPS}/{event['proposal_id']}/approve", headers=h)
    assert r.status_code == 200 and r.json()["status"] == "applied" and r.json()["conversation_resumed"] is False
    msgs = await admin.fetch("SELECT role, status FROM agent.messages WHERE conversation_id = $1 ORDER BY seq", conv)
    assert [m["status"] for m in msgs if m["role"] == "assistant"][-1] == "complete"


async def test_unique_index_is_per_conversation_and_treats_no_conversation_as_one(papp, actor, admin):
    from test_proposals import ProposalRepository

    _, tenant, user, rid, _ = actor()
    kw = {
        "restaurant_id": rid, "kind": "closure", "summary": "s", "before": {}, "after": {},
        "created_by": user, "tool_call_id": "call_0", "ttl": timedelta(hours=1),
    }
    conv_a, conv_b = uuid.uuid4(), uuid.uuid4()
    ids = []
    for conv in (conv_a, conv_a, conv_b, None, None):
        async with papp.state.session_factory() as s, s.begin():
            ids.append((await ProposalRepository(s, tenant).create(conversation_id=conv, **kw)).id)
    assert ids[0] == ids[1] and ids[3] == ids[4]
    assert len({ids[0], ids[2], ids[3]}) == 3
    assert len(await rows(admin, tenant)) == 3
