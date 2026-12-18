from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.internal_document_dto import InternalDocumentDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    tenant_id: UUID,
    document_id: UUID,
    *,
    exclude_sensitive: bool | Unset = False,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    params["exclude_sensitive"] = exclude_sensitive

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/documents/{document_id}".format(
            tenant_id=quote(str(tenant_id), safe=""),
            document_id=quote(str(document_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = InternalDocumentDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto]:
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
    exclude_sensitive: bool | Unset = False,
) -> Response[ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto]:
    """Leer un documento de un tenant

     Metadatos de clasificacion de un documento `ready` (sin el archivo). Con `exclude_sensitive=true`
    responde 404 si el documento es `payroll`, `bank_statement` o no tiene categoria. Servicio a
    servicio (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        document_id=document_id,
        exclude_sensitive=exclude_sensitive,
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
    exclude_sensitive: bool | Unset = False,
) -> ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto | None:
    """Leer un documento de un tenant

     Metadatos de clasificacion de un documento `ready` (sin el archivo). Con `exclude_sensitive=true`
    responde 404 si el documento es `payroll`, `bank_statement` o no tiene categoria. Servicio a
    servicio (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        document_id=document_id,
        client=client,
        exclude_sensitive=exclude_sensitive,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
    exclude_sensitive: bool | Unset = False,
) -> Response[ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto]:
    """Leer un documento de un tenant

     Metadatos de clasificacion de un documento `ready` (sin el archivo). Con `exclude_sensitive=true`
    responde 404 si el documento es `payroll`, `bank_statement` o no tiene categoria. Servicio a
    servicio (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        document_id=document_id,
        exclude_sensitive=exclude_sensitive,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    document_id: UUID,
    *,
    client: AuthenticatedClient,
    exclude_sensitive: bool | Unset = False,
) -> ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto | None:
    """Leer un documento de un tenant

     Metadatos de clasificacion de un documento `ready` (sin el archivo). Con `exclude_sensitive=true`
    responde 404 si el documento es `payroll`, `bank_statement` o no tiene categoria. Servicio a
    servicio (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        document_id (UUID):  Example: 9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | InternalDocumentDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            document_id=document_id,
            client=client,
            exclude_sensitive=exclude_sensitive,
        )
    ).parsed
