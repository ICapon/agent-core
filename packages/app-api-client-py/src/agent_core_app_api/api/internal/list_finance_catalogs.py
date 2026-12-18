from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.finance_catalogs_dto import FinanceCatalogsDto
from ...types import Response


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
) -> dict[str, Any]:

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/catalogs".format(
            user_id=quote(str(user_id), safe=""),
            organization_id=quote(str(organization_id), safe=""),
        ),
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | FinanceCatalogsDto | None:
    if response.status_code == 200:
        response_200 = FinanceCatalogsDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | FinanceCatalogsDto]:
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
) -> Response[ErrorResponseDto | FinanceCatalogsDto]:
    """Catalogos de finanzas para el agente

     Categorias, metodos de pago y contrapartes activos del cliente, para resolver lo que dice el
    usuario. Actua en nombre del usuario (hereda sus permisos de finanzas). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | FinanceCatalogsDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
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
) -> ErrorResponseDto | FinanceCatalogsDto | None:
    """Catalogos de finanzas para el agente

     Categorias, metodos de pago y contrapartes activos del cliente, para resolver lo que dice el
    usuario. Actua en nombre del usuario (hereda sus permisos de finanzas). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | FinanceCatalogsDto
    """

    return sync_detailed(
        user_id=user_id,
        organization_id=organization_id,
        client=client,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Response[ErrorResponseDto | FinanceCatalogsDto]:
    """Catalogos de finanzas para el agente

     Categorias, metodos de pago y contrapartes activos del cliente, para resolver lo que dice el
    usuario. Actua en nombre del usuario (hereda sus permisos de finanzas). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | FinanceCatalogsDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
) -> ErrorResponseDto | FinanceCatalogsDto | None:
    """Catalogos de finanzas para el agente

     Categorias, metodos de pago y contrapartes activos del cliente, para resolver lo que dice el
    usuario. Actua en nombre del usuario (hereda sus permisos de finanzas). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | FinanceCatalogsDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            client=client,
        )
    ).parsed
