import asyncio
import json
import uuid

import pytest

from agent_core.core.security import Principal
from agent_core.schemas.chat import ChatIn
from agent_core.services.chat import ChatService, _text_of, sse

CHAT = "/api/agent/v1/chat"


def auth(token_factory, user: uuid.UUID, tenant: uuid.UUID) -> dict:
    return {"Authorization": f"Bearer {token_factory(user, tenant)}"}


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        events.append((lines["event"], json.loads(lines["data"])))
    return events


async def messages_of(admin, conversation_id) -> list[dict]:
    rows = await admin.fetch(
        "SELECT seq, role, status, content FROM agent.messages WHERE conversation_id = $1 ORDER BY seq",
        uuid.UUID(str(conversation_id)),
    )
    return [{**dict(r), "content": json.loads(r["content"])} for r in rows]


# ---------- unitarios (LLM falso, sin red) ----------


def test_sse_format():
    assert sse("delta", {"text": "hé"}) == 'event: delta\ndata: {"text": "hé"}\n\n'


def test_text_of_ignores_non_text():
    from langchain_core.messages import AIMessageChunk, ToolMessage

    assert _text_of(AIMessageChunk(content="hola")) == "hola"
    assert _text_of(AIMessageChunk(content=[{"type": "text", "text": "a"}, {"type": "tool_use", "id": "x"}])) == "a"
    assert _text_of(ToolMessage(content="x", tool_call_id="1")) == ""


async def test_service_happy_path_unit(app, admin):
    principal = Principal(uuid.uuid4(), uuid.uuid4())
    svc = ChatService(app.state.session_factory, app.state.graph)
    turn = await svc.start_turn(ChatIn(message="hola"), principal)
    frames = [f async for f in svc.stream(turn)]
    events = parse_sse("".join(frames))
    assert [e for e, _ in events] == ["meta", "delta", "delta", "delta", "done"]
    assert "".join(d["text"] for e, d in events if e == "delta") == "Hola, soy el agente."


# ---------- e2e: SSE + persistencia + checkpoints ----------


async def test_chat_sse_persists_messages_and_checkpoints(client, admin, token_factory):
    user, tenant = uuid.uuid4(), uuid.uuid4()
    r = await client.post(
        CHAT, json={"message": "Sube 10% las hamburguesas"}, headers=auth(token_factory, user, tenant)
    )
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(r.text)
    assert [e for e, _ in events] == ["meta", "delta", "delta", "delta", "done"]
    conv_id = events[0][1]["conversation_id"]
    assert "".join(d["text"] for e, d in events if e == "delta") == "Hola, soy el agente."

    msgs = await messages_of(admin, conv_id)
    assert [(m["seq"], m["role"], m["status"]) for m in msgs] == [(1, "user", "complete"), (2, "assistant", "complete")]
    assert msgs[0]["content"] == [{"type": "text", "text": "Sube 10% las hamburguesas"}]
    assert msgs[1]["content"] == [{"type": "text", "text": "Hola, soy el agente."}]
    assert events[-1][1]["message_id"] and events[-1][1]["seq"] == 2

    conv = await admin.fetchrow("SELECT tenant_id, user_id, title FROM agent.conversations")
    assert (conv["tenant_id"], conv["user_id"]) == (tenant, user)
    assert conv["title"] == "Sube 10% las hamburguesas"
    # thread_id del checkpointer == conversation_id
    assert await admin.fetchval("SELECT count(*) FROM agent.checkpoints WHERE thread_id = $1", conv_id) > 0


async def test_chat_continues_conversation_and_graph_remembers(client, app, admin, token_factory, fake_llm):
    user, tenant = uuid.uuid4(), uuid.uuid4()
    h = auth(token_factory, user, tenant)
    first = parse_sse((await client.post(CHAT, json={"message": "uno"}, headers=h)).text)
    conv_id = first[0][1]["conversation_id"]
    second = await client.post(CHAT, json={"message": "dos", "conversation_id": conv_id}, headers=h)
    assert second.status_code == 200
    msgs = await messages_of(admin, conv_id)
    assert [(m["seq"], m["role"]) for m in msgs] == [(1, "user"), (2, "assistant"), (3, "user"), (4, "assistant")]
    # El checkpointer conserva el hilo: el segundo turno vio los mensajes previos.
    state = await app.state.graph.aget_state({"configurable": {"thread_id": conv_id}})
    assert len(state.values["messages"]) == 4
    assert len(fake_llm.calls[-1]) > 2


async def test_chat_rejects_other_users_and_tenants_conversation(client, admin, token_factory):
    user, tenant = uuid.uuid4(), uuid.uuid4()
    conv_id = parse_sse(
        (await client.post(CHAT, json={"message": "privado"}, headers=auth(token_factory, user, tenant))).text
    )[0][1]["conversation_id"]
    for other in (
        auth(token_factory, uuid.uuid4(), tenant),  # otro usuario, mismo tenant
        auth(token_factory, user, uuid.uuid4()),  # mismo usuario id, otro tenant
    ):
        r = await client.post(CHAT, json={"message": "hack", "conversation_id": conv_id}, headers=other)
        assert r.status_code == 404
        assert r.json() == {"detail": "Conversacion no encontrada"}
    assert len(await messages_of(admin, conv_id)) == 2  # nada se escribio


async def test_chat_validation_errors(client, token_factory):
    h = auth(token_factory, uuid.uuid4(), uuid.uuid4())
    assert (await client.post(CHAT, json={"message": ""}, headers=h)).status_code == 422
    assert (await client.post(CHAT, json={"message": "x", "conversation_id": "no-uuid"}, headers=h)).status_code == 422


async def test_chat_llm_failure_saves_error_status(client, admin, token_factory, fake_llm):
    fake_llm.fail_after = 1
    r = await client.post(CHAT, json={"message": "falla"}, headers=auth(token_factory, uuid.uuid4(), uuid.uuid4()))
    events = parse_sse(r.text)
    assert events[-1][0] == "error"
    conv_id = events[0][1]["conversation_id"]
    msgs = await messages_of(admin, conv_id)
    assert (msgs[1]["role"], msgs[1]["status"]) == ("assistant", "error")
    assert msgs[1]["content"] == [{"type": "text", "text": "Hola, "}]


# ---------- stream cortado ----------


@pytest.mark.filterwarnings(
    "ignore::pytest.PytestUnraisableExceptionWarning"
)  # tareas del grafo canceladas a proposito
async def test_stream_closed_midway_saves_interrupted(app, admin):
    principal = Principal(uuid.uuid4(), uuid.uuid4())
    svc = ChatService(app.state.session_factory, app.state.graph)
    turn = await svc.start_turn(ChatIn(message="largo"), principal)
    gen = svc.stream(turn)
    assert (await anext(gen)).startswith("event: meta")
    assert (await anext(gen)).startswith("event: delta")
    await gen.aclose()  # el cliente se fue
    msgs = await messages_of(admin, turn.conversation_id)
    assert [(m["role"], m["status"]) for m in msgs] == [("user", "complete"), ("assistant", "interrupted")]
    assert msgs[1]["content"] == [{"type": "text", "text": "Hola, "}]


@pytest.mark.filterwarnings("ignore::pytest.PytestUnraisableExceptionWarning")
async def test_http_client_disconnect_saves_interrupted(app, admin, token_factory, fake_llm):
    """Desconexion real a nivel ASGI mientras el LLM sigue generando."""
    fake_llm.gate = asyncio.Event()  # el LLM se queda esperando tras el primer token
    fake_llm.started = asyncio.Event()
    got_delta = asyncio.Event()
    body = json.dumps({"message": "corta"}).encode()
    token = token_factory(uuid.uuid4(), uuid.uuid4())
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": CHAT,
        "raw_path": CHAT.encode(),
        "query_string": b"",
        "headers": [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
            (b"authorization", f"Bearer {token}".encode()),
        ],
        "client": ("test", 1),
        "server": ("test", 80),
        "app": app,
    }
    sent_body = False
    chunks: list[bytes] = []

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body, "more_body": False}
        await got_delta.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        if message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))
            if b"event: delta" in message.get("body", b""):
                got_delta.set()

    task = asyncio.create_task(app(scope, receive, send))
    await asyncio.wait_for(task, timeout=10)
    assert any(b"event: delta" in c for c in chunks)

    conv = await admin.fetchrow("SELECT id FROM agent.conversations")
    # El guardado corre protegido (shield) y puede terminar un instante despues de que el servidor cierre.
    for _ in range(50):
        msgs = await messages_of(admin, conv["id"])
        if len(msgs) == 2:
            break
        await asyncio.sleep(0.1)
    assert (msgs[-1]["role"], msgs[-1]["status"]) == ("assistant", "interrupted")
    assert msgs[-1]["content"] == [{"type": "text", "text": "Hola, "}]


@pytest.mark.parametrize("path", ["/api/agent/v1/chat"])
def test_openapi_documents_chat(app, path):
    op = app.openapi()["paths"][path]["post"]
    assert op["summary"] and op["description"]
    assert {"200", "401", "404", "422"} <= set(op["responses"])
    assert "example" in op["responses"]["200"]["content"]["text/event-stream"]


def test_openapi_documents_sse_events(app):
    spec = app.openapi()
    assert spec["paths"]["/api/agent/v1/chat"]["post"]["operationId"] == "sendChatMessage"
    content = spec["paths"]["/api/agent/v1/chat"]["post"]["responses"]["200"]["content"]["text/event-stream"]
    # Contrato KAN-96: meta/delta/done/error + tool_call/tool_result/interrupt/title/usage (agent_core.schemas.chat).
    assert set(content["x-sse-events"]) == {
        "meta",
        "delta",
        "done",
        "error",
        "tool_call",
        "tool_result",
        "interrupt",
        "title",
        "usage",
    }
    schemas = spec["components"]["schemas"]
    for name in (
        "ChatMetaEvent",
        "ChatDeltaEvent",
        "ChatDoneEvent",
        "ChatErrorEvent",
        "ChatToolCallEvent",
        "ChatToolResultEvent",
        "ChatInterruptEvent",
        "ChatTitleEvent",
        "ChatUsageEvent",
    ):
        assert schemas[name]["examples"], name
    assert content["x-sse-events"]["delta"] == {"$ref": "#/components/schemas/ChatDeltaEvent"}


def test_openapi_operation_ids_are_explicit(app):
    ids = {op["operationId"] for item in app.openapi()["paths"].values() for op in item.values()}
    assert ids == {
        "getAgentHealth",
        "sendChatMessage",
        "listConversations",
        "listConversationMessages",
        "renameConversation",
        "deleteConversation",
        "editMessage",
        # KAN-105 (memorias)
        "listMemories",
        "createMemory",
        "updateMemory",
        "deleteMemory",
        # KAN-107 (propuestas)
        "listProposals",
        "getProposal",
        "approveProposal",
        "rejectProposal",
    }
