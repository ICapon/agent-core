from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.apply_meta_comment_reply_dto import ApplyMetaCommentReplyDto
from ...models.apply_meta_comment_reply_result_dto import ApplyMetaCommentReplyResultDto
from ...models.error_response_dto import ErrorResponseDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    body: ApplyMetaCommentReplyDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/marketing/meta/comments/reply".format(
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
) -> (
    ApplyMetaCommentReplyResultDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    if response.status_code == 200:
        response_200 = ApplyMetaCommentReplyResultDto.from_dict(response.json())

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
) -> Response[
    ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto
]:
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
    body: ApplyMetaCommentReplyDto,
) -> Response[
    ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    """Responder, como la Pagina de Facebook, a un comentario (respuesta aprobada)

     Publica en Facebook, como la Pagina seleccionada del restaurante, una respuesta que una persona YA
    aprobo a un comentario (`comment_id`, el `id` de `listMetaPostComments`). Requiere el permiso
    `pages_manage_engagement`. Responde 200 con `status`: `applied` (publicada; `external_comment_id` es
    el id que devolvio Meta), `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error`
    (Meta fallo o el resultado es incierto). Es idempotente por `proposal_id`: repetirlo no responde dos
    veces. Un intento previo sin confirmar devuelve `error` pidiendo revisar el comentario. Meta rechaza
    (`error`) un comentario que no sea de un post de la Pagina, porque el token es de esa Pagina.
    Registra la accion en auditoria. Si el restaurante es de otro tenant responde 404. Requiere el
    header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaCommentReplyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto]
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
    body: ApplyMetaCommentReplyDto,
) -> (
    ApplyMetaCommentReplyResultDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    """Responder, como la Pagina de Facebook, a un comentario (respuesta aprobada)

     Publica en Facebook, como la Pagina seleccionada del restaurante, una respuesta que una persona YA
    aprobo a un comentario (`comment_id`, el `id` de `listMetaPostComments`). Requiere el permiso
    `pages_manage_engagement`. Responde 200 con `status`: `applied` (publicada; `external_comment_id` es
    el id que devolvio Meta), `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error`
    (Meta fallo o el resultado es incierto). Es idempotente por `proposal_id`: repetirlo no responde dos
    veces. Un intento previo sin confirmar devuelve `error` pidiendo revisar el comentario. Meta rechaza
    (`error`) un comentario que no sea de un post de la Pagina, porque el token es de esa Pagina.
    Registra la accion en auditoria. Si el restaurante es de otro tenant responde 404. Requiere el
    header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaCommentReplyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto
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
    body: ApplyMetaCommentReplyDto,
) -> Response[
    ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    """Responder, como la Pagina de Facebook, a un comentario (respuesta aprobada)

     Publica en Facebook, como la Pagina seleccionada del restaurante, una respuesta que una persona YA
    aprobo a un comentario (`comment_id`, el `id` de `listMetaPostComments`). Requiere el permiso
    `pages_manage_engagement`. Responde 200 con `status`: `applied` (publicada; `external_comment_id` es
    el id que devolvio Meta), `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error`
    (Meta fallo o el resultado es incierto). Es idempotente por `proposal_id`: repetirlo no responde dos
    veces. Un intento previo sin confirmar devuelve `error` pidiendo revisar el comentario. Meta rechaza
    (`error`) un comentario que no sea de un post de la Pagina, porque el token es de esa Pagina.
    Registra la accion en auditoria. Si el restaurante es de otro tenant responde 404. Requiere el
    header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaCommentReplyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto]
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
    body: ApplyMetaCommentReplyDto,
) -> (
    ApplyMetaCommentReplyResultDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    """Responder, como la Pagina de Facebook, a un comentario (respuesta aprobada)

     Publica en Facebook, como la Pagina seleccionada del restaurante, una respuesta que una persona YA
    aprobo a un comentario (`comment_id`, el `id` de `listMetaPostComments`). Requiere el permiso
    `pages_manage_engagement`. Responde 200 con `status`: `applied` (publicada; `external_comment_id` es
    el id que devolvio Meta), `unsupported` (sin conexion, permiso o Pagina; no se intento) o `error`
    (Meta fallo o el resultado es incierto). Es idempotente por `proposal_id`: repetirlo no responde dos
    veces. Un intento previo sin confirmar devuelve `error` pidiendo revisar el comentario. Meta rechaza
    (`error`) un comentario que no sea de un post de la Pagina, porque el token es de esa Pagina.
    Registra la accion en auditoria. Si el restaurante es de otro tenant responde 404. Requiere el
    header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyMetaCommentReplyDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ApplyMetaCommentReplyResultDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
            body=body,
        )
    ).parsed
