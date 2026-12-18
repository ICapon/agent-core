"""Wrapper fino sobre el cliente generado (`agent_core_app_api`): inyecta base URL y `X-Service-Token`,
y convierte las respuestas de error en excepciones tipadas. No contiene logica de negocio."""

from __future__ import annotations

import uuid
from typing import Any, Self

import httpx2

from agent_core_app_api.api.internal import (
    get_membership,
    get_restaurant,
    get_tenant,
    list_restaurants,
    list_user_organizations,
)
from agent_core_app_api.client import AuthenticatedClient
from agent_core_app_api.models import MembershipDto, RestaurantDetailDto, RestaurantDto, TenantDto, UserOrganizationDto
from agent_core_app_api.types import UNSET, Response

SERVICE_TOKEN_HEADER = "X-Service-Token"


class InternalApiError(Exception):
    """Respuesta de error (o inesperada) de la App API interna."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(f"{status_code}: {detail}")
        self.status_code = status_code
        self.detail = detail


class ServiceAuthError(InternalApiError):
    """401/403: falta o es incorrecto el token de servicio (o la App API no lo tiene configurado)."""


class NotFoundError(InternalApiError):
    """404: el recurso no existe."""


def _detail(response: Response[Any]) -> str:
    parsed = response.parsed
    detail = getattr(parsed, "detail", None)
    return str(detail) if detail else response.content.decode(errors="replace")[:200]


def _ok(response: Response[Any]) -> Any:
    status = int(response.status_code)
    if status == 200 and response.parsed is not None:
        return response.parsed
    if status in (401, 403):
        raise ServiceAuthError(status, _detail(response))
    if status == 404:
        raise NotFoundError(status, _detail(response))
    raise InternalApiError(status, _detail(response))


class InternalApiClient:
    """Cliente async de los endpoints /internal de la App API.

    `base_url` p. ej. http://api:8100. `transport` permite inyectar un `httpx2.MockTransport` en tests.
    """

    def __init__(
        self,
        base_url: str,
        service_token: str,
        *,
        timeout: float = 10.0,
        transport: httpx2.AsyncBaseTransport | None = None,
    ) -> None:
        if not service_token:
            raise ValueError("service_token es obligatorio (AGENT_CORE_SERVICE_TOKEN)")
        httpx_args: dict[str, Any] = {"transport": transport} if transport is not None else {}
        self._client = AuthenticatedClient(
            base_url=base_url.rstrip("/"),
            token=service_token,
            prefix="",
            auth_header_name=SERVICE_TOKEN_HEADER,
            timeout=httpx2.Timeout(timeout),
            httpx_args=httpx_args,
        )

    async def aclose(self) -> None:
        await self._client.get_async_httpx_client().aclose()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self.aclose()

    async def get_tenant(self, tenant_id: uuid.UUID) -> TenantDto:
        return _ok(await get_tenant.asyncio_detailed(tenant_id, client=self._client))

    async def list_restaurants(self, tenant_id: uuid.UUID, include_archived: bool = False) -> list[RestaurantDto]:
        response = await list_restaurants.asyncio_detailed(
            tenant_id, client=self._client, include_archived=True if include_archived else UNSET
        )
        return list(_ok(response).items)

    async def get_restaurant(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> RestaurantDetailDto:
        return _ok(await get_restaurant.asyncio_detailed(tenant_id, restaurant_id, client=self._client))

    async def list_user_organizations(
        self, user_id: uuid.UUID, include_archived: bool = False
    ) -> list[UserOrganizationDto]:
        response = await list_user_organizations.asyncio_detailed(
            user_id, client=self._client, include_archived=True if include_archived else UNSET
        )
        return list(_ok(response).items)

    async def get_membership(self, user_id: uuid.UUID, tenant_id: uuid.UUID | None = None) -> MembershipDto:
        response = await get_membership.asyncio_detailed(
            user_id, client=self._client, tenant_id=tenant_id if tenant_id is not None else UNSET
        )
        return _ok(response)
