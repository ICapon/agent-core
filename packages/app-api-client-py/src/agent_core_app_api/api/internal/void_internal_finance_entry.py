from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...types import Response


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
    entry_id: UUID,
) -> dict[str, Any]:

    _kwargs: dict[str, Any] = {
        "method": "delete",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/entries/{entry_id}".format(
            user_id=quote(str(user_id), safe=""),
            organization_id=quote(str(organization_id), safe=""),
            entry_id=quote(str(entry_id), safe=""),
        ),
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Any | ErrorResponseDto | None:
    if response.status_code == 204:
        response_204 = cast(Any, None)
        return response_204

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
) -> Response[Any | ErrorResponseDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    user_id: UUID,
    organization_id: UUID,
    entry_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Response[Any | ErrorResponseDto]:
    """Anular un movimiento (canal chat)

     Anulacion logica con auditoria. El agente debe confirmarla con el usuario antes. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        entry_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[Any | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        entry_id=entry_id,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    user_id: UUID,
    organization_id: UUID,
    entry_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Any | ErrorResponseDto | None:
    """Anular un movimiento (canal chat)

     Anulacion logica con auditoria. El agente debe confirmarla con el usuario antes. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        entry_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Any | ErrorResponseDto
    """

    return sync_detailed(
        user_id=user_id,
        organization_id=organization_id,
        entry_id=entry_id,
        client=client,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    organization_id: UUID,
    entry_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Response[Any | ErrorResponseDto]:
    """Anular un movimiento (canal chat)

     Anulacion logica con auditoria. El agente debe confirmarla con el usuario antes. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        entry_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[Any | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        entry_id=entry_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    organization_id: UUID,
    entry_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Any | ErrorResponseDto | None:
    """Anular un movimiento (canal chat)

     Anulacion logica con auditoria. El agente debe confirmarla con el usuario antes. Actua en nombre del
    usuario (hereda sus permisos de finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        entry_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Any | ErrorResponseDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            entry_id=entry_id,
            client=client,
        )
    ).parsed
