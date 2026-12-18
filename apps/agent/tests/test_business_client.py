"""business_client + tool de negocio: unitarios con un fake (sin red ni Nest)."""

import datetime
import uuid

import httpx2
import pytest
from agent_core_internal_client import InternalApiClient

from agent_core.agents.tools.business import make_business_tools
from agent_core.core.config import Settings
from agent_core.services.business_client import (
    BranchInfo,
    BranchMenuInfo,
    BusinessClientError,
    HttpBusinessClient,
    MenuItemInfo,
    OrganizationInfo,
    PlatformConnectionInfo,
    RestaurantDetail,
    RestaurantInfo,
    TenantInfo,
    build_business_client,
)

TENANT = uuid.uuid4()
USER = uuid.uuid4()
MISSING = uuid.uuid4()
BRANCH = uuid.uuid4()
RID = uuid.uuid4()
CTX = {"configurable": {"tenant_id": str(TENANT), "user_id": str(USER), "restaurant_id": str(RID)}}
CFG = {"configurable": {"tenant_id": str(TENANT), "user_id": str(USER)}}


class FakeBusinessClient:
    def __init__(self) -> None:
        self.calls: list[tuple[str, uuid.UUID]] = []
        self.closed = False

    async def get_tenant(self, tenant_id: uuid.UUID) -> TenantInfo:
        self.calls.append(("get_tenant", tenant_id))
        return TenantInfo(id=tenant_id, name="Taqueria El Sol", type="restaurant")

    async def list_restaurants(self, tenant_id: uuid.UUID, include_archived: bool = False) -> list[RestaurantInfo]:
        self.calls.append(("list_restaurants", tenant_id, include_archived))
        return [RestaurantInfo(id=uuid.uuid4(), name="El Sol Centro", currency="MXN", timezone="America/Mexico_City")]

    async def get_restaurant(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> RestaurantDetail:
        self.calls.append(("get_restaurant", tenant_id, restaurant_id))
        if restaurant_id == MISSING:
            raise BusinessClientError("No se encontro el restaurante (o no pertenece a este negocio).")
        return RestaurantDetail(
            id=restaurant_id, name="El Sol", currency="MXN", timezone="America/Mexico_City", archived_at=None,
            branches=[BranchInfo(id=BRANCH, name="Centro", address="Av 1", hours={"mon": []})],
        )

    async def list_platform_connections(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID):
        self.calls.append(("list_platform_connections", tenant_id, restaurant_id))
        return [PlatformConnectionInfo(
            branch_id=BRANCH, platform="uber_eats", status="connected", external_store_id="store-1",
            connected_at=None, last_sync_at=datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC), last_error=None)]

    menus: list[BranchMenuInfo] | None = None

    async def get_restaurant_menu(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, branch_id: uuid.UUID | None = None):
        self.calls.append(("get_restaurant_menu", tenant_id, restaurant_id, branch_id))
        return [m for m in (self.menus or []) if branch_id in (None, m.branch_id)]

    async def list_organizations(self, user_id: uuid.UUID, include_archived: bool = False) -> list[OrganizationInfo]:
        self.calls.append(("list_organizations", user_id, include_archived))
        return [OrganizationInfo(id=TENANT, name="Sol", type="restaurant", role="owner", restaurant_count=2, branch_count=5)]

    async def get_member_role(self, tenant_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
        self.calls.append(("get_member_role", tenant_id, user_id))
        return "owner"

    async def aclose(self) -> None:
        self.closed = True


def test_no_tools_without_client():
    assert make_business_tools(None) == []


async def test_list_restaurants_tool_uses_tenant_from_config_with_fake():
    fake = FakeBusinessClient()
    tool = {t.name: t for t in make_business_tools(fake)}["list_restaurants"]
    assert "config" not in tool.args  # RunnableConfig no se expone al LLM
    assert "tenant_id" not in tool.args
    result = await tool.ainvoke({}, config=CFG)
    assert result["tenant"] == "Taqueria El Sol"
    assert [r["name"] for r in result["restaurants"]] == ["El Sol Centro"]
    assert fake.calls == [("get_tenant", TENANT), ("list_restaurants", TENANT, False)]


async def test_tools_are_scoped_to_conversation_and_hide_ids():
    fake = FakeBusinessClient()
    tools = {t.name: t for t in make_business_tools(fake)}
    assert set(tools) == {"list_clients", "list_restaurants", "get_restaurant", "get_branch", "list_platform_connections", "get_current_context", "get_menu", "search_products"}
    for t in tools.values():
        assert not {"tenant_id", "user_id", "config"} & set(t.args)

    clients = await tools["list_clients"].ainvoke({"include_archived": True}, config=CFG)
    assert clients["clients"][0]["restaurant_count"] == 2
    await tools["list_restaurants"].ainvoke({"include_archived": True}, config=CFG)
    rid = uuid.uuid4()
    detail = await tools["get_restaurant"].ainvoke({"restaurant_id": str(rid)}, config=CFG)
    assert detail["branches"][0]["name"] == "Centro"
    assert ("list_organizations", USER, True) in fake.calls
    assert ("list_restaurants", TENANT, True) in fake.calls
    assert ("get_restaurant", TENANT, rid) in fake.calls


async def test_get_restaurant_errors_are_messages_for_the_llm():
    tool = {t.name: t for t in make_business_tools(FakeBusinessClient())}["get_restaurant"]
    missing = await tool.ainvoke({"restaurant_id": str(MISSING)}, config=CFG)
    assert "No se encontro" in missing["error"]
    bad = await tool.ainvoke({"restaurant_id": "no-es-uuid"}, config=CFG)
    assert "UUID" in bad["error"]


async def test_http_client_translates_api_errors_and_maps_new_endpoints():
    org_id = str(uuid.uuid4())
    rid = uuid.uuid4()
    branch = {"id": str(uuid.uuid4()), "restaurant_id": str(rid), "name": "Centro", "address": None,
              "hours": {"mon": [{"open": "09:00", "close": "22:00"}]}}

    def handler(request: httpx2.Request) -> httpx2.Response:
        path = request.url.path
        if path == f"/internal/users/{USER}/organizations":
            assert request.url.params.get("include_archived") == "true"
            return httpx2.Response(200, json={"items": [{
                "id": org_id, "name": "Sol", "type": "restaurant", "role": "owner", "restaurant_count": 2,
                "branch_count": 5, "archived_at": None, "created_at": "2026-01-01T00:00:00Z"}]})
        if path == f"/internal/tenants/{TENANT}/restaurants/{rid}":
            return httpx2.Response(200, json={
                "id": str(rid), "tenant_id": str(TENANT), "name": "A", "currency": "USD", "timezone": "UTC",
                "archived_at": None, "created_at": "2026-01-01T00:00:00Z", "branches": [branch]})
        if path.endswith("/restaurants") :
            return httpx2.Response(403, json={"detail": "forbidden"})
        return httpx2.Response(404, json={"detail": "nope"})

    client = HttpBusinessClient(InternalApiClient("http://api:8100", "tok", transport=httpx2.MockTransport(handler)))
    (org,) = await client.list_organizations(USER, include_archived=True)
    assert (org.name, org.role, org.type, org.restaurant_count, org.branch_count) == ("Sol", "owner", "restaurant", 2, 5)
    detail = await client.get_restaurant(TENANT, rid)
    assert detail.branches[0].name == "Centro" and detail.branches[0].hours["mon"][0]["open"] == "09:00"
    with pytest.raises(BusinessClientError, match="No se encontro el restaurante"):
        await client.get_restaurant(TENANT, uuid.uuid4())
    with pytest.raises(BusinessClientError, match="rechazo"):
        await client.list_restaurants(TENANT)
    await client.aclose()


async def test_http_business_client_maps_generated_models():
    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.headers["x-service-token"] == "tok"
        if request.url.path.endswith("/restaurants"):
            item = {"id": str(uuid.uuid4()), "tenant_id": str(TENANT), "name": "A", "currency": "USD", "timezone": "UTC", "archived_at": None}
            return httpx2.Response(200, json={"items": [item]})
        return httpx2.Response(
            200, json={"id": str(TENANT), "name": "Sol", "type": "agency", "created_at": "2026-01-01T00:00:00Z", "archived_at": None}
        )

    api = InternalApiClient("http://api:8100", "tok", transport=httpx2.MockTransport(handler))
    client = HttpBusinessClient(api)
    assert await client.get_tenant(TENANT) == TenantInfo(id=TENANT, name="Sol", type="agency")
    (r,) = await client.list_restaurants(TENANT)
    assert (r.name, r.currency, r.timezone) == ("A", "USD", "UTC")
    await client.aclose()


@pytest.mark.parametrize(("token", "expected_none"), [("", True), ("tok", False)])
async def test_build_business_client_requires_service_token(token, expected_none):
    client = build_business_client(Settings(service_token=token, api_url="http://api:8100"))
    assert (client is None) is expected_none
    if client is not None:
        await client.aclose()


async def test_get_restaurant_defaults_to_conversation_restaurant():
    fake = FakeBusinessClient()
    tool = {t.name: t for t in make_business_tools(fake)}["get_restaurant"]
    rid = uuid.uuid4()
    cfg = {"configurable": {**CFG["configurable"], "restaurant_id": str(rid)}}
    detail = await tool.ainvoke({}, config=cfg)
    assert detail["id"] == str(rid)
    assert ("get_restaurant", TENANT, rid) in fake.calls  # siempre con el tenant del config, no del modelo
    no_ctx = await tool.ainvoke({}, config=CFG)
    assert "No hay restaurante en contexto" in no_ctx["error"]


def test_graph_registers_business_tool_only_with_client(fake_llm):
    from agent_core.agents.graph import build_graph

    build_graph(llm=fake_llm)  # sin cliente: no falla
    build_graph(llm=fake_llm, business_client=FakeBusinessClient())


def _tools(clock=None):
    fake = FakeBusinessClient()
    kw = {"clock": clock} if clock else {}
    return fake, {t.name: t for t in make_business_tools(fake, **kw)}


async def test_get_branch_filters_context_restaurant_by_id_or_name():
    fake, tools = _tools()
    assert "branch_id" not in tools["get_branch"].args and "restaurant_id" not in tools["get_branch"].args
    by_name = await tools["get_branch"].ainvoke({"branch": "centro"}, config=CTX)
    by_id = await tools["get_branch"].ainvoke({"branch": str(BRANCH)}, config=CTX)
    assert by_name == by_id and by_id["address"] == "Av 1" and by_id["timezone"] == "America/Mexico_City"
    assert fake.calls[0] == ("get_restaurant", TENANT, RID)  # ids del contexto, no del modelo
    nope = await tools["get_branch"].ainvoke({"branch": "Norte"}, config=CTX)
    assert "No se encontro" in nope["error"] and "Centro" in nope["error"]
    assert "No hay restaurante" in (await tools["get_branch"].ainvoke({"branch": "x"}, config=CFG))["error"]


async def test_list_platform_connections_scoped_and_without_credentials():
    fake, tools = _tools()
    assert not {"tenant_id", "restaurant_id", "config"} & set(tools["list_platform_connections"].args)
    out = await tools["list_platform_connections"].ainvoke({}, config=CTX)
    (c,) = out["connections"]
    assert (c["branch"], c["platform"], c["status"], c["external_store_id"]) == ("Centro", "uber_eats", "connected", "store-1")
    assert ("list_platform_connections", TENANT, RID) in fake.calls
    assert not any("token" in k or "secret" in k or "credential" in k for k in c)
    assert "No hay restaurante" in (await tools["list_platform_connections"].ainvoke({}, config=CFG))["error"]


async def test_get_current_context_uses_injected_clock_and_timezone():
    clock = lambda: datetime.datetime(2026, 11, 27, 3, 30, tzinfo=datetime.UTC)
    _, tools = _tools(clock)
    out = await tools["get_current_context"].ainvoke({}, config=CTX)
    assert out["tenant"]["name"] == "Taqueria El Sol" and out["restaurant"]["name"] == "El Sol"
    assert out["timezone"] == "America/Mexico_City"
    assert out["local_date"] == "2026-11-26" and out["weekday"] == "thursday"
    assert out["local_time"].startswith("2026-11-26T21:30")
    no_rest = await tools["get_current_context"].ainvoke({}, config=CFG)
    assert no_rest["restaurant"] is None and "note" in no_rest


async def test_http_client_list_platform_connections_maps_and_translates_errors():
    bid = uuid.uuid4()

    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.url.path == f"/internal/tenants/{TENANT}/restaurants/{RID}/platform-connections"
        if request.headers.get("x-test-404"):
            return httpx2.Response(404, json={"detail": "nope"})
        return httpx2.Response(200, json={"items": [{
            "branch_id": str(bid), "platform": "rappi", "status": "error", "external_store_id": None,
            "connected_at": None, "last_sync_at": None, "last_error": "timeout"}]})

    api = InternalApiClient("http://api:8100", "tok", transport=httpx2.MockTransport(handler))
    client = HttpBusinessClient(api)
    (c,) = await client.list_platform_connections(TENANT, RID)
    assert (c.branch_id, c.platform, c.status, c.last_error) == (bid, "rappi", "error", "timeout")
    await client.aclose()

    api = InternalApiClient("http://api:8100", "tok", transport=httpx2.MockTransport(lambda r: httpx2.Response(404, json={"detail": "x"})))
    with pytest.raises(BusinessClientError, match="No se encontro las conexiones"):
        await HttpBusinessClient(api).list_platform_connections(TENANT, RID)


def _menu() -> BranchMenuInfo:
    def item(name, cat, price, desc=None):
        return MenuItemInfo(external_id=name, name=name, description=desc, category_name=cat, price=price, currency="MXN", available=None)

    return BranchMenuInfo(
        branch_id=BRANCH, platform="uber_eats", version=2, synced_at=datetime.datetime(2026, 11, 27, 20, tzinfo=datetime.UTC),
        categories=["Tacos de birria", "Bebidas"],
        items=[
            item("Orden de 3 tacos de birria", "Tacos de birria", "89.00", "Tres tacos de res"),
            item("Consomé de birria", "Tacos de birria", "45.00"),
            item("Agua de horchata", "Bebidas", "35.00"),
        ],
    )


async def test_get_menu_returns_synced_copy_scoped_to_context():
    fake, tools = _tools()
    fake.menus = [_menu()]
    assert not {"tenant_id", "restaurant_id"} & set(tools["get_menu"].args)
    out = await tools["get_menu"].ainvoke({}, config=CTX)
    (m,) = out["menus"]
    assert (m["branch"], m["platform"], m["version"], m["synced_at"]) == ("Centro", "uber_eats", 2, "2026-11-27T20:00:00+00:00")
    assert m["categories"] == ["Tacos de birria", "Bebidas"] and m["total_items"] == 3 and not m["truncated"]
    assert m["items"][0] == {
        "name": "Orden de 3 tacos de birria", "description": "Tres tacos de res", "category": "Tacos de birria",
        "price": "89.00", "currency": "MXN", "available": None,
    }
    assert ("get_restaurant_menu", TENANT, RID, None) in fake.calls  # ids del contexto, no del modelo
    by_branch = await tools["get_menu"].ainvoke({"branch": "centro"}, config=CTX)
    assert ("get_restaurant_menu", TENANT, RID, BRANCH) in fake.calls and by_branch["menus"][0]["branch_id"] == str(BRANCH)
    assert "No se encontro la sucursal" in (await tools["get_menu"].ainvoke({"branch": "Norte"}, config=CTX))["error"]
    assert "No hay restaurante" in (await tools["get_menu"].ainvoke({}, config=CFG))["error"]


async def test_get_menu_without_synced_menu_says_so_and_does_not_invent():
    _, tools = _tools()
    out = await tools["get_menu"].ainvoke({}, config=CTX)
    assert out["menus"] == [] and "Aun no hay un menu sincronizado" in out["note"]
    out = await tools["search_products"].ainvoke({"query": "birria"}, config=CTX)
    assert out["matches"] == [] and "Aun no hay un menu sincronizado" in out["note"]


async def test_get_menu_truncates_large_menus(monkeypatch):
    import agent_core.agents.tools.business as biz

    monkeypatch.setattr(biz, "MENU_MAX_ITEMS", 2)
    fake, tools = _tools()
    fake.menus = [_menu()]
    (m,) = (await tools["get_menu"].ainvoke({}, config=CTX))["menus"]
    assert len(m["items"]) == 2 and m["truncated"] and m["total_items"] == 3


async def test_search_products_ignores_accents_case_and_requires_all_words():
    fake, tools = _tools()
    fake.menus = [_menu()]
    out = await tools["search_products"].ainvoke({"query": "CONSOME"}, config=CTX)
    assert [m["name"] for m in out["matches"]] == ["Consomé de birria"]
    assert out["matches"][0]["platform"] == "uber_eats" and out["matches"][0]["branch"] == "Centro"
    assert out["matches"][0]["synced_at"] == "2026-11-27T20:00:00+00:00"
    by_cat = await tools["search_products"].ainvoke({"query": "bebidas"}, config=CTX)
    assert [m["name"] for m in by_cat["matches"]] == ["Agua de horchata"]
    two = await tools["search_products"].ainvoke({"query": "birria tacos"}, config=CTX)
    assert [m["name"] for m in two["matches"]] == ["Orden de 3 tacos de birria", "Consomé de birria"]
    none = await tools["search_products"].ainvoke({"query": "pizza"}, config=CTX)
    assert none["matches"] == [] and none["total_matches"] == 0 and "Sin coincidencias" in none["note"]
    assert "Indica que producto" in (await tools["search_products"].ainvoke({"query": "  "}, config=CTX))["error"]


async def test_http_client_get_restaurant_menu_maps_and_hides_raw():
    bid = uuid.uuid4()
    seen = {}

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen["path"], seen["query"] = request.url.path, dict(request.url.params)
        return httpx2.Response(200, json={"items": [{
            "branch_id": str(bid), "platform": "uber_eats", "version": 3, "synced_at": "2026-11-27T20:00:00.000Z",
            "categories": [{"external_id": "c2", "name": "Bebidas", "position": 1}, {"external_id": "c1", "name": "Tacos", "position": 0}],
            "items": [{"external_id": "i1", "name": "Taco", "description": None, "category_external_id": "c1",
                       "category_name": "Tacos", "price": "89.00", "currency": "MXN", "available": None}]}]})

    client = HttpBusinessClient(InternalApiClient("http://api:8100", "tok", transport=httpx2.MockTransport(handler)))
    (m,) = await client.get_restaurant_menu(TENANT, RID, bid)
    assert seen["path"] == f"/internal/tenants/{TENANT}/restaurants/{RID}/menu" and seen["query"] == {"branch_id": str(bid)}
    assert (m.branch_id, m.platform, m.version, m.categories) == (bid, "uber_eats", 3, ["Tacos", "Bebidas"])
    assert m.items[0].price == "89.00" and m.items[0].available is None
    await client.get_restaurant_menu(TENANT, RID)
    assert seen["query"] == {}  # sin branch_id no se envia el parametro
    await client.aclose()

    api = InternalApiClient("http://api:8100", "tok", transport=httpx2.MockTransport(lambda r: httpx2.Response(404, json={"detail": "x"})))
    with pytest.raises(BusinessClientError, match="No se encontro el menu del restaurante"):
        await HttpBusinessClient(api).get_restaurant_menu(TENANT, RID)
