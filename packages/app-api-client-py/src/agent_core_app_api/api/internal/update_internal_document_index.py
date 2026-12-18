from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.document_job_conflict_response_dto import DocumentJobConflictResponseDto
from ...models.error_response_dto import ErrorResponseDto
from ...models.update_internal_document_index_dto import UpdateInternalDocumentIndexDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    document_id: UUID,
    *,
    body: UpdateInternalDocumentIndexDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "patch",
        "url": "/internal/tenants/{tenant_id}/documents/{document_id}/index".format(
            tenant_id=quote(str(tenant_id), safe=""),
            document_id=quote(str(document_id), safe=""),
        ),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> (
    Any
    | DocumentJobConflictResponseDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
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

    if response.status_code == 409:
        response_409 = DocumentJobConflictResponseDto.from_dict(response.json())

        return response_409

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
    Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
    body: UpdateInternalDocumentIndexDto,
) -> Response[
    Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    """Registrar el estado del indexado de fragmentos

     `indexed` (con `chunk_count`) tras indexar o tras `sync_metadata`; `purged` tras borrar los
    fragmentos; ambos liberan el claim. `failed` (`error_code` por defecto `indexing_failed`,
    `retryable`) reporta un fallo de indexado SIN tocar la clasificacion: con `retryable` y mientras
    queden intentos el documento se reentrega tras un backoff como job `classify` cuyo
    `classification_status` ya no es `pending` (el worker solo reindexa, sin LLM); si no, libera el
    claim. Con `retry_after_seconds` la reentrega ocurre tras esos segundos sin consumir intento. Si el
    usuario edito el documento mientras el agente lo clasificaba/indexaba (`sync_pending` desde un claim
    `classify`) el estado queda `sync_pending` y se reentrega como `sync_metadata`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentIndexDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        document_id=document_id,
        body=body,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
    body: UpdateInternalDocumentIndexDto,
) -> (
    Any
    | DocumentJobConflictResponseDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    """Registrar el estado del indexado de fragmentos

     `indexed` (con `chunk_count`) tras indexar o tras `sync_metadata`; `purged` tras borrar los
    fragmentos; ambos liberan el claim. `failed` (`error_code` por defecto `indexing_failed`,
    `retryable`) reporta un fallo de indexado SIN tocar la clasificacion: con `retryable` y mientras
    queden intentos el documento se reentrega tras un backoff como job `classify` cuyo
    `classification_status` ya no es `pending` (el worker solo reindexa, sin LLM); si no, libera el
    claim. Con `retry_after_seconds` la reentrega ocurre tras esos segundos sin consumir intento. Si el
    usuario edito el documento mientras el agente lo clasificaba/indexaba (`sync_pending` desde un claim
    `classify`) el estado queda `sync_pending` y se reentrega como `sync_metadata`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentIndexDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        document_id=document_id,
        client=client,
        body=body,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
    body: UpdateInternalDocumentIndexDto,
) -> Response[
    Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    """Registrar el estado del indexado de fragmentos

     `indexed` (con `chunk_count`) tras indexar o tras `sync_metadata`; `purged` tras borrar los
    fragmentos; ambos liberan el claim. `failed` (`error_code` por defecto `indexing_failed`,
    `retryable`) reporta un fallo de indexado SIN tocar la clasificacion: con `retryable` y mientras
    queden intentos el documento se reentrega tras un backoff como job `classify` cuyo
    `classification_status` ya no es `pending` (el worker solo reindexa, sin LLM); si no, libera el
    claim. Con `retry_after_seconds` la reentrega ocurre tras esos segundos sin consumir intento. Si el
    usuario edito el documento mientras el agente lo clasificaba/indexaba (`sync_pending` desde un claim
    `classify`) el estado queda `sync_pending` y se reentrega como `sync_metadata`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentIndexDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        document_id=document_id,
        body=body,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
    body: UpdateInternalDocumentIndexDto,
) -> (
    Any
    | DocumentJobConflictResponseDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    """Registrar el estado del indexado de fragmentos

     `indexed` (con `chunk_count`) tras indexar o tras `sync_metadata`; `purged` tras borrar los
    fragmentos; ambos liberan el claim. `failed` (`error_code` por defecto `indexing_failed`,
    `retryable`) reporta un fallo de indexado SIN tocar la clasificacion: con `retryable` y mientras
    queden intentos el documento se reentrega tras un backoff como job `classify` cuyo
    `classification_status` ya no es `pending` (el worker solo reindexa, sin LLM); si no, libera el
    claim. Con `retry_after_seconds` la reentrega ocurre tras esos segundos sin consumir intento. Si el
    usuario edito el documento mientras el agente lo clasificaba/indexaba (`sync_pending` desde un claim
    `classify`) el estado queda `sync_pending` y se reentrega como `sync_metadata`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentIndexDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            document_id=document_id,
            client=client,
            body=body,
        )
    ).parsed
