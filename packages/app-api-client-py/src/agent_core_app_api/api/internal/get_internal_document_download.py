from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.internal_document_download_dto import InternalDocumentDownloadDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    document_id: UUID,
) -> dict[str, Any]:

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/documents/{document_id}/download-url".format(
            tenant_id=quote(str(tenant_id), safe=""),
            document_id=quote(str(document_id), safe=""),
        ),
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = InternalDocumentDownloadDto.from_dict(response.json())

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

    if response.status_code == 409:
        response_409 = ErrorResponseDto.from_dict(response.json())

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
    ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto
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
) -> Response[
    ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto
]:
    """URL de descarga del original de un documento

     URL presignada GET del original (TTL `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`) y sus metadatos, para
    que el agente extraiga el texto. Servicio a servicio (no actua en nombre de un usuario). Requiere el
    header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        document_id=document_id,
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
) -> ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto | None:
    """URL de descarga del original de un documento

     URL presignada GET del original (TTL `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`) y sus metadatos, para
    que el agente extraiga el texto. Servicio a servicio (no actua en nombre de un usuario). Requiere el
    header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        document_id=document_id,
        client=client,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
) -> Response[
    ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto
]:
    """URL de descarga del original de un documento

     URL presignada GET del original (TTL `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`) y sus metadatos, para
    que el agente extraiga el texto. Servicio a servicio (no actua en nombre de un usuario). Requiere el
    header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        document_id=document_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
) -> ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto | None:
    """URL de descarga del original de un documento

     URL presignada GET del original (TTL `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`) y sus metadatos, para
    que el agente extraiga el texto. Servicio a servicio (no actua en nombre de un usuario). Requiere el
    header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | InternalDocumentDownloadDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            document_id=document_id,
            client=client,
        )
    ).parsed
