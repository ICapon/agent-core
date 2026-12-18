from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.membership_dto import MembershipDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    user_id: UUID,
    *,
    tenant_id: UUID | Unset = UNSET,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    json_tenant_id: str | Unset = UNSET
    if not isinstance(tenant_id, Unset):
        json_tenant_id = str(tenant_id)
    params["tenant_id"] = json_tenant_id

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/users/{user_id}/membership".format(
            user_id=quote(str(user_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | MembershipDto | None:
    if response.status_code == 200:
        response_200 = MembershipDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | MembershipDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    tenant_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | MembershipDto]:
    """Obtener la membresia de un usuario

     Devuelve el tenant y el rol del usuario. Sin `tenant_id` devuelve su membresia mas antigua; con
    `tenant_id`, la de ese tenant. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        tenant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | MembershipDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        tenant_id=tenant_id,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    tenant_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | MembershipDto | None:
    """Obtener la membresia de un usuario

     Devuelve el tenant y el rol del usuario. Sin `tenant_id` devuelve su membresia mas antigua; con
    `tenant_id`, la de ese tenant. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        tenant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | MembershipDto
    """

    return sync_detailed(
        user_id=user_id,
        client=client,
        tenant_id=tenant_id,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    tenant_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | MembershipDto]:
    """Obtener la membresia de un usuario

     Devuelve el tenant y el rol del usuario. Sin `tenant_id` devuelve su membresia mas antigua; con
    `tenant_id`, la de ese tenant. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        tenant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | MembershipDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        tenant_id=tenant_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    tenant_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | MembershipDto | None:
    """Obtener la membresia de un usuario

     Devuelve el tenant y el rol del usuario. Sin `tenant_id` devuelve su membresia mas antigua; con
    `tenant_id`, la de ese tenant. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        tenant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | MembershipDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            client=client,
            tenant_id=tenant_id,
        )
    ).parsed
