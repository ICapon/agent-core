from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.user_organization_list_dto import UserOrganizationListDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    user_id: UUID,
    *,
    include_archived: bool | Unset = UNSET,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    params["include_archived"] = include_archived

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/users/{user_id}/organizations".format(
            user_id=quote(str(user_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | UserOrganizationListDto | None:
    if response.status_code == 200:
        response_200 = UserOrganizationListDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | UserOrganizationListDto]:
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
    include_archived: bool | Unset = UNSET,
) -> Response[ErrorResponseDto | UserOrganizationListDto]:
    """Listar los clientes de un usuario

     Organizaciones (clientes) a las que pertenece el usuario, con su rol y conteos de
    restaurantes/sucursales activos. Excluye archivadas salvo `include_archived=true`. Lista vacia si no
    tiene membresias; 404 si el usuario no existe. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | UserOrganizationListDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        include_archived=include_archived,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> ErrorResponseDto | UserOrganizationListDto | None:
    """Listar los clientes de un usuario

     Organizaciones (clientes) a las que pertenece el usuario, con su rol y conteos de
    restaurantes/sucursales activos. Excluye archivadas salvo `include_archived=true`. Lista vacia si no
    tiene membresias; 404 si el usuario no existe. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | UserOrganizationListDto
    """

    return sync_detailed(
        user_id=user_id,
        client=client,
        include_archived=include_archived,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> Response[ErrorResponseDto | UserOrganizationListDto]:
    """Listar los clientes de un usuario

     Organizaciones (clientes) a las que pertenece el usuario, con su rol y conteos de
    restaurantes/sucursales activos. Excluye archivadas salvo `include_archived=true`. Lista vacia si no
    tiene membresias; 404 si el usuario no existe. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | UserOrganizationListDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        include_archived=include_archived,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    *,
    client: AuthenticatedClient,
    include_archived: bool | Unset = UNSET,
) -> ErrorResponseDto | UserOrganizationListDto | None:
    """Listar los clientes de un usuario

     Organizaciones (clientes) a las que pertenece el usuario, con su rol y conteos de
    restaurantes/sucursales activos. Excluye archivadas salvo `include_archived=true`. Lista vacia si no
    tiene membresias; 404 si el usuario no existe. Uso interno. Requiere el header `X-Service-Token`.

    Args:
        user_id (UUID):
        include_archived (bool | Unset):  Example: False.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | UserOrganizationListDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            client=client,
            include_archived=include_archived,
        )
    ).parsed
