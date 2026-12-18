from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.create_draft_dto import CreateDraftDto
from ...models.draft_dto import DraftDto
from ...models.error_response_dto import ErrorResponseDto
from ...types import Response


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
    *,
    body: CreateDraftDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/drafts".format(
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
) -> DraftDto | ErrorResponseDto | None:
    if response.status_code == 201:
        response_201 = DraftDto.from_dict(response.json())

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

    if response.status_code == 422:
        response_422 = ErrorResponseDto.from_dict(response.json())

        return response_422

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Response[DraftDto | ErrorResponseDto]:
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
    body: CreateDraftDto,
) -> Response[DraftDto | ErrorResponseDto]:
    """Proponer movimientos (borrador por confirmar)

     Valida los movimientos (categoria del mismo tipo, referencias del cliente, montos y fechas) y guarda
    un borrador que expira en 30 minutos. NO crea movimientos: el agente debe mostrar el borrador y sus
    `warnings` y esperar la confirmacion del usuario (decision D7). Actua en nombre del usuario (hereda
    sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateDraftDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[DraftDto | ErrorResponseDto]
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
    body: CreateDraftDto,
) -> DraftDto | ErrorResponseDto | None:
    """Proponer movimientos (borrador por confirmar)

     Valida los movimientos (categoria del mismo tipo, referencias del cliente, montos y fechas) y guarda
    un borrador que expira en 30 minutos. NO crea movimientos: el agente debe mostrar el borrador y sus
    `warnings` y esperar la confirmacion del usuario (decision D7). Actua en nombre del usuario (hereda
    sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateDraftDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        DraftDto | ErrorResponseDto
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
    body: CreateDraftDto,
) -> Response[DraftDto | ErrorResponseDto]:
    """Proponer movimientos (borrador por confirmar)

     Valida los movimientos (categoria del mismo tipo, referencias del cliente, montos y fechas) y guarda
    un borrador que expira en 30 minutos. NO crea movimientos: el agente debe mostrar el borrador y sus
    `warnings` y esperar la confirmacion del usuario (decision D7). Actua en nombre del usuario (hereda
    sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateDraftDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[DraftDto | ErrorResponseDto]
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
    body: CreateDraftDto,
) -> DraftDto | ErrorResponseDto | None:
    """Proponer movimientos (borrador por confirmar)

     Valida los movimientos (categoria del mismo tipo, referencias del cliente, montos y fechas) y guarda
    un borrador que expira en 30 minutos. NO crea movimientos: el agente debe mostrar el borrador y sus
    `warnings` y esperar la confirmacion del usuario (decision D7). Actua en nombre del usuario (hereda
    sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        body (CreateDraftDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        DraftDto | ErrorResponseDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            client=client,
            body=body,
        )
    ).parsed
