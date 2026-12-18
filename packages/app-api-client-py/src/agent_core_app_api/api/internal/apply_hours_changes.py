from http import HTTPStatus
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx2

from ... import errors
from ...client import AuthenticatedClient, Client
from ...models.apply_hours_changes_dto import ApplyHoursChangesDto
from ...models.apply_hours_changes_result_dto import ApplyHoursChangesResultDto
from ...models.error_response_dto import ErrorResponseDto
from ...types import Response


def _get_kwargs(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    body: ApplyHoursChangesDto,
) -> dict[str, Any]:
    headers: dict[str, Any] = {}

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/internal/tenants/{tenant_id}/restaurants/{restaurant_id}/hours/changes".format(
            tenant_id=quote(str(tenant_id), safe=""),
            restaurant_id=quote(str(restaurant_id), safe=""),
        ),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs


def _parse_response(
    *, client: AuthenticatedClient | Client, response: httpx2.Response
) -> ApplyHoursChangesResultDto | ErrorResponseDto | None:
    if response.status_code == 200:
        response_200 = ApplyHoursChangesResultDto.from_dict(response.json())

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
) -> Response[ApplyHoursChangesResultDto | ErrorResponseDto]:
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
    body: ApplyHoursChangesDto,
) -> Response[ApplyHoursChangesResultDto | ErrorResponseDto]:
    """Publicar horarios especiales y cierres aprobados

     Publica en la plataforma (hoy Uber Eats) horarios especiales de un dia o cierres de varios dias que
    una persona YA aprobo. Por sucursal: lee los horarios vigentes, les suma los nuevos (la plataforma
    sobreescribe el conjunto completo), publica y vuelve a leer para verificar cada fecha. Responde 200
    con un resultado por cambio, en orden (un fallo no aborta los demas). Es idempotente: repetir un
    cambio ya publicado devuelve `applied`. Una sucursal sin conexion a Uber Eats devuelve `unsupported`
    sin fallar. Si el restaurante es de otro tenant responde 404. Maximo 20 cambios. Uso interno.
    Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyHoursChangesDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ApplyHoursChangesResultDto | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        body=body,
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
    body: ApplyHoursChangesDto,
) -> ApplyHoursChangesResultDto | ErrorResponseDto | None:
    """Publicar horarios especiales y cierres aprobados

     Publica en la plataforma (hoy Uber Eats) horarios especiales de un dia o cierres de varios dias que
    una persona YA aprobo. Por sucursal: lee los horarios vigentes, les suma los nuevos (la plataforma
    sobreescribe el conjunto completo), publica y vuelve a leer para verificar cada fecha. Responde 200
    con un resultado por cambio, en orden (un fallo no aborta los demas). Es idempotente: repetir un
    cambio ya publicado devuelve `applied`. Una sucursal sin conexion a Uber Eats devuelve `unsupported`
    sin fallar. Si el restaurante es de otro tenant responde 404. Maximo 20 cambios. Uso interno.
    Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyHoursChangesDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ApplyHoursChangesResultDto | ErrorResponseDto
    """

    return sync_detailed(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        client=client,
        body=body,
    ).parsed


async def asyncio_detailed(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    body: ApplyHoursChangesDto,
) -> Response[ApplyHoursChangesResultDto | ErrorResponseDto]:
    """Publicar horarios especiales y cierres aprobados

     Publica en la plataforma (hoy Uber Eats) horarios especiales de un dia o cierres de varios dias que
    una persona YA aprobo. Por sucursal: lee los horarios vigentes, les suma los nuevos (la plataforma
    sobreescribe el conjunto completo), publica y vuelve a leer para verificar cada fecha. Responde 200
    con un resultado por cambio, en orden (un fallo no aborta los demas). Es idempotente: repetir un
    cambio ya publicado devuelve `applied`. Una sucursal sin conexion a Uber Eats devuelve `unsupported`
    sin fallar. Si el restaurante es de otro tenant responde 404. Maximo 20 cambios. Uso interno.
    Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyHoursChangesDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ApplyHoursChangesResultDto | ErrorResponseDto]
    """

    kwargs = _get_kwargs(
        tenant_id=tenant_id,
        restaurant_id=restaurant_id,
        body=body,
    )

    response = await client.get_async_httpx_client().request(**kwargs)

    return _build_response(client=client, response=response)


async def asyncio(
    tenant_id: UUID,
    restaurant_id: UUID,
    *,
    client: AuthenticatedClient,
    body: ApplyHoursChangesDto,
) -> ApplyHoursChangesResultDto | ErrorResponseDto | None:
    """Publicar horarios especiales y cierres aprobados

     Publica en la plataforma (hoy Uber Eats) horarios especiales de un dia o cierres de varios dias que
    una persona YA aprobo. Por sucursal: lee los horarios vigentes, les suma los nuevos (la plataforma
    sobreescribe el conjunto completo), publica y vuelve a leer para verificar cada fecha. Responde 200
    con un resultado por cambio, en orden (un fallo no aborta los demas). Es idempotente: repetir un
    cambio ya publicado devuelve `applied`. Una sucursal sin conexion a Uber Eats devuelve `unsupported`
    sin fallar. Si el restaurante es de otro tenant responde 404. Maximo 20 cambios. Uso interno.
    Requiere el header `X-Service-Token`.

    Args:
        tenant_id (UUID):
        restaurant_id (UUID):
        body (ApplyHoursChangesDto):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx2.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ApplyHoursChangesResultDto | ErrorResponseDto
    """

    return (
        await asyncio_detailed(
            tenant_id=tenant_id,
            restaurant_id=restaurant_id,
            client=client,
            body=body,
        )
    ).parsed
