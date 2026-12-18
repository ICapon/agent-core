from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.payables_dto import PayablesDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
    *,
    restaurant_id: UUID | Unset = UNSET,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    json_restaurant_id: str | Unset = UNSET
    if not isinstance(restaurant_id, Unset):
        json_restaurant_id = str(restaurant_id)
    params["restaurant_id"] = json_restaurant_id

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/reports/payables".format(
            user_id=quote(str(user_id), safe=""),
            organization_id=quote(str(organization_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | PayablesDto | None:
    if response.status_code == 200:
        response_200 = PayablesDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | PayablesDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | PayablesDto]:
    """Cuentas por pagar (consulta del agente)

     Egresos pendientes, agrupados por proveedor. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | PayablesDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        restaurant_id=restaurant_id,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | PayablesDto | None:
    """Cuentas por pagar (consulta del agente)

     Egresos pendientes, agrupados por proveedor. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | PayablesDto
    """

    return sync_detailed(
        user_id=user_id,
        organization_id=organization_id,
        client=client,
        restaurant_id=restaurant_id,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | PayablesDto]:
    """Cuentas por pagar (consulta del agente)

     Egresos pendientes, agrupados por proveedor. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | PayablesDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        restaurant_id=restaurant_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | PayablesDto | None:
    """Cuentas por pagar (consulta del agente)

     Egresos pendientes, agrupados por proveedor. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | PayablesDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            client=client,
            restaurant_id=restaurant_id,
        )
    ).parsed
