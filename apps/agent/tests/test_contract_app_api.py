"""Contrato agente -> App API (NestJS) real, con el cliente generado.

Se salta si no hay una App API accesible:
    CONTRACT_API_URL=http://localhost:8100 CONTRACT_SERVICE_TOKEN=<AGENT_CORE_SERVICE_TOKEN de Nest> \
        pnpm nx run agent:contract
(Nest debe correr con Postgres y migraciones aplicadas; el test crea su propio usuario/tenant por /api/v1/auth/register.)
"""

import os
import uuid

import httpx
import jwt
import pytest
from agent_core_internal_client import InternalApiClient, NotFoundError, ServiceAuthError

API_URL = os.environ.get("CONTRACT_API_URL", "").rstrip("/")
SERVICE_TOKEN = os.environ.get("CONTRACT_SERVICE_TOKEN", "contract-service-token")

pytestmark = pytest.mark.contract


@pytest.fixture(scope="module", autouse=True)
def _require_nest():
    if not API_URL:
        pytest.skip("CONTRACT_API_URL no definida: levanta la App API (pnpm nx dev api) y exporta CONTRACT_API_URL")
    try:
        httpx.get(f"{API_URL}/api/v1/health", timeout=3).raise_for_status()
    except httpx.HTTPError as exc:
        pytest.skip(f"App API no accesible en {API_URL}: {exc}")


@pytest.fixture(scope="module")
def account():
    """Registra un usuario real en Nest y devuelve (user_id, tenant_id) leidos del JWT."""
    email = f"contract-{uuid.uuid4()}@example.com"
    res = httpx.post(
        f"{API_URL}/api/v1/auth/register",
        json={"name": "Contract", "email": email, "password": "correct-horse-battery"},
        timeout=10,
    )
    assert res.status_code == 201, res.text
    token = res.cookies["agent_core_access_token"]
    claims = jwt.decode(token, options={"verify_signature": False})
    return uuid.UUID(claims["sub"]), uuid.UUID(claims["tenant_id"]), token


@pytest.fixture
async def client():
    async with InternalApiClient(API_URL, SERVICE_TOKEN) as c:
        yield c


async def test_membership_tenant_and_restaurants(client, account):
    user_id, tenant_id, _ = account
    membership = await client.get_membership(user_id)
    assert (membership.user_id, membership.tenant_id, membership.role.value) == (user_id, tenant_id, "owner")
    assert (await client.get_membership(user_id, tenant_id)).tenant_id == tenant_id

    tenant = await client.get_tenant(tenant_id)
    assert tenant.id == tenant_id and tenant.name

    assert await client.list_restaurants(tenant_id) == []


async def test_not_found(client):
    with pytest.raises(NotFoundError):
        await client.get_tenant(uuid.uuid4())


async def test_wrong_token_is_forbidden():
    async with InternalApiClient(API_URL, "definitely-wrong-token") as bad:
        with pytest.raises(ServiceAuthError) as info:
            await bad.get_tenant(uuid.uuid4())
    assert info.value.status_code == 403


@pytest.fixture(scope="module")
def seeded(account):
    """Crea por la API publica un cliente nuevo con un restaurante (2 sucursales); devuelve ids."""
    user_id, _, token = account
    res = httpx.post(
        f"{API_URL}/api/v1/restaurants",
        cookies={"agent_core_access_token": token},
        json={
            "new_organization": {"name": "Contract Group"},
            "name": "Contract Taqueria",
            "currency": "MXN",
            "timezone": "America/Mexico_City",
            "branches": [{"name": "Centro", "address": "Av. Juarez 100"}, {"name": "Norte"}],
        },
        timeout=10,
    )
    assert res.status_code == 201, res.text
    body = res.json()
    return user_id, uuid.UUID(body["organization_id"]), uuid.UUID(body["id"]), token


async def test_business_client_clients_restaurants_and_detail(seeded):
    from agent_core.services.business_client import BusinessClientError, HttpBusinessClient

    user_id, org_id, restaurant_id, token = seeded
    async with InternalApiClient(API_URL, SERVICE_TOKEN) as api:
        biz = HttpBusinessClient(api)
        orgs = await biz.list_organizations(user_id)
        mine = next(o for o in orgs if o.id == org_id)
        assert (mine.name, mine.role, mine.restaurant_count, mine.branch_count) == ("Contract Group", "owner", 1, 2)

        assert [r.id for r in await biz.list_restaurants(org_id)] == [restaurant_id]
        detail = await biz.get_restaurant(org_id, restaurant_id)
        assert detail.name == "Contract Taqueria" and sorted(b.name for b in detail.branches) == ["Centro", "Norte"]

        # archivar: desaparece del listado por defecto y aparece con include_archived
        async with httpx.AsyncClient(cookies={"agent_core_access_token": token}, timeout=10) as http:
            res = await http.patch(f"{API_URL}/api/v1/restaurants/{restaurant_id}", json={"archived": True})
        assert res.status_code == 200, res.text
        assert await biz.list_restaurants(org_id) == []
        (archived,) = await biz.list_restaurants(org_id, include_archived=True)
        assert archived.archived_at is not None

        # restaurante de otro tenant / inexistente -> mensaje util, no excepcion cruda
        with pytest.raises(BusinessClientError, match="No se encontro el restaurante"):
            await biz.get_restaurant(uuid.uuid4(), restaurant_id)
        with pytest.raises(BusinessClientError, match="No se encontro el restaurante"):
            await biz.get_restaurant(org_id, uuid.uuid4())


async def test_tools_end_to_end_against_real_api(seeded):
    from agent_core.agents.tools.business import make_business_tools
    from agent_core.services.business_client import HttpBusinessClient

    user_id, org_id, _, _ = seeded
    async with InternalApiClient(API_URL, SERVICE_TOKEN) as api:
        tools = {t.name: t for t in make_business_tools(HttpBusinessClient(api))}
        cfg = {"configurable": {"tenant_id": str(org_id), "user_id": str(user_id)}}
        clients = await tools["list_clients"].ainvoke({}, config=cfg)
        assert any(c["id"] == str(org_id) for c in clients["clients"])
        missing = await tools["get_restaurant"].ainvoke({"restaurant_id": str(uuid.uuid4())}, config=cfg)
        assert "No se encontro" in missing["error"]


async def test_restaurant_menu_contract_empty_isolated_and_tools(seeded):
    """KAN-139/140: el endpoint de menu responde (vacio sin sync), aisla tenants y las tools no inventan productos."""
    from agent_core.agents.tools.business import make_business_tools
    from agent_core.services.business_client import BusinessClientError, HttpBusinessClient

    user_id, org_id, restaurant_id, _ = seeded
    async with InternalApiClient(API_URL, SERVICE_TOKEN) as api:
        biz = HttpBusinessClient(api)
        assert await biz.get_restaurant_menu(org_id, restaurant_id) == []
        detail = await biz.get_restaurant(org_id, restaurant_id)
        assert await biz.get_restaurant_menu(org_id, restaurant_id, detail.branches[0].id) == []
        with pytest.raises(BusinessClientError, match="No se encontro el menu del restaurante"):
            await biz.get_restaurant_menu(uuid.uuid4(), restaurant_id)  # otro tenant

        tools = {t.name: t for t in make_business_tools(biz)}
        cfg = {"configurable": {"tenant_id": str(org_id), "user_id": str(user_id), "restaurant_id": str(restaurant_id)}}
        out = await tools["search_products"].ainvoke({"query": "birria"}, config=cfg)
        assert out["matches"] == [] and "Aun no hay un menu sincronizado" in out["note"]
        assert (await tools["get_menu"].ainvoke({}, config=cfg))["menus"] == []
