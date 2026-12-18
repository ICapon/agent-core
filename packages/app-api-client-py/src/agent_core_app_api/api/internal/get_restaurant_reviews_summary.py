from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.error_response_dto import ErrorResponseDto
from ...models.reviews_summary_dto import ReviewsSummaryDto
from ...models.validation_error_response_dto import ValidationErrorResponseDto
from ...types import UNSET, Response, Unset


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    limit: float | Unset = 10.0,
) -> dict[str, Any]:

    params: dict[str, Any] = {}

    params["from"] = from_

    params["to"] = to

    json_branch_id: str | Unset = UNSET
    if not isinstance(branch_id, Unset):
        json_branch_id = str(branch_id)
    params["branch_id"] = json_branch_id

    params["limit"] = limit

    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/analytics/reviews".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
        "params": params,
    }

    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = ReviewsSummaryDto.from_dict(response.json())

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
) -> Response[ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto]:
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
    limit: float | Unset = 10.0,
) -> Response[ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto]:
    """Calificaciones de un restaurante

     Calificacion media, distribucion, por tipo y por item (por defecto 20, max. 50). Sin texto de
    resenas. Requiere el header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        limit (float | Unset):  Default: 10.0. Example: 10.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        branch_id=branch_id,
        limit=limit,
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
    limit: float | Unset = 10.0,
) -> ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto | None:
    """Calificaciones de un restaurante

     Calificacion media, distribucion, por tipo y por item (por defecto 20, max. 50). Sin texto de
    resenas. Requiere el header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        limit (float | Unset):  Default: 10.0. Example: 10.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        client=client,
        from_=from_,
        to=to,
        branch_id=branch_id,
        limit=limit,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    from_: str | Unset = UNSET,
    to: str | Unset = UNSET,
    branch_id: UUID | Unset = UNSET,
    limit: float | Unset = 10.0,
) -> Response[ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto]:
    """Calificaciones de un restaurante

     Calificacion media, distribucion, por tipo y por item (por defecto 20, max. 50). Sin texto de
    resenas. Requiere el header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        limit (float | Unset):  Default: 10.0. Example: 10.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        from_=from_,
        to=to,
        branch_id=branch_id,
        limit=limit,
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
    limit: float | Unset = 10.0,
) -> ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto | None:
    """Calificaciones de un restaurante

     Calificacion media, distribucion, por tipo y por item (por defecto 20, max. 50). Sin texto de
    resenas. Requiere el header `X-Service-Token`. Uso interno (agente -> App API).

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        from_ (str | Unset):  Example: 2026-11-01.
        to (str | Unset):  Example: 2026-11-30.
        branch_id (UUID | Unset):
        limit (float | Unset):  Default: 10.0. Example: 10.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponseDto | ReviewsSummaryDto | ValidationErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
            from_=from_,
            to=to,
            branch_id=branch_id,
            limit=limit,
        )
    ).parsed
