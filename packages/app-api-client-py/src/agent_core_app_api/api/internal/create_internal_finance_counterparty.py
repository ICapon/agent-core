from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.counterparty_dto import CounterpartyDto
from ...models.create_counterparty_dto import CreateCounterpartyDto
from ...models.error_response_dto import ErrorResponseDto
from ...types import Response


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
    *,
    body: CreateCounterpartyDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/counterparties".format(
            user_id=quote(str(user_id), safe=""),
            organization_id=quote(str(organization_id), safe=""),
        ),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> CounterpartyDto | ErrorResponseDto | None:
    if response.status_code == 201:
        response_201 = CounterpartyDto.from_dict(response.json())

        return response_201

    if response.status_code == 401:
        response_401 = ErrorResponseDto.from_dict(response.json())

        return response_401

    if response.status_code == 403:
        response_403 = ErrorResponseDto.from_dict(response.json())

        return response_403

    if response.status_code == 404:
        response_404 = ErrorResponseDto.from_dict(response.json())

        return response_404

    if response.status_code == 409:
        response_409 = ErrorResponseDto.from_dict(response.json())

        return response_409

    if response.status_code == 422:
        response_422 = ErrorResponseDto.from_dict(response.json())

        return response_422

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Response[CounterpartyDto | ErrorResponseDto]:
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
    body: CreateCounterpartyDto,
) -> Response[CounterpartyDto | ErrorResponseDto]:
    """Crear una contraparte nueva (proveedor al vuelo)

     Para cuando el usuario menciona un proveedor que no existe en el catalogo. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateCounterpartyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[CounterpartyDto | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        body=body,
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
    body: CreateCounterpartyDto,
) -> CounterpartyDto | ErrorResponseDto | None:
    """Crear una contraparte nueva (proveedor al vuelo)

     Para cuando el usuario menciona un proveedor que no existe en el catalogo. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateCounterpartyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        CounterpartyDto | ErrorResponseDto
    """

    return sync_detailed(
        user_id=user_id,
        organization_id=organization_id,
        client=client,
        body=body,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    body: CreateCounterpartyDto,
) -> Response[CounterpartyDto | ErrorResponseDto]:
    """Crear una contraparte nueva (proveedor al vuelo)

     Para cuando el usuario menciona un proveedor que no existe en el catalogo. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateCounterpartyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[CounterpartyDto | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        body=body,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    body: CreateCounterpartyDto,
) -> CounterpartyDto | ErrorResponseDto | None:
    """Crear una contraparte nueva (proveedor al vuelo)

     Para cuando el usuario menciona un proveedor que no existe en el catalogo. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateCounterpartyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        CounterpartyDto | ErrorResponseDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            client=client,
            body=body,
        )
    ).parsed
