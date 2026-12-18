from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.get_internal_finance_summary_group_by import (
    GetInternalFinanceSummaryGroupBy,
)
from ...models.summary_dto import SummaryDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    user_id: UUID,
    organization_id: UUID,
    *,
    from_: str,
    to: str,
    group_by: GetInternalFinanceSummaryGroupBy
    | Unset = GetInternalFinanceSummaryGroupBy.WEEK,
    restaurant_id: UUID | Unset = UNSET,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    params["from"] = from_

    params["to"] = to

    json_group_by: str | Unset = UNSET
    if not isinstance(group_by, Unset):
        json_group_by = group_by.value

    params["group_by"] = json_group_by

    json_restaurant_id: str | Unset = UNSET
    if not isinstance(restaurant_id, Unset):
        json_restaurant_id = str(restaurant_id)
    params["restaurant_id"] = json_restaurant_id

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/users/{user_id}/organizations/{organization_id}/finance/reports/summary".format(
            user_id=quote(str(user_id), safe=""),
            organization_id=quote(str(organization_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | SummaryDto | None:
    if response.status_code == 200:
        response_200 = SummaryDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | SummaryDto]:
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
    from_: str,
    to: str,
    group_by: GetInternalFinanceSummaryGroupBy
    | Unset = GetInternalFinanceSummaryGroupBy.WEEK,
    restaurant_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | SummaryDto]:
    """Resumen de resultados (consulta del agente)

     Mismo calculo que el endpoint publico: ingresos, egresos por grupo con % sobre venta, utilidad y
    pendientes aparte. Solo owner/admin del cliente. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        from_ (str):  Example: 2026-12-01.
        to (str):  Example: 2026-12-31.
        group_by (GetInternalFinanceSummaryGroupBy | Unset):  Default:
            GetInternalFinanceSummaryGroupBy.WEEK.
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | SummaryDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        from_=from_,
        to=to,
        group_by=group_by,
        restaurant_id=restaurant_id,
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
    from_: str,
    to: str,
    group_by: GetInternalFinanceSummaryGroupBy
    | Unset = GetInternalFinanceSummaryGroupBy.WEEK,
    restaurant_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | SummaryDto | None:
    """Resumen de resultados (consulta del agente)

     Mismo calculo que el endpoint publico: ingresos, egresos por grupo con % sobre venta, utilidad y
    pendientes aparte. Solo owner/admin del cliente. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        from_ (str):  Example: 2026-12-01.
        to (str):  Example: 2026-12-31.
        group_by (GetInternalFinanceSummaryGroupBy | Unset):  Default:
            GetInternalFinanceSummaryGroupBy.WEEK.
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | SummaryDto
    """

    return sync_detailed(
        user_id=user_id,
        organization_id=organization_id,
        client=client,
        from_=from_,
        to=to,
        group_by=group_by,
        restaurant_id=restaurant_id,
    ).parsed


async def asyncio_detailed(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    from_: str,
    to: str,
    group_by: GetInternalFinanceSummaryGroupBy
    | Unset = GetInternalFinanceSummaryGroupBy.WEEK,
    restaurant_id: UUID | Unset = UNSET,
) -> Response[ErrorResponseDto | SummaryDto]:
    """Resumen de resultados (consulta del agente)

     Mismo calculo que el endpoint publico: ingresos, egresos por grupo con % sobre venta, utilidad y
    pendientes aparte. Solo owner/admin del cliente. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        from_ (str):  Example: 2026-12-01.
        to (str):  Example: 2026-12-31.
        group_by (GetInternalFinanceSummaryGroupBy | Unset):  Default:
            GetInternalFinanceSummaryGroupBy.WEEK.
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | SummaryDto]
    """

    kwargs = _get_kwargs(
        user_id=user_id,
        organization_id=organization_id,
        from_=from_,
        to=to,
        group_by=group_by,
        restaurant_id=restaurant_id,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    user_id: UUID,
    organization_id: UUID,
    *,
    client: AuthenticatedClient,
    from_: str,
    to: str,
    group_by: GetInternalFinanceSummaryGroupBy
    | Unset = GetInternalFinanceSummaryGroupBy.WEEK,
    restaurant_id: UUID | Unset = UNSET,
) -> ErrorResponseDto | SummaryDto | None:
    """Resumen de resultados (consulta del agente)

     Mismo calculo que el endpoint publico: ingresos, egresos por grupo con % sobre venta, utilidad y
    pendientes aparte. Solo owner/admin del cliente. Actua en nombre del usuario (hereda sus permisos de
    finanzas). Requiere el header `X-Service-Token`. Uso interno.

    Args:
        user_id (UUID):
        organization_id (UUID):
        from_ (str):  Example: 2026-12-01.
        to (str):  Example: 2026-12-31.
        group_by (GetInternalFinanceSummaryGroupBy | Unset):  Default:
            GetInternalFinanceSummaryGroupBy.WEEK.
        restaurant_id (UUID | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | SummaryDto
    """

    return (
        await asyncio_detailed(
            user_id=user_id,
            organization_id=organization_id,
            client=client,
            from_=from_,
            to=to,
            group_by=group_by,
            restaurant_id=restaurant_id,
        )
    ).parsed
