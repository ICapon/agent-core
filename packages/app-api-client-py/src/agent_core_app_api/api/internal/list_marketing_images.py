from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.marketing_image_list_dto import MarketingImageListDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
) -> dict[str, Any]:

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/images".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = MarketingImageListDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto]:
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
) -> Response[ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto]:
    """Imagenes de la biblioteca que se pueden publicar en Facebook

     Imagenes `ready` de tipo `marketing_post` (JPG/PNG) del cliente que son suyas o de este restaurante,
    las mas recientes primero (max. 30). El agente elige una por `id` y la pasa como `media_asset_id` a
    `applyMetaPost`. Solo metadatos: nunca bytes ni URLs. Requiere el header `X-Service-Token`. Uso
    interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto]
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
) -> ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto | None:
    """Imagenes de la biblioteca que se pueden publicar en Facebook

     Imagenes `ready` de tipo `marketing_post` (JPG/PNG) del cliente que son suyas o de este restaurante,
    las mas recientes primero (max. 30). El agente elige una por `id` y la pasa como `media_asset_id` a
    `applyMetaPost`. Solo metadatos: nunca bytes ni URLs. Requiere el header `X-Service-Token`. Uso
    interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto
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
) -> Response[ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto]:
    """Imagenes de la biblioteca que se pueden publicar en Facebook

     Imagenes `ready` de tipo `marketing_post` (JPG/PNG) del cliente que son suyas o de este restaurante,
    las mas recientes primero (max. 30). El agente elige una por `id` y la pasa como `media_asset_id` a
    `applyMetaPost`. Solo metadatos: nunca bytes ni URLs. Requiere el header `X-Service-Token`. Uso
    interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto]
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
) -> ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto | None:
    """Imagenes de la biblioteca que se pueden publicar en Facebook

     Imagenes `ready` de tipo `marketing_post` (JPG/PNG) del cliente que son suyas o de este restaurante,
    las mas recientes primero (max. 30). El agente elige una por `id` y la pasa como `media_asset_id` a
    `applyMetaPost`. Solo metadatos: nunca bytes ni URLs. Requiere el header `X-Service-Token`. Uso
    interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | MarketingImageListDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
        )
    ).parsed
