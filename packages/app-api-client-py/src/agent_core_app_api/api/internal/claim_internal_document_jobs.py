from http import HTTPStatus
from typing import Any

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.claim_document_jobs_dto import ClaimDocumentJobsDto
from ...models.document_job_list_dto import DocumentJobListDto
from ...models.error_response_dto import ErrorResponseDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    *,
    body: ClaimDocumentJobsDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/internal/documents/jobs/claim",
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = DocumentJobListDto.from_dict(response.json())

        return response_200

    if response.status_code == 401:
        response_401 = ErrorResponseDto.from_dict(response.json())

        return response_401

    if response.status_code == 403:
        response_403 = ErrorResponseDto.from_dict(response.json())

        return response_403

    if response.status_code == 422:
        response_422 = ValidationErrorResponseDto.from_dict(response.json())

        return response_422

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Response[DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    *,
    client: AuthenticatedClient,
    body: ClaimDocumentJobsDto,
) -> Response[DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto]:
    """Reclamar jobs de documentos

     El worker del agente reclama hasta `limit` jobs (cross-tenant) con `FOR UPDATE SKIP LOCKED`, seguro
    con varias instancias. Tipos: `classify` (documento `pending` y asset `ready`, respetando el
    backoff), `sync_metadata` (`index_status=sync_pending`) y `delete_index`
    (`index_status=purge_pending`). Cada job lleva un `claim_id` con lease de
    `DOCUMENTS_JOB_LEASE_SECONDS`; si vence, otro worker puede reclamarlo. Un `classify` que ya supero
    `DOCUMENTS_JOB_MAX_ATTEMPTS` se marca `failed` (`max_attempts`) en lugar de entregarse. Lista vacia
    = nada pendiente. Servicio a servicio (no actua en nombre de un usuario). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        body (ClaimDocumentJobsDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        body=body,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    *,
    client: AuthenticatedClient,
    body: ClaimDocumentJobsDto,
) -> DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto | None:
    """Reclamar jobs de documentos

     El worker del agente reclama hasta `limit` jobs (cross-tenant) con `FOR UPDATE SKIP LOCKED`, seguro
    con varias instancias. Tipos: `classify` (documento `pending` y asset `ready`, respetando el
    backoff), `sync_metadata` (`index_status=sync_pending`) y `delete_index`
    (`index_status=purge_pending`). Cada job lleva un `claim_id` con lease de
    `DOCUMENTS_JOB_LEASE_SECONDS`; si vence, otro worker puede reclamarlo. Un `classify` que ya supero
    `DOCUMENTS_JOB_MAX_ATTEMPTS` se marca `failed` (`max_attempts`) en lugar de entregarse. Lista vacia
    = nada pendiente. Servicio a servicio (no actua en nombre de un usuario). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        body (ClaimDocumentJobsDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        client=client,
        body=body,
    ).parsed


async def asyncio_detailed(
    *,
    client: AuthenticatedClient,
    body: ClaimDocumentJobsDto,
) -> Response[DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto]:
    """Reclamar jobs de documentos

     El worker del agente reclama hasta `limit` jobs (cross-tenant) con `FOR UPDATE SKIP LOCKED`, seguro
    con varias instancias. Tipos: `classify` (documento `pending` y asset `ready`, respetando el
    backoff), `sync_metadata` (`index_status=sync_pending`) y `delete_index`
    (`index_status=purge_pending`). Cada job lleva un `claim_id` con lease de
    `DOCUMENTS_JOB_LEASE_SECONDS`; si vence, otro worker puede reclamarlo. Un `classify` que ya supero
    `DOCUMENTS_JOB_MAX_ATTEMPTS` se marca `failed` (`max_attempts`) en lugar de entregarse. Lista vacia
    = nada pendiente. Servicio a servicio (no actua en nombre de un usuario). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        body (ClaimDocumentJobsDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        body=body,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    *,
    client: AuthenticatedClient,
    body: ClaimDocumentJobsDto,
) -> DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto | None:
    """Reclamar jobs de documentos

     El worker del agente reclama hasta `limit` jobs (cross-tenant) con `FOR UPDATE SKIP LOCKED`, seguro
    con varias instancias. Tipos: `classify` (documento `pending` y asset `ready`, respetando el
    backoff), `sync_metadata` (`index_status=sync_pending`) y `delete_index`
    (`index_status=purge_pending`). Cada job lleva un `claim_id` con lease de
    `DOCUMENTS_JOB_LEASE_SECONDS`; si vence, otro worker puede reclamarlo. Un `classify` que ya supero
    `DOCUMENTS_JOB_MAX_ATTEMPTS` se marca `failed` (`max_attempts`) en lugar de entregarse. Lista vacia
    = nada pendiente. Servicio a servicio (no actua en nombre de un usuario). Requiere el header
    `X-Service-Token`. Uso interno.

    Args:
        body (ClaimDocumentJobsDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        DocumentJobListDto | ErrorResponseDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            client=client,
            body=body,
        )
    ).parsed
