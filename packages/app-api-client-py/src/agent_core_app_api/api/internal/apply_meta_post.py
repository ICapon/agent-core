from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.apply_meta_post_dto import ApplyMetaPostDto
from ...models.apply_meta_post_result_dto import ApplyMetaPostResultDto
from ...models.error_response_dto import ErrorResponseDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    body: ApplyMetaPostDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/posts".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = ApplyMetaPostResultDto.from_dict(response.json())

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
) -> Response[ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto]:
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
    body: ApplyMetaPostDto,
) -> Response[ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto]:
    """Publicar un post (texto, o foto con pie) aprobado en la Pagina de Facebook

     Publica en la Pagina seleccionada del restaurante un post que una persona YA aprobo, y lo relee para
    verificarlo. Con `media_asset_id` sube esa imagen de la biblioteca (JPG/PNG, max. 8 MB) y el texto
    es su pie de foto; si la imagen no existe, no es publicable o es de otro restaurante responde
    `unsupported` sin intentar nada. Responde 200 con `status`: `applied` (publicado y verificado),
    `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error` (Meta fallo o no se pudo
    verificar). Es idempotente por `proposal_id`: repetirlo no publica dos veces. Un intento previo sin
    confirmar devuelve `error` pidiendo revisar la Pagina. Registra la accion en auditoria. Si el
    restaurante es de otro tenant responde 404. Requiere el header `X-Service-Token`. Uso interno
    (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaPostDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        body=body,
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
    body: ApplyMetaPostDto,
) -> ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto | None:
    """Publicar un post (texto, o foto con pie) aprobado en la Pagina de Facebook

     Publica en la Pagina seleccionada del restaurante un post que una persona YA aprobo, y lo relee para
    verificarlo. Con `media_asset_id` sube esa imagen de la biblioteca (JPG/PNG, max. 8 MB) y el texto
    es su pie de foto; si la imagen no existe, no es publicable o es de otro restaurante responde
    `unsupported` sin intentar nada. Responde 200 con `status`: `applied` (publicado y verificado),
    `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error` (Meta fallo o no se pudo
    verificar). Es idempotente por `proposal_id`: repetirlo no publica dos veces. Un intento previo sin
    confirmar devuelve `error` pidiendo revisar la Pagina. Registra la accion en auditoria. Si el
    restaurante es de otro tenant responde 404. Requiere el header `X-Service-Token`. Uso interno
    (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaPostDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        client=client,
        body=body,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    body: ApplyMetaPostDto,
) -> Response[ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto]:
    """Publicar un post (texto, o foto con pie) aprobado en la Pagina de Facebook

     Publica en la Pagina seleccionada del restaurante un post que una persona YA aprobo, y lo relee para
    verificarlo. Con `media_asset_id` sube esa imagen de la biblioteca (JPG/PNG, max. 8 MB) y el texto
    es su pie de foto; si la imagen no existe, no es publicable o es de otro restaurante responde
    `unsupported` sin intentar nada. Responde 200 con `status`: `applied` (publicado y verificado),
    `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error` (Meta fallo o no se pudo
    verificar). Es idempotente por `proposal_id`: repetirlo no publica dos veces. Un intento previo sin
    confirmar devuelve `error` pidiendo revisar la Pagina. Registra la accion en auditoria. Si el
    restaurante es de otro tenant responde 404. Requiere el header `X-Service-Token`. Uso interno
    (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaPostDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        body=body,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    body: ApplyMetaPostDto,
) -> ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto | None:
    """Publicar un post (texto, o foto con pie) aprobado en la Pagina de Facebook

     Publica en la Pagina seleccionada del restaurante un post que una persona YA aprobo, y lo relee para
    verificarlo. Con `media_asset_id` sube esa imagen de la biblioteca (JPG/PNG, max. 8 MB) y el texto
    es su pie de foto; si la imagen no existe, no es publicable o es de otro restaurante responde
    `unsupported` sin intentar nada. Responde 200 con `status`: `applied` (publicado y verificado),
    `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error` (Meta fallo o no se pudo
    verificar). Es idempotente por `proposal_id`: repetirlo no publica dos veces. Un intento previo sin
    confirmar devuelve `error` pidiendo revisar la Pagina. Registra la accion en auditoria. Si el
    restaurante es de otro tenant responde 404. Requiere el header `X-Service-Token`. Uso interno
    (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaPostDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ApplyMetaPostResultDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
            body=body,
        )
    ).parsed
