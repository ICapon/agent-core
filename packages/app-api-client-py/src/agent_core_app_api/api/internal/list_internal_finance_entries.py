from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.entry_list_dto import EntryListDto
from ...models.error_response_dto import ErrorResponseDto
from ...models.list_internal_finance_entries_source import (
    ListInternalFinanceEntriesSource,
)
from ...models.list_internal_finance_entries_status import (
    ListInternalFinanceEntriesStatus,
)
from ...models.list_internal_finance_entries_type import ListInternalFinanceEntriesType
from ...types import UNSET, Response, Unset


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
    *,
    restaurant_id: UUID | Unset = UNSET,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    type_: ListInternalFinanceEntriesType | Unset = UNSET,
    category_id: UUID | Unset = UNSET,
    status: ListInternalFinanceEntriesStatus | Unset = UNSET,
    source: ListInternalFinanceEntriesSource | Unset = UNSET,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    json_restaurant_id: str | Unset = UNSET
    if not isinstance(restaurant_id, Unset):
        json_restaurant_id = str(restaurant_id)
    params["restaurant_id"] = json_restaurant_id

    params["from"] = from_

    params["to"] = to

    json_type_: str | Unset = UNSET
    if not isinstance(type_, Unset):
        json_type_ = type_.value

    params["type"] = json_type_

    json_category_id: str | Unset = UNSET
    if not isinstance(category_id, Unset):
        json_category_id = str(category_id)
    params["category_id"] = json_category_id

    json_status: str | Unset = UNSET
    if not isinstance(status, Unset):
        json_status = status.value

    params["status"] = json_status

    json_source: str | Unset = UNSET
    if not isinstance(source, Unset):
        json_source = source.value

    params["source"] = json_source

    params["limit"] = limit

    params["offset"] = offset

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/entries".format(
            user_id=quote(str(user_id), safe=""),
            organization_id=quote(str(organization_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> EntryListDto | ErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = EntryListDto.from_dict(response.json())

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
        response_422 = ErrorResponseDto.from_dict(response.json())

        return response_422

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> Response[EntryListDto | ErrorResponseDto]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    type_: ListInternalFinanceEntriesType | Unset = UNSET,
    category_id: UUID | Unset = UNSET,
    status: ListInternalFinanceEntriesStatus | Unset = UNSET,
    source: ListInternalFinanceEntriesSource | Unset = UNSET,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> Response[EntryListDto | ErrorResponseDto]:
    """Consultar movimientos (incluye pendientes con `status=pending`)

     Mismos filtros que el endpoint publico. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):
        from_ (str | Unset):  Example: 2026-12-01.
        to (str | Unset):  Example: 2026-12-31.
        type_ (ListInternalFinanceEntriesType | Unset):
        category_id (UUID | Unset):
        status (ListInternalFinanceEntriesStatus | Unset):
        source (ListInternalFinanceEntriesSource | Unset):
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[EntryListDto | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        type_=type_,
        category_id=category_id,
        status=status,
        source=source,
        limit=limit,
        offset=offset,
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)


def sync(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    type_: ListInternalFinanceEntriesType | Unset = UNSET,
    category_id: UUID | Unset = UNSET,
    status: ListInternalFinanceEntriesStatus | Unset = UNSET,
    source: ListInternalFinanceEntriesSource | Unset = UNSET,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> EntryListDto | ErrorResponseDto | None:
    """Consultar movimientos (incluye pendientes con `status=pending`)

     Mismos filtros que el endpoint publico. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):
        from_ (str | Unset):  Example: 2026-12-01.
        to (str | Unset):  Example: 2026-12-31.
        type_ (ListInternalFinanceEntriesType | Unset):
        category_id (UUID | Unset):
        status (ListInternalFinanceEntriesStatus | Unset):
        source (ListInternalFinanceEntriesSource | Unset):
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        EntryListDto | ErrorResponseDto
    """

    return sync_detailed(
        user_id=user_id,
        organization_id=organization_id,
        client=client,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        type_=type_,
        category_id=category_id,
        status=status,
        source=source,
        limit=limit,
        offset=offset,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    type_: ListInternalFinanceEntriesType | Unset = UNSET,
    category_id: UUID | Unset = UNSET,
    status: ListInternalFinanceEntriesStatus | Unset = UNSET,
    source: ListInternalFinanceEntriesSource | Unset = UNSET,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> Response[EntryListDto | ErrorResponseDto]:
    """Consultar movimientos (incluye pendientes con `status=pending`)

     Mismos filtros que el endpoint publico. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):
        from_ (str | Unset):  Example: 2026-12-01.
        to (str | Unset):  Example: 2026-12-31.
        type_ (ListInternalFinanceEntriesType | Unset):
        category_id (UUID | Unset):
        status (ListInternalFinanceEntriesStatus | Unset):
        source (ListInternalFinanceEntriesSource | Unset):
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[EntryListDto | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        type_=type_,
        category_id=category_id,
        status=status,
        source=source,
        limit=limit,
        offset=offset,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    restaurant_id: UUID | Unset = UNSET,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    type_: ListInternalFinanceEntriesType | Unset = UNSET,
    category_id: UUID | Unset = UNSET,
    status: ListInternalFinanceEntriesStatus | Unset = UNSET,
    source: ListInternalFinanceEntriesSource | Unset = UNSET,
    limit: float | Unset = 50.0,
    offset: float | Unset = 0.0,
) -> EntryListDto | ErrorResponseDto | None:
    """Consultar movimientos (incluye pendientes con `status=pending`)

     Mismos filtros que el endpoint publico. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        restaurant_id (UUID | Unset):
        from_ (str | Unset):  Example: 2026-12-01.
        to (str | Unset):  Example: 2026-12-31.
        type_ (ListInternalFinanceEntriesType | Unset):
        category_id (UUID | Unset):
        status (ListInternalFinanceEntriesStatus | Unset):
        source (ListInternalFinanceEntriesSource | Unset):
        limit (float | Unset):  Default: 50.0.
        offset (float | Unset):  Default: 0.0.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        EntryListDto | ErrorResponseDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            client=client,
            restaurant_id=restaurant_id,
            from_=from_,
            to=to,
            type_=type_,
            category_id=category_id,
            status=status,
            source=source,
            limit=limit,
            offset=offset,
        )
    ).parsed
