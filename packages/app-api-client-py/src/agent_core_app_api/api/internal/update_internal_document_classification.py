from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.document_job_conflict_response_dto import DocumentJobConflictResponseDto
from ...models.error_response_dto import ErrorResponseDto
from ...models.update_internal_document_classification_dto import (
    UpdateInternalDocumentClassificationDto,
)
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    document_id: UUID,
    *,
    body: UpdateInternalDocumentClassificationDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "patch",
        "url": "/internal/tenants/{tenant_id}/documents/{document_id}/classification".format(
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
    body: UpdateInternalDocumentClassificationDto,
) -> Response[
    Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    """Registrar el resultado de la clasificacion

     El agente guarda la clasificacion (`classified` o `needs_review`, `classified_by=ai`; no libera el
    claim porque aun indexa) o un error (`failed`). Con `failed` y `retryable=true` mientras queden
    intentos el documento sigue `pending` con backoff `30 s x 2^(intentos-1)` (tope 1 h); si no, queda
    `failed`. Con `retry_after_seconds` (p. ej. `error_code=quota_exceeded` por tope diario) el job se
    aplaza esa cantidad de segundos y NO consume intento (se devuelve el que sumo el claim), por lo que
    nunca acaba en `max_attempts`. Nunca sobrescribe un documento confirmado o editado por el usuario
    (409 `document_edited`, libera el claim). 409 `claim_mismatch` si el claim no es el vigente o el
    lease vencio; 409 `document_deleted` si el documento se borro. Servicio a servicio (no actua en
    nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentClassificationDto):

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
    body: UpdateInternalDocumentClassificationDto,
) -> (
    Any
    | DocumentJobConflictResponseDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    """Registrar el resultado de la clasificacion

     El agente guarda la clasificacion (`classified` o `needs_review`, `classified_by=ai`; no libera el
    claim porque aun indexa) o un error (`failed`). Con `failed` y `retryable=true` mientras queden
    intentos el documento sigue `pending` con backoff `30 s x 2^(intentos-1)` (tope 1 h); si no, queda
    `failed`. Con `retry_after_seconds` (p. ej. `error_code=quota_exceeded` por tope diario) el job se
    aplaza esa cantidad de segundos y NO consume intento (se devuelve el que sumo el claim), por lo que
    nunca acaba en `max_attempts`. Nunca sobrescribe un documento confirmado o editado por el usuario
    (409 `document_edited`, libera el claim). 409 `claim_mismatch` si el claim no es el vigente o el
    lease vencio; 409 `document_deleted` si el documento se borro. Servicio a servicio (no actua en
    nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentClassificationDto):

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
    body: UpdateInternalDocumentClassificationDto,
) -> Response[
    Any | DocumentJobConflictResponseDto | ErrorResponseDto | ValidationErrorResponseDto
]:
    """Registrar el resultado de la clasificacion

     El agente guarda la clasificacion (`classified` o `needs_review`, `classified_by=ai`; no libera el
    claim porque aun indexa) o un error (`failed`). Con `failed` y `retryable=true` mientras queden
    intentos el documento sigue `pending` con backoff `30 s x 2^(intentos-1)` (tope 1 h); si no, queda
    `failed`. Con `retry_after_seconds` (p. ej. `error_code=quota_exceeded` por tope diario) el job se
    aplaza esa cantidad de segundos y NO consume intento (se devuelve el que sumo el claim), por lo que
    nunca acaba en `max_attempts`. Nunca sobrescribe un documento confirmado o editado por el usuario
    (409 `document_edited`, libera el claim). 409 `claim_mismatch` si el claim no es el vigente o el
    lease vencio; 409 `document_deleted` si el documento se borro. Servicio a servicio (no actua en
    nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentClassificationDto):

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
    body: UpdateInternalDocumentClassificationDto,
) -> (
    Any
    | DocumentJobConflictResponseDto
    | ErrorResponseDto
    | ValidationErrorResponseDto
    | None
):
    """Registrar el resultado de la clasificacion

     El agente guarda la clasificacion (`classified` o `needs_review`, `classified_by=ai`; no libera el
    claim porque aun indexa) o un error (`failed`). Con `failed` y `retryable=true` mientras queden
    intentos el documento sigue `pending` con backoff `30 s x 2^(intentos-1)` (tope 1 h); si no, queda
    `failed`. Con `retry_after_seconds` (p. ej. `error_code=quota_exceeded` por tope diario) el job se
    aplaza esa cantidad de segundos y NO consume intento (se devuelve el que sumo el claim), por lo que
    nunca acaba en `max_attempts`. Nunca sobrescribe un documento confirmado o editado por el usuario
    (409 `document_edited`, libera el claim). 409 `claim_mismatch` si el claim no es el vigente o el
    lease vencio; 409 `document_deleted` si el documento se borro. Servicio a servicio (no actua en
    nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        body (UpdateInternalDocumentClassificationDto):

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
