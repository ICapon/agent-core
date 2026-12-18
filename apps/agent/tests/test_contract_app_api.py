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


async def test_membership_and_tenant(client, account):
    user_id, tenant_id, _ = account
    membership = await client.get_membership(user_id)
    assert (membership.user_id, membership.tenant_id, membership.role.value) == (user_id, tenant_id, "owner")
    assert (await client.get_membership(user_id, tenant_id)).tenant_id == tenant_id

    tenant = await client.get_tenant(tenant_id)
    assert tenant.id == tenant_id and tenant.name


async def test_not_found(client):
    with pytest.raises(NotFoundError):
        await client.get_tenant(uuid.uuid4())


async def test_wrong_token_is_forbidden():
    async with InternalApiClient(API_URL, "definitely-wrong-token") as bad:
        with pytest.raises(ServiceAuthError) as info:
            await bad.get_tenant(uuid.uuid4())
    assert info.value.status_code == 403
