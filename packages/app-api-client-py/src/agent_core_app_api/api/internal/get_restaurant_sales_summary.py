from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.get_restaurant_sales_summary_granularity import (
    GetRestaurantSalesSummaryGranularity,
)
from ...models.sales_summary_dto import SalesSummaryDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    granularity: GetRestaurantSalesSummaryGranularity
    | Unset = GetRestaurantSalesSummaryGranularity.DAY,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    params["from"] = from_

    params["to"] = to

    json_branch_id: str | Unset = UNSET
    if not isinstance(branch_id, Unset):
        json_branch_id = str(branch_id)
    params["branch_id"] = json_branch_id

    json_granularity: str | Unset = UNSET
    if not isinstance(granularity, Unset):
        json_granularity = granularity.value

    params["granularity"] = json_granularity

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/sales".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = SalesSummaryDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto]:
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
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    granularity: GetRestaurantSalesSummaryGranularity
    | Unset = GetRestaurantSalesSummaryGranularity.DAY,
) -> Response[ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto]:
    """Resumen de ventas y comisiones de un restaurante

     Ventas brutas, promociones, comision de Uber (monto y %), reembolsos, payout neto y ticket promedio
    del periodo, con serie por dia/semana/mes. El dato viene de los reportes de Uber Eats: `data_status`
    indica si esta `settled` (asentado, reporte con mas de 72 h), `provisional` o `mixed`; quien
    responda al usuario debe decirlo. Importes en unidades menores (enteros). Requiere el header
    `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        granularity (GetRestaurantSalesSummaryGranularity | Unset):  Default:
            GetRestaurantSalesSummaryGranularity.DAY.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        branch_id=branch_id,
        granularity=granularity,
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
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    granularity: GetRestaurantSalesSummaryGranularity
    | Unset = GetRestaurantSalesSummaryGranularity.DAY,
) -> ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto | None:
    """Resumen de ventas y comisiones de un restaurante

     Ventas brutas, promociones, comision de Uber (monto y %), reembolsos, payout neto y ticket promedio
    del periodo, con serie por dia/semana/mes. El dato viene de los reportes de Uber Eats: `data_status`
    indica si esta `settled` (asentado, reporte con mas de 72 h), `provisional` o `mixed`; quien
    responda al usuario debe decirlo. Importes en unidades menores (enteros). Requiere el header
    `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        granularity (GetRestaurantSalesSummaryGranularity | Unset):  Default:
            GetRestaurantSalesSummaryGranularity.DAY.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        client=client,
        from_=from_,
        to=to,
        branch_id=branch_id,
        granularity=granularity,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    granularity: GetRestaurantSalesSummaryGranularity
    | Unset = GetRestaurantSalesSummaryGranularity.DAY,
) -> Response[ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto]:
    """Resumen de ventas y comisiones de un restaurante

     Ventas brutas, promociones, comision de Uber (monto y %), reembolsos, payout neto y ticket promedio
    del periodo, con serie por dia/semana/mes. El dato viene de los reportes de Uber Eats: `data_status`
    indica si esta `settled` (asentado, reporte con mas de 72 h), `provisional` o `mixed`; quien
    responda al usuario debe decirlo. Importes en unidades menores (enteros). Requiere el header
    `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        granularity (GetRestaurantSalesSummaryGranularity | Unset):  Default:
            GetRestaurantSalesSummaryGranularity.DAY.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        branch_id=branch_id,
        granularity=granularity,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    granularity: GetRestaurantSalesSummaryGranularity
    | Unset = GetRestaurantSalesSummaryGranularity.DAY,
) -> ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto | None:
    """Resumen de ventas y comisiones de un restaurante

     Ventas brutas, promociones, comision de Uber (monto y %), reembolsos, payout neto y ticket promedio
    del periodo, con serie por dia/semana/mes. El dato viene de los reportes de Uber Eats: `data_status`
    indica si esta `settled` (asentado, reporte con mas de 72 h), `provisional` o `mixed`; quien
    responda al usuario debe decirlo. Importes en unidades menores (enteros). Requiere el header
    `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        granularity (GetRestaurantSalesSummaryGranularity | Unset):  Default:
            GetRestaurantSalesSummaryGranularity.DAY.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | SalesSummaryDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
            from_=from_,
            to=to,
            branch_id=branch_id,
            granularity=granularity,
        )
    ).parsed
