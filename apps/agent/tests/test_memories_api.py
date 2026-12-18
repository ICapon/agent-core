"""KAN-105: endpoints /memories (listMemories, createMemory, updateMemory, deleteMemory).

tenant_id/user_id salen del JWT; el restaurant_id del body se valida contra el tenant (business client falso).
Aislamiento entre tenants obligatorio: nunca se ve, edita ni borra una memoria de otro tenant.
"""

import uuid

import httpx
import pytest
import pytest_asyncio

from agent_core.api.v1.memories import get_embedder_factory
from agent_core.main import create_app
from agent_core.services.business_client import BusinessClientError, BusinessNotFoundError, RestaurantDetail
from agent_core.services.embeddings import EmbeddingError, EmbeddingUnavailableError, FakeEmbeddingProvider

MEMS = "/api/agent/v1/memories"


class FakeBusiness:
    def __init__(self) -> None:
        self.owned: dict[uuid.UUID, set[uuid.UUID]] = {}
        self.fail = False

    async def get_restaurant(self, tenant_id, restaurant_id):
        if self.fail:
            raise BusinessClientError("caido")
        if restaurant_id not in self.owned.get(tenant_id, set()):
            raise BusinessNotFoundError("No se encontro el restaurante (o no pertenece a este negocio).")
        return RestaurantDetail(restaurant_id, "R", "MXN", "UTC", None, [])

    async def aclose(self) -> None: ...


@pytest.fixture
def biz():
    return FakeBusiness()


@pytest_asyncio.fixture
async def mapp(_database, fake_llm, biz):
    application = create_app(llm=fake_llm, business_client=biz)
    async with application.router.lifespan_context(application):
        yield application


@pytest_asyncio.fixture
async def mclient(mapp):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=mapp), base_url="http://test") as c:
        yield c


@pytest.fixture
def actor(token_factory, biz):
    """Usuario de un tenant con un restaurante propio: (headers, tenant, user, restaurant)."""

    def make():
        tenant, user, rid = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        biz.owned[tenant] = {rid}
        return {"Authorization": f"Bearer {token_factory(user, tenant)}"}, tenant, user, rid

    return make


async def create(client, headers, **body) -> httpx.Response:
    return await client.post(MEMS, json={"content": "Nunca subas el precio de las bebidas", **body}, headers=headers)


async def test_create_and_list(mclient, actor, admin):
    h, tenant, user, rid = actor()
    r = await create(mclient, h, restaurant_id=str(rid))
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["scope"] == "restaurant" and body["restaurant_id"] == str(rid)
    assert (body["kind"], body["created_by"], body["embedding_model"]) == ("rule", str(user), "fake-bow-v1")
    assert body["source_message_id"] is None
    assert "embedding" not in body
    row = await admin.fetchrow("SELECT tenant_id, embedding_dim FROM agent.memories WHERE id = $1", uuid.UUID(body["id"]))
    assert (row["tenant_id"], row["embedding_dim"]) == (tenant, 1536)  # tenant del JWT

    t = await mclient.post(MEMS, json={"content": "Promos solo martes", "kind": "preference"}, headers=h)
    assert t.status_code == 201 and t.json()["scope"] == "tenant"

    page = (await mclient.get(MEMS, headers=h)).json()
    assert [m["content"] for m in page["items"]] == ["Promos solo martes", "Nunca subas el precio de las bebidas"]
    assert page["next_cursor"] is None
    only_r = (await mclient.get(MEMS, params={"restaurant_id": str(rid), "include_tenant": "false"}, headers=h)).json()
    assert [m["id"] for m in only_r["items"]] == [body["id"]]
    applicable = (await mclient.get(MEMS, params={"restaurant_id": str(rid)}, headers=h)).json()
    assert len(applicable["items"]) == 2
    prefs = (await mclient.get(MEMS, params={"kind": "preference"}, headers=h)).json()
    assert [m["content"] for m in prefs["items"]] == ["Promos solo martes"]

    p1 = (await mclient.get(MEMS, params={"limit": 1}, headers=h)).json()
    assert len(p1["items"]) == 1 and p1["next_cursor"]
    p2 = (await mclient.get(MEMS, params={"limit": 1, "cursor": p1["next_cursor"]}, headers=h)).json()
    assert p2["items"][0]["id"] == body["id"] and p2["next_cursor"] is None
    assert (await mclient.get(MEMS, params={"cursor": "%%%"}, headers=h)).status_code == 422


async def test_tenant_isolation(mclient, actor, admin):
    ha, _, _, rid_a = actor()
    hb, tenant_b, _, _ = actor()
    mid = (await create(mclient, ha, restaurant_id=str(rid_a))).json()["id"]

    assert (await mclient.get(MEMS, headers=hb)).json()["items"] == []
    assert (await mclient.get(MEMS, params={"restaurant_id": str(rid_a)}, headers=hb)).json()["items"] == []
    r = await mclient.patch(f"{MEMS}/{mid}", json={"kind": "fact"}, headers=hb)
    assert r.status_code == 404 and r.json() == {"detail": "Memoria no encontrada"}
    assert (await mclient.delete(f"{MEMS}/{mid}", headers=hb)).status_code == 404
    # Crear sobre un restaurante de otro tenant: 404 y nada se guarda.
    r = await create(mclient, hb, restaurant_id=str(rid_a))
    assert r.status_code == 404 and r.json() == {"detail": "Restaurante no encontrado"}
    assert await admin.fetchval("SELECT count(*) FROM agent.memories WHERE tenant_id = $1", tenant_b) == 0
    # La de A sigue intacta.
    row = await admin.fetchrow("SELECT kind, deleted_at FROM agent.memories WHERE id = $1", uuid.UUID(mid))
    assert (row["kind"], row["deleted_at"]) == ("rule", None)


async def test_update_reembeds_and_delete_is_soft(mclient, actor, admin):
    h, *_ = actor()
    mid = (await create(mclient, h)).json()["id"]
    before = await admin.fetchval("SELECT embedding::text FROM agent.memories WHERE id = $1", uuid.UUID(mid))

    r = await mclient.patch(f"{MEMS}/{mid}", json={"kind": "fact"}, headers=h)
    assert r.status_code == 200 and r.json()["kind"] == "fact"
    assert await admin.fetchval("SELECT embedding::text FROM agent.memories WHERE id = $1", uuid.UUID(mid)) == before

    r = await mclient.patch(f"{MEMS}/{mid}", json={"content": "Los postres siempre con descuento"}, headers=h)
    assert r.status_code == 200
    out = r.json()
    assert out["content"] == "Los postres siempre con descuento" and out["updated_at"] >= out["created_at"]
    assert await admin.fetchval("SELECT embedding::text FROM agent.memories WHERE id = $1", uuid.UUID(mid)) != before

    assert (await mclient.patch(f"{MEMS}/{mid}", json={}, headers=h)).status_code == 422
    assert (await mclient.delete(f"{MEMS}/{mid}", headers=h)).status_code == 204
    assert await admin.fetchval("SELECT deleted_at IS NOT NULL FROM agent.memories WHERE id = $1", uuid.UUID(mid))
    assert (await mclient.get(MEMS, headers=h)).json()["items"] == []
    assert (await mclient.delete(f"{MEMS}/{mid}", headers=h)).status_code == 404
    assert (await mclient.patch(f"{MEMS}/{mid}", json={"kind": "rule"}, headers=h)).status_code == 404


async def test_validation_duplicates_and_quota(mclient, actor, settings, monkeypatch):
    h, *_ = actor()
    for bad in ({"content": ""}, {"content": "x" * 501}, {"content": "Avisar a ana@example.com"}, {"content": "a", "kind": "otro"}):
        assert (await mclient.post(MEMS, json=bad, headers=h)).status_code == 422, bad
    assert (await create(mclient, h)).status_code == 201
    dup = await create(mclient, h, content="nunca subas el precio de las BEBIDAS")
    assert dup.status_code == 409 and dup.json() == {"detail": "Ya existe una memoria con ese contenido en este alcance"}
    other = (await create(mclient, h, content="Otra regla")).json()["id"]
    assert (await mclient.patch(f"{MEMS}/{other}", json={"content": "Nunca subas el precio de las bebidas"}, headers=h)).status_code == 409

    monkeypatch.setattr(settings, "memory_max_per_tenant", 2)
    quota = await create(mclient, h, content="Tercera regla")
    assert quota.status_code == 409 and "limite" in quota.json()["detail"]


async def test_restaurant_and_embedding_failures(mclient, mapp, actor, biz):
    h, _, _, rid = actor()
    biz.fail = True
    assert (await create(mclient, h, restaurant_id=str(rid))).status_code == 502
    biz.fail = False

    class Down(FakeEmbeddingProvider):
        async def embed_documents(self, texts):
            raise EmbeddingError()

    def unavailable():
        raise EmbeddingUnavailableError()

    try:
        mapp.dependency_overrides[get_embedder_factory] = lambda: Down
        r = await create(mclient, h)
        assert r.status_code == 502 and "embedding" in r.json()["detail"]
        mapp.dependency_overrides[get_embedder_factory] = lambda: unavailable
        r = await create(mclient, h)
        assert r.status_code == 503 and r.json() == {"detail": "Memoria no disponible: proveedor de embeddings no configurado"}
    finally:
        mapp.dependency_overrides.clear()


async def test_restaurant_check_fails_closed_without_business_client(mclient, mapp, actor, admin):
    """Sin servicio de negocio configurado un restaurant_id no se puede verificar: 503 y nada se guarda."""
    h, tenant, _, rid = actor()
    client = mapp.state.business_client
    mapp.state.business_client = None
    try:
        r = await create(mclient, h, restaurant_id=str(rid))
        assert r.status_code == 503 and "servicio de negocio" in r.json()["detail"]
        # Sin restaurant_id (alcance tenant) no hace falta verificar nada.
        assert (await create(mclient, h)).status_code == 201
    finally:
        mapp.state.business_client = client
    assert await admin.fetchval("SELECT count(*) FROM agent.memories WHERE tenant_id = $1", tenant) == 1


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", MEMS), ("POST", MEMS), ("PATCH", f"{MEMS}/{uuid.uuid4()}"), ("DELETE", f"{MEMS}/{uuid.uuid4()}")],
)
async def test_requires_token(mclient, method, path):
    r = await mclient.request(method, path, json={"content": "x"})
    assert r.status_code == 401


def test_openapi_documents_memories(mapp):
    spec = mapp.openapi()
    ops = {
        (path, method): op
        for path, item in spec["paths"].items()
        if path.startswith(MEMS)
        for method, op in item.items()
    }
    by_id = {op["operationId"]: (key, op) for key, op in ops.items()}
    assert set(by_id) == {"listMemories", "createMemory", "updateMemory", "deleteMemory"}
    expected_errors = {
        "listMemories": {"401", "422"},
        "createMemory": {"401", "404", "409", "422", "502", "503"},
        "updateMemory": {"401", "404", "409", "422", "502", "503"},
        "deleteMemory": {"401", "404"},
    }
    for op_id, ((_, _), op) in by_id.items():
        assert op["summary"] and op["description"] and op["tags"] == ["memories"], op_id
        assert expected_errors[op_id] <= set(op["responses"]), op_id
        for code, resp in op["responses"].items():
            if code in expected_errors[op_id] - ({"422"} if op_id == "deleteMemory" else set()):
                content = resp["content"]["application/json"]
                assert "example" in content or "examples" in content, (op_id, code)
    schemas = spec["components"]["schemas"]
    for name in ("MemoryOut", "MemoryPage", "MemoryCreate", "MemoryPatch"):
        assert schemas[name].get("examples"), name
    assert by_id["createMemory"][1]["responses"]["201"]
    assert by_id["deleteMemory"][1]["responses"]["204"]
