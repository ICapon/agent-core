from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.restaurant_menu_dto import RestaurantMenuDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    branch_id: UUID | Unset = UNSET,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    json_branch_id: str | Unset = UNSET
    if not isinstance(branch_id, Unset):
        json_branch_id = str(branch_id)
    params["branch_id"] = json_branch_id

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/menu".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | RestaurantMenuDto | None:
    if response.status_code == 200:
        response_200 = RestaurantMenuDto.from_dict(response.json())

        return response_200

    if response.status_code == 401:
        response_401 = ErrorResponseDto.from_dict(response.json())

        return response_401

    if response.status_code == 403:
        response_403 = ErrorResponseDto.from_dict(response.json())

        return response_403

    if response.status_code == 404:
        response_404 = ErrorResponseDto.from_dict(response.json())

        return response_404

    if response.status_code == 422:
        response_422 = ErrorResponseDto.from_dict(response.json())

        return response_422

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Response[ErrorResponseDto | RestaurantMenuDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    branch_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | RestaurantMenuDto]:
    """Obtener el menu vigente de un restaurante

     Ultimo snapshot de menu por sucursal y plataforma (categorias y productos en el modelo canonico, con
    `synced_at`). No consulta a la plataforma: es lo ultimo sincronizado. Sin menus sincronizados
    devuelve lista vacia. `branch_id` limita a una sucursal. Si el restaurante es de otro tenant
    responde 404. Nunca incluye credenciales ni el payload crudo. Uso interno. Requiere el header
    `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        branch_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | RestaurantMenuDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        branch_id=branch_id,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    branch_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | RestaurantMenuDto | None:
    """Obtener el menu vigente de un restaurante

     Ultimo snapshot de menu por sucursal y plataforma (categorias y productos en el modelo canonico, con
    `synced_at`). No consulta a la plataforma: es lo ultimo sincronizado. Sin menus sincronizados
    devuelve lista vacia. `branch_id` limita a una sucursal. Si el restaurante es de otro tenant
    responde 404. Nunca incluye credenciales ni el payload crudo. Uso interno. Requiere el header
    `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        branch_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | RestaurantMenuDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        client=client,
        branch_id=branch_id,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    branch_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | RestaurantMenuDto]:
    """Obtener el menu vigente de un restaurante

     Ultimo snapshot de menu por sucursal y plataforma (categorias y productos en el modelo canonico, con
    `synced_at`). No consulta a la plataforma: es lo ultimo sincronizado. Sin menus sincronizados
    devuelve lista vacia. `branch_id` limita a una sucursal. Si el restaurante es de otro tenant
    responde 404. Nunca incluye credenciales ni el payload crudo. Uso interno. Requiere el header
    `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        branch_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | RestaurantMenuDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        branch_id=branch_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    branch_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | RestaurantMenuDto | None:
    """Obtener el menu vigente de un restaurante

     Ultimo snapshot de menu por sucursal y plataforma (categorias y productos en el modelo canonico, con
    `synced_at`). No consulta a la plataforma: es lo ultimo sincronizado. Sin menus sincronizados
    devuelve lista vacia. `branch_id` limita a una sucursal. Si el restaurante es de otro tenant
    responde 404. Nunca incluye credenciales ni el payload crudo. Uso interno. Requiere el header
    `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        branch_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | RestaurantMenuDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
            branch_id=branch_id,
        )
    ).parsed
