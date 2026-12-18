import uuid

import pytest

from agent_core.core.security import Principal
from agent_core.repositories.conversations import ConversationRepository
from agent_core.services.errors import NotFoundError


@pytest.fixture
def factory(app):
    return app.state.session_factory


def principal(tenant: uuid.UUID | None = None, user: uuid.UUID | None = None) -> Principal:
    return Principal(user_id=user or uuid.uuid4(), tenant_id=tenant or uuid.uuid4())


async def seed(factory, p: Principal, n_messages: int = 0, title: str = "c") -> uuid.UUID:
    async with factory() as s, s.begin():
        repo = ConversationRepository(s, p)
        conv = await repo.create(title)
        for i in range(n_messages):
            await repo.add_message(conv.id, "user" if i % 2 == 0 else "assistant", [{"type": "text", "text": str(i)}])
        return conv.id


async def test_seq_is_incremental_per_conversation(factory):
    p = principal()
    a = await seed(factory, p, 3)
    b = await seed(factory, p, 2)
    async with factory() as s:
        repo = ConversationRepository(s, p)
        assert [m.seq for m in reversed(await repo.list_messages(a, limit=10))] == [1, 2, 3]
        assert [m.seq for m in reversed(await repo.list_messages(b, limit=10))] == [1, 2]


async def test_messages_order_and_keyset_pagination(factory):
    p = principal()
    conv = await seed(factory, p, 7)
    async with factory() as s:
        repo = ConversationRepository(s, p)
        page1 = await repo.list_messages(conv, None, 3)
        assert [m.seq for m in page1] == [7, 6, 5, 4]  # limit + 1: hay mas
        page2 = await repo.list_messages(conv, page1[2].seq, 3)  # before_seq = ultimo seq mostrado
        assert [m.seq for m in page2] == [4, 3, 2, 1]
        page3 = await repo.list_messages(conv, 2, 3)
        assert [m.seq for m in page3] == [1]
        assert await repo.list_messages(conv, 1, 3) == []


async def test_conversations_ordered_by_recent_activity_with_keyset(factory):
    p = principal()
    ids = [await seed(factory, p, 1, title=f"c{i}") for i in range(5)]
    async with factory() as s, s.begin():
        # actividad nueva en la primera conversacion la sube al tope
        await ConversationRepository(s, p).add_message(ids[0], "user", [{"type": "text", "text": "x"}])
    async with factory() as s:
        repo = ConversationRepository(s, p)
        rows = await repo.list_conversations(limit=2)
        assert [c.id for c in rows] == [ids[0], ids[4], ids[3]]
        nxt = await repo.list_conversations(limit=2, cursor=(rows[1].updated_at, rows[1].id))
        assert [c.id for c in nxt] == [ids[3], ids[2], ids[1]]


async def test_isolation_by_tenant_and_user(factory):
    tenant, user = uuid.uuid4(), uuid.uuid4()
    mine = principal(tenant, user)
    conv = await seed(factory, mine, 2)
    others = [principal(tenant, uuid.uuid4()), principal(uuid.uuid4(), user), principal()]
    async with factory() as s:
        for o in others:
            repo = ConversationRepository(s, o)
            assert await repo.list_conversations() == []
            for call in (
                repo.get(conv),
                repo.list_messages(conv),
                repo.rename(conv, "x"),
                repo.delete(conv),
                repo.add_message(conv, "user", []),
            ):
                with pytest.raises(NotFoundError):
                    await call
    async with factory() as s:
        assert (await ConversationRepository(s, mine).get(conv)).title == "c"
