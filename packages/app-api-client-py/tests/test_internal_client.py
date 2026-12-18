import uuid

import httpx2
import pytest

from agent_core_internal_client import InternalApiClient, InternalApiError, NotFoundError, ServiceAuthError

TENANT = uuid.UUID("0b8f6a52-3f1e-4c47-9a35-6d2a1c0e9b11")
USER = uuid.UUID("7a1e9c34-52de-4f60-8a0b-3d8f2b6c4e55")
BASE = "http://api.test:8100"


def make(handler, token="tok"):
    return InternalApiClient(BASE, token, transport=httpx2.MockTransport(handler))


async def test_get_tenant_injects_token_and_parses():
    seen = {}

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen["url"] = str(request.url)
        seen["token"] = request.headers.get("x-service-token")
        seen["auth"] = request.headers.get("authorization")
        return httpx2.Response(
            200, json={"id": str(TENANT), "name": "Sol", "type": "restaurant", "created_at": "2026-01-01T00:00:00.000Z", "archived_at": None}
        )

    async with make(handler, "secret") as c:
        tenant = await c.get_tenant(TENANT)
    assert seen == {"url": f"{BASE}/internal/tenants/{TENANT}", "token": "secret", "auth": None}
    assert tenant.id == TENANT and tenant.name == "Sol" and tenant.type_.value == "restaurant"


async def test_list_restaurants_returns_items():
    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.url.path == f"/internal/tenants/{TENANT}/restaurants"
        item = {"id": str(uuid.uuid4()), "tenant_id": str(TENANT), "name": "A", "currency": "MXN", "timezone": "UTC", "archived_at": None}
        return httpx2.Response(200, json={"items": [item]})

    async with make(handler) as c:
        rows = await c.list_restaurants(TENANT)
    assert [r.name for r in rows] == ["A"]


async def test_get_membership_optional_tenant_query():
    queries = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        queries.append(dict(request.url.params))
        return httpx2.Response(200, json={"user_id": str(USER), "tenant_id": str(TENANT), "role": "owner"})

    async with make(handler) as c:
        await c.get_membership(USER)
        m = await c.get_membership(USER, TENANT)
    assert queries == [{}, {"tenant_id": str(TENANT)}]
    assert m.role.value == "owner"


@pytest.mark.parametrize(("status", "exc"), [(401, ServiceAuthError), (403, ServiceAuthError), (404, NotFoundError)])
async def test_errors_map_to_exceptions(status, exc):
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(status, json={"detail": "nope"})

    async with make(handler) as c:
        with pytest.raises(exc) as info:
            await c.get_tenant(TENANT)
    assert info.value.status_code == status and info.value.detail == "nope"


async def test_unexpected_status_raises_generic_error():
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(500, text="boom")

    async with make(handler) as c:
        with pytest.raises(InternalApiError) as info:
            await c.get_tenant(TENANT)
    assert type(info.value) is InternalApiError and info.value.status_code == 500


def test_requires_service_token():
    with pytest.raises(ValueError):
        InternalApiClient(BASE, "")


async def test_new_internal_endpoints_and_include_archived():
    rid = uuid.uuid4()
    seen = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append((request.url.path, request.url.params.get("include_archived")))
        if request.url.path.endswith(f"/restaurants/{rid}"):
            return httpx2.Response(404, json={"detail": "Restaurante no encontrado"})
        return httpx2.Response(200, json={"items": []})

    async with make(handler) as c:
        assert await c.list_user_organizations(USER, include_archived=True) == []
        assert await c.list_restaurants(TENANT) == []
        assert await c.list_restaurants(TENANT, include_archived=True) == []
        with pytest.raises(NotFoundError):
            await c.get_restaurant(TENANT, rid)
    assert seen == [
        (f"/internal/users/{USER}/organizations", "true"),
        (f"/internal/tenants/{TENANT}/restaurants", None),
        (f"/internal/tenants/{TENANT}/restaurants", "true"),
        (f"/internal/tenants/{TENANT}/restaurants/{rid}", None),
    ]


def _job(category):
    return {
        "job_type": "classify", "claim_id": str(uuid.uuid4()), "lease_expires_at": "2026-12-06T18:15:00.000Z", "attempt": 1,
        "tenant_id": str(TENANT), "document_id": str(uuid.uuid4()), "restaurant_id": None, "kind": "finance_document",
        "content_type": "application/pdf", "size_bytes": 10, "original_filename": None, "checksum_sha256": None,
        "title": None, "category": category, "period_from": None, "period_to": None, "classification_status": "pending",
    }  # fmt: skip


def test_document_job_parses_null_category():
    """Regresion: el enum nullable `category` se generaba no nulo y reventaba con `None` (hoistNullableEnums)."""
    from agent_core_app_api.models import DocumentCategory, DocumentJobDto

    assert DocumentJobDto.from_dict(_job(None)).category is None
    assert DocumentJobDto.from_dict(_job("supplier_invoice")).category == DocumentCategory.SUPPLIER_INVOICE
    assert DocumentJobDto.from_dict(_job(None)).to_dict()["category"] is None


def test_classification_update_accepts_null_category_and_error_code():
    from agent_core_app_api.models import UpdateInternalDocumentClassificationDto

    dto = UpdateInternalDocumentClassificationDto.from_dict(
        {"claim_id": str(uuid.uuid4()), "classification_status": "failed", "category": None, "error_code": None}
    )
    assert dto.to_dict().get("category") is None
