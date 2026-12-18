from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.restaurant_list_dto import RestaurantListDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    tenant_id: UUID,
    *,
    include_archived: bool | Unset = UNSET,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    params["include_archived"] = include_archived

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/restaurants".format(
            tenant_id=quote(str(tenant_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | RestaurantListDto | None:
    if response.status_code == 200:
        response_200 = RestaurantListDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | RestaurantListDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> Response[ErrorResponseDto | RestaurantListDto]:
    """Listar restaurantes de un tenant

     Lista los restaurantes (marcas) del tenant, del mas antiguo al mas reciente. Oculta los archivados
    salvo `include_archived=true`. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | RestaurantListDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        include_archived=include_archived,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> ErrorResponseDto | RestaurantListDto | None:
    """Listar restaurantes de un tenant

     Lista los restaurantes (marcas) del tenant, del mas antiguo al mas reciente. Oculta los archivados
    salvo `include_archived=true`. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | RestaurantListDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        client=client,
        include_archived=include_archived,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> Response[ErrorResponseDto | RestaurantListDto]:
    """Listar restaurantes de un tenant

     Lista los restaurantes (marcas) del tenant, del mas antiguo al mas reciente. Oculta los archivados
    salvo `include_archived=true`. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | RestaurantListDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        include_archived=include_archived,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> ErrorResponseDto | RestaurantListDto | None:
    """Listar restaurantes de un tenant

     Lista los restaurantes (marcas) del tenant, del mas antiguo al mas reciente. Oculta los archivados
    salvo `include_archived=true`. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | RestaurantListDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            client=client,
            include_archived=include_archived,
        )
    ).parsed
