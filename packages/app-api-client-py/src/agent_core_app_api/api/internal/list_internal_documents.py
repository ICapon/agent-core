from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.internal_document_list_dto import InternalDocumentListDto
from ...models.list_internal_documents_category import ListInternalDocumentsCategory
from ...models.list_internal_documents_status import ListInternalDocumentsStatus
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    tenant_id: UUID,
    *,
    category: ListInternalDocumentsCategory | Unset = UNSET,
    status: ListInternalDocumentsStatus | Unset = UNSET,
    restaurant_id: UUID | Unset = UNSET,
    period_from: str | Unset = UNSET,
    period_to: str | Unset = UNSET,
    exclude_sensitive: bool | Unset = False,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    json_category: str | Unset = UNSET
    if not isinstance(category, Unset):
        json_category = category.value

    params["category"] = json_category

    json_status: str | Unset = UNSET
    if not isinstance(status, Unset):
        json_status = status.value

    params["status"] = json_status

    json_restaurant_id: str | Unset = UNSET
    if not isinstance(restaurant_id, Unset):
        json_restaurant_id = str(restaurant_id)
    params["restaurant_id"] = json_restaurant_id

    params["period_from"] = period_from

    params["period_to"] = period_to

    params["exclude_sensitive"] = exclude_sensitive

    params["limit"] = limit

    params["offset"] = offset

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/documents".format(
            tenant_id=quote(str(tenant_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = InternalDocumentListDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    category: ListInternalDocumentsCategory | Unset = UNSET,
    status: ListInternalDocumentsStatus | Unset = UNSET,
    restaurant_id: UUID | Unset = UNSET,
    period_from: str | Unset = UNSET,
    period_to: str | Unset = UNSET,
    exclude_sensitive: bool | Unset = False,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> Response[ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto]:
    """Listar documentos de un tenant

     Lectura para el agente de IA: documentos `ready` del tenant, mas recientes primero, con filtros por
    `category`, `status` (clasificacion), `restaurant_id` y periodo (solapamiento con [`period_from`,
    `period_to`]; sin periodo no coincide) y paginacion (`limit` maximo 50, por defecto 50). Con
    `exclude_sensitive=true` se omiten `payroll`, `bank_statement` y los documentos sin categoria (aun
    sin revisar, podrian ser sensibles). Un tenant sin documentos devuelve una lista vacia; un tenant
    inexistente, 404. No incluye el archivo: para descargarlo usa `download-url`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        category (ListInternalDocumentsCategory | Unset):
        status (ListInternalDocumentsStatus | Unset):
        restaurant_id (UUID | Unset):
        period_from (str | Unset):  Example: 2026-12-01.
        period_to (str | Unset):  Example: 2026-12-31.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        category=category,
        status=status,
        restaurant_id=restaurant_id,
        period_from=period_from,
        period_to=period_to,
        exclude_sensitive=exclude_sensitive,
        limit=limit,
        offset=offset,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    category: ListInternalDocumentsCategory | Unset = UNSET,
    status: ListInternalDocumentsStatus | Unset = UNSET,
    restaurant_id: UUID | Unset = UNSET,
    period_from: str | Unset = UNSET,
    period_to: str | Unset = UNSET,
    exclude_sensitive: bool | Unset = False,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto | None:
    """Listar documentos de un tenant

     Lectura para el agente de IA: documentos `ready` del tenant, mas recientes primero, con filtros por
    `category`, `status` (clasificacion), `restaurant_id` y periodo (solapamiento con [`period_from`,
    `period_to`]; sin periodo no coincide) y paginacion (`limit` maximo 50, por defecto 50). Con
    `exclude_sensitive=true` se omiten `payroll`, `bank_statement` y los documentos sin categoria (aun
    sin revisar, podrian ser sensibles). Un tenant sin documentos devuelve una lista vacia; un tenant
    inexistente, 404. No incluye el archivo: para descargarlo usa `download-url`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        category (ListInternalDocumentsCategory | Unset):
        status (ListInternalDocumentsStatus | Unset):
        restaurant_id (UUID | Unset):
        period_from (str | Unset):  Example: 2026-12-01.
        period_to (str | Unset):  Example: 2026-12-31.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        client=client,
        category=category,
        status=status,
        restaurant_id=restaurant_id,
        period_from=period_from,
        period_to=period_to,
        exclude_sensitive=exclude_sensitive,
        limit=limit,
        offset=offset,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    category: ListInternalDocumentsCategory | Unset = UNSET,
    status: ListInternalDocumentsStatus | Unset = UNSET,
    restaurant_id: UUID | Unset = UNSET,
    period_from: str | Unset = UNSET,
    period_to: str | Unset = UNSET,
    exclude_sensitive: bool | Unset = False,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> Response[ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto]:
    """Listar documentos de un tenant

     Lectura para el agente de IA: documentos `ready` del tenant, mas recientes primero, con filtros por
    `category`, `status` (clasificacion), `restaurant_id` y periodo (solapamiento con [`period_from`,
    `period_to`]; sin periodo no coincide) y paginacion (`limit` maximo 50, por defecto 50). Con
    `exclude_sensitive=true` se omiten `payroll`, `bank_statement` y los documentos sin categoria (aun
    sin revisar, podrian ser sensibles). Un tenant sin documentos devuelve una lista vacia; un tenant
    inexistente, 404. No incluye el archivo: para descargarlo usa `download-url`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        category (ListInternalDocumentsCategory | Unset):
        status (ListInternalDocumentsStatus | Unset):
        restaurant_id (UUID | Unset):
        period_from (str | Unset):  Example: 2026-12-01.
        period_to (str | Unset):  Example: 2026-12-31.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        category=category,
        status=status,
        restaurant_id=restaurant_id,
        period_from=period_from,
        period_to=period_to,
        exclude_sensitive=exclude_sensitive,
        limit=limit,
        offset=offset,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    *,
    client: AuthenticatedClient,
    category: ListInternalDocumentsCategory | Unset = UNSET,
    status: ListInternalDocumentsStatus | Unset = UNSET,
    restaurant_id: UUID | Unset = UNSET,
    period_from: str | Unset = UNSET,
    period_to: str | Unset = UNSET,
    exclude_sensitive: bool | Unset = False,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto | None:
    """Listar documentos de un tenant

     Lectura para el agente de IA: documentos `ready` del tenant, mas recientes primero, con filtros por
    `category`, `status` (clasificacion), `restaurant_id` y periodo (solapamiento con [`period_from`,
    `period_to`]; sin periodo no coincide) y paginacion (`limit` maximo 50, por defecto 50). Con
    `exclude_sensitive=true` se omiten `payroll`, `bank_statement` y los documentos sin categoria (aun
    sin revisar, podrian ser sensibles). Un tenant sin documentos devuelve una lista vacia; un tenant
    inexistente, 404. No incluye el archivo: para descargarlo usa `download-url`. Servicio a servicio
    (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        tenant_id (UUID):  Example: 1b4e28ba-2fa1-11d2-883f-0016d3cca427.
        category (ListInternalDocumentsCategory | Unset):
        status (ListInternalDocumentsStatus | Unset):
        restaurant_id (UUID | Unset):
        period_from (str | Unset):  Example: 2026-12-01.
        period_to (str | Unset):  Example: 2026-12-31.
        exclude_sensitive (bool | Unset):  Default: False. Example: True.
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | InternalDocumentListDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            client=client,
            category=category,
            status=status,
            restaurant_id=restaurant_id,
            period_from=period_from,
            period_to=period_to,
            exclude_sensitive=exclude_sensitive,
            limit=limit,
            offset=offset,
        )
    ).parsed
