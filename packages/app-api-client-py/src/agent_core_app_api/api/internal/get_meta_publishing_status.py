from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.meta_publishing_status_dto import MetaPublishingStatusDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
) -> dict[str, Any]:

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/publishing".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = MetaPublishingStatusDto.from_dict(response.json())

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
        response_422 = ValidationErrorResponseDto.from_dict(response.json())

        return response_422

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Response[ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto]:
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
) -> Response[ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto]:
    """Ver si se puede publicar en la Pagina de Facebook del restaurante

     Indica si el restaurante esta conectado a Meta, tiene el permiso `pages_manage_posts` y una Pagina
    seleccionada (`can_publish`/`reason`), y lo mismo para responder comentarios con el permiso
    `pages_manage_engagement` (`can_reply`/`reply_reason`). Si no, el motivo explica por que, para
    decirselo al usuario antes de proponer algo. Nunca devuelve tokens. Requiere el header `X-Service-
    Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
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
) -> ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto | None:
    """Ver si se puede publicar en la Pagina de Facebook del restaurante

     Indica si el restaurante esta conectado a Meta, tiene el permiso `pages_manage_posts` y una Pagina
    seleccionada (`can_publish`/`reason`), y lo mismo para responder comentarios con el permiso
    `pages_manage_engagement` (`can_reply`/`reply_reason`). Si no, el motivo explica por que, para
    decirselo al usuario antes de proponer algo. Nunca devuelve tokens. Requiere el header `X-Service-
    Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        client=client,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Response[ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto]:
    """Ver si se puede publicar en la Pagina de Facebook del restaurante

     Indica si el restaurante esta conectado a Meta, tiene el permiso `pages_manage_posts` y una Pagina
    seleccionada (`can_publish`/`reason`), y lo mismo para responder comentarios con el permiso
    `pages_manage_engagement` (`can_reply`/`reply_reason`). Si no, el motivo explica por que, para
    decirselo al usuario antes de proponer algo. Nunca devuelve tokens. Requiere el header `X-Service-
    Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
) -> ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto | None:
    """Ver si se puede publicar en la Pagina de Facebook del restaurante

     Indica si el restaurante esta conectado a Meta, tiene el permiso `pages_manage_posts` y una Pagina
    seleccionada (`can_publish`/`reason`), y lo mismo para responder comentarios con el permiso
    `pages_manage_engagement` (`can_reply`/`reply_reason`). Si no, el motivo explica por que, para
    decirselo al usuario antes de proponer algo. Nunca devuelve tokens. Requiere el header `X-Service-
    Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | MetaPublishingStatusDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
        )
    ).parsed
