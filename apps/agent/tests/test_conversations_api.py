import uuid

import pytest

from agent_core.core.security import Principal
from agent_core.repositories.conversations import ConversationRepository

BASE = "/api/agent/v1/conversations"


def hdr(token_factory, user, tenant) -> dict:
    return {"Authorization": f"Bearer {token_factory(user, tenant)}"}


async def seed(app, p: Principal, n: int = 3, title: str = "hola") -> uuid.UUID:
    async with app.state.session_factory() as s, s.begin():
        repo = ConversationRepository(s, p)
        conv = await repo.create(title)
        for i in range(n):
            await repo.add_message(conv.id, "user" if i % 2 == 0 else "assistant", [{"type": "text", "text": str(i)}])
        return conv.id


@pytest.fixture
def me():
    return uuid.uuid4(), uuid.uuid4()  # user, tenant


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", BASE),
        ("GET", f"{BASE}/{uuid.uuid4()}/messages"),
        ("PATCH", f"{BASE}/{uuid.uuid4()}"),
        ("DELETE", f"{BASE}/{uuid.uuid4()}"),
    ],
)
async def test_requires_token(client, method, path):
    r = await client.request(method, path, json={"title": "x"} if method == "PATCH" else None)
    assert r.status_code == 401


async def test_list_conversations_paginates_with_cursor(client, app, token_factory, me):
    user, tenant = me
    ids = [await seed(app, Principal(user, tenant), 1, title=f"c{i}") for i in range(3)]
    h = hdr(token_factory, user, tenant)
    r1 = (await client.get(BASE, params={"limit": 2}, headers=h)).json()
    assert [c["id"] for c in r1["items"]] == [str(ids[2]), str(ids[1])]
    assert r1["next_cursor"]
    r2 = (await client.get(BASE, params={"limit": 2, "cursor": r1["next_cursor"]}, headers=h)).json()
    assert [c["id"] for c in r2["items"]] == [str(ids[0])]
    assert r2["next_cursor"] is None
    bad = await client.get(BASE, params={"cursor": "basura"}, headers=h)
    assert bad.status_code == 422


async def test_messages_keyset_pagination(client, app, token_factory, me):
    user, tenant = me
    conv = await seed(app, Principal(user, tenant), 5)
    h = hdr(token_factory, user, tenant)
    p1 = (await client.get(f"{BASE}/{conv}/messages", params={"limit": 2}, headers=h)).json()
    assert [m["seq"] for m in p1["items"]] == [5, 4]
    assert p1["next_before_seq"] == 4
    p2 = (await client.get(f"{BASE}/{conv}/messages", params={"limit": 2, "before_seq": 4}, headers=h)).json()
    assert [m["seq"] for m in p2["items"]] == [3, 2]
    p3 = (await client.get(f"{BASE}/{conv}/messages", params={"limit": 2, "before_seq": 2}, headers=h)).json()
    assert [m["seq"] for m in p3["items"]] == [1]
    assert p3["next_before_seq"] is None
    assert p1["items"][0]["content"] == [{"type": "text", "text": "4"}]
    assert p1["items"][0]["status"] == "complete"


async def test_rename_and_soft_delete_remove_checkpoints(client, app, admin, token_factory, me):
    user, tenant = me
    h = hdr(token_factory, user, tenant)
    # Crea por el chat para que existan checkpoints reales del hilo
    r = await client.post("/api/agent/v1/chat", json={"message": "hola"}, headers=h)
    conv_id = uuid.UUID(r.text.split('"conversation_id": "')[1].split('"')[0])
    assert await admin.fetchval("SELECT count(*) FROM agent.checkpoints WHERE thread_id = $1", str(conv_id)) > 0

    patched = await client.patch(f"{BASE}/{conv_id}", json={"title": "Nuevo titulo"}, headers=h)
    assert patched.status_code == 200
    assert patched.json()["title"] == "Nuevo titulo"
    assert (await client.patch(f"{BASE}/{conv_id}", json={"title": ""}, headers=h)).status_code == 422

    deleted = await client.delete(f"{BASE}/{conv_id}", headers=h)
    assert deleted.status_code == 204
    # Borrado logico: los mensajes quedan hasta la purga (job de mantenimiento); los checkpoints se borran ya.
    assert await admin.fetchval("SELECT deleted_at IS NOT NULL FROM agent.conversations WHERE id = $1", conv_id)
    assert await admin.fetchval("SELECT count(*) FROM agent.messages WHERE conversation_id = $1", conv_id) > 0
    assert await admin.fetchval("SELECT count(*) FROM agent.checkpoints WHERE thread_id = $1", str(conv_id)) == 0
    assert (await client.delete(f"{BASE}/{conv_id}", headers=h)).status_code == 404
    assert (await client.get(f"{BASE}/{conv_id}/messages", headers=h)).status_code == 404
    assert (await client.patch(f"{BASE}/{conv_id}", json={"title": "x"}, headers=h)).status_code == 404
    assert conv_id not in [uuid.UUID(c["id"]) for c in (await client.get(BASE, headers=h)).json()["items"]]
    # Chatear en una conversacion borrada tampoco la resucita
    again = await client.post(
        "/api/agent/v1/chat", json={"message": "hola", "conversation_id": str(conv_id)}, headers=h
    )
    assert again.status_code == 404


async def test_cannot_access_other_tenant_or_user(client, app, admin, token_factory, me):
    user, tenant = me
    conv = await seed(app, Principal(user, tenant), 2)
    owner_h = hdr(token_factory, user, tenant)
    msg_id = (await client.get(f"{BASE}/{conv}/messages", headers=owner_h)).json()["items"][-1]["id"]
    intruders = [
        hdr(token_factory, uuid.uuid4(), tenant),  # otro usuario, mismo tenant
        hdr(token_factory, user, uuid.uuid4()),  # mismo user id, otro tenant
        hdr(token_factory, uuid.uuid4(), uuid.uuid4()),
    ]
    for h in intruders:
        assert (await client.get(BASE, headers=h)).json() == {"items": [], "next_cursor": None}
        r = await client.get(f"{BASE}/{conv}/messages", headers=h)
        assert r.status_code == 404
        assert r.json() == {"detail": "Conversacion no encontrada"}
        assert (await client.patch(f"{BASE}/{conv}", json={"title": "hack"}, headers=h)).status_code == 404
        assert (await client.patch(f"{BASE}/{conv}", json={"archived": True}, headers=h)).status_code == 404
        assert (await client.post(f"{BASE}/{conv}/messages/{msg_id}/edit", json={"text": "x"}, headers=h)).status_code == 404
        assert (await client.delete(f"{BASE}/{conv}", headers=h)).status_code == 404
    # El dueño sigue viendo todo intacto
    h = hdr(token_factory, user, tenant)
    assert len((await client.get(f"{BASE}/{conv}/messages", headers=h)).json()["items"]) == 2
    assert (await client.get(BASE, headers=h)).json()["items"][0]["title"] == "hola"


async def test_openapi_documents_conversation_endpoints(app):
    spec = app.openapi()
    for path, method in [
        (BASE, "get"),
        (f"{BASE}/{{conversation_id}}/messages", "get"),
        (f"{BASE}/{{conversation_id}}", "patch"),
        (f"{BASE}/{{conversation_id}}", "delete"),
        (f"{BASE}/{{conversation_id}}/messages/{{message_id}}/edit", "post"),
    ]:
        op = spec["paths"][path][method]
        assert op["summary"] and op["description"], (path, method)
        assert "401" in op["responses"]
    schemas = spec["components"]["schemas"]
    assert schemas["MessagePage"]["examples"] and schemas["ConversationPage"]["examples"]


async def test_rename_sets_title_source_user_and_keeps_order(client, app, token_factory, me):
    user, tenant = me
    a = await seed(app, Principal(user, tenant), 1, title="a")
    b = await seed(app, Principal(user, tenant), 1, title="b")
    h = hdr(token_factory, user, tenant)
    before = (await client.get(BASE, headers=h)).json()["items"]
    assert [c["title_source"] for c in before] == ["auto", "auto"]
    r = await client.patch(f"{BASE}/{a}", json={"title": "Renombrada"}, headers=h)
    assert r.json()["title_source"] == "user"
    after = (await client.get(BASE, headers=h)).json()["items"]
    assert [c["id"] for c in after] == [str(b), str(a)]  # renombrar no reordena
    assert (await client.patch(f"{BASE}/{a}", json={}, headers=h)).status_code == 422


async def test_archive_and_unarchive_filter_listing(client, app, token_factory, me):
    user, tenant = me
    a = await seed(app, Principal(user, tenant), 1, title="a")
    b = await seed(app, Principal(user, tenant), 1, title="b")
    h = hdr(token_factory, user, tenant)
    r = await client.patch(f"{BASE}/{a}", json={"archived": True}, headers=h)
    assert r.status_code == 200 and r.json()["archived_at"] is not None
    assert [c["id"] for c in (await client.get(BASE, headers=h)).json()["items"]] == [str(b)]
    arch = (await client.get(BASE, params={"archived": "true"}, headers=h)).json()["items"]
    assert [c["id"] for c in arch] == [str(a)]
    # Archivada sigue legible y sin purga
    assert (await client.get(f"{BASE}/{a}/messages", headers=h)).status_code == 200
    r = await client.patch(f"{BASE}/{a}", json={"archived": False}, headers=h)
    assert r.json()["archived_at"] is None
    assert len((await client.get(BASE, headers=h)).json()["items"]) == 2


async def test_archived_isolated_by_tenant(client, app, token_factory, me):
    user, tenant = me
    a = await seed(app, Principal(user, tenant), 1)
    h = hdr(token_factory, user, tenant)
    await client.patch(f"{BASE}/{a}", json={"archived": True}, headers=h)
    other = hdr(token_factory, uuid.uuid4(), tenant)
    assert (await client.get(BASE, params={"archived": "true"}, headers=other)).json()["items"] == []


async def test_edit_message_creates_branch(client, app, token_factory, me):
    user, tenant = me
    conv = await seed(app, Principal(user, tenant), 2)  # seq1 user, seq2 assistant
    h = hdr(token_factory, user, tenant)
    items = (await client.get(f"{BASE}/{conv}/messages", headers=h)).json()["items"]
    assistant, original = items[0], items[1]
    r = await client.post(f"{BASE}/{conv}/messages/{original['id']}/edit", json={"text": "editado"}, headers=h)
    assert r.status_code == 201
    new = r.json()
    assert new["seq"] == 3 and new["role"] == "user"
    assert new["parent_message_id"] == original["id"]
    assert new["content"] == [{"type": "text", "text": "editado"}]
    # El historial no muta: el original sigue igual
    items = (await client.get(f"{BASE}/{conv}/messages", headers=h)).json()["items"]
    assert [m["seq"] for m in items] == [3, 2, 1]
    assert items[2]["content"] == [{"type": "text", "text": "0"}] and items[2]["parent_message_id"] is None
    # Solo mensajes del usuario; mensaje/conversacion inexistente = 404
    bad = await client.post(f"{BASE}/{conv}/messages/{assistant['id']}/edit", json={"text": "x"}, headers=h)
    assert bad.status_code == 409
    nf = await client.post(f"{BASE}/{conv}/messages/{uuid.uuid4()}/edit", json={"text": "x"}, headers=h)
    assert nf.status_code == 404
    assert (await client.post(f"{BASE}/{conv}/messages/{original['id']}/edit", json={"text": ""}, headers=h)).status_code == 422


async def test_edit_message_from_other_conversation_is_404(client, app, token_factory, me):
    user, tenant = me
    c1 = await seed(app, Principal(user, tenant), 1)
    c2 = await seed(app, Principal(user, tenant), 1)
    h = hdr(token_factory, user, tenant)
    m2 = (await client.get(f"{BASE}/{c2}/messages", headers=h)).json()["items"][0]["id"]
    r = await client.post(f"{BASE}/{c1}/messages/{m2}/edit", json={"text": "x"}, headers=h)
    assert r.status_code == 404
