"""Memoria larga del negocio (`GET/POST/PATCH/DELETE /memories`). Dueno: KAN-105 (plan Confluence 2228237 D10).

Panel de control del usuario sobre lo que el agente recuerda: listar, crear, editar (recalcula el embedding) y borrar
(borrado logico; la purga dura la hace un job). `tenant_id` y `user_id` salen del JWT, nunca del body. Las memorias
son del negocio (tenant): cualquier usuario del tenant las ve y gestiona; `created_by` registra quien la creo.
"""

import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status

from agent_core.api.deps import CurrentPrincipal
from agent_core.core.config import get_settings
from agent_core.core.security import Principal
from agent_core.repositories.memories import (
    MemoryRepository,
    decode_cursor,
    encode_cursor,
)
from agent_core.repositories.memories import (
    create_memory as persist_memory,
)
from agent_core.repositories.memories import (
    update_memory as persist_memory_update,
)
from agent_core.schemas.chat import ErrorOut
from agent_core.schemas.memories import MemoryCreate, MemoryKind, MemoryOut, MemoryPage, MemoryPatch
from agent_core.services.business_client import BusinessClientError, BusinessNotFoundError
from agent_core.services.embeddings import EmbeddingProvider, get_embedding_provider
from agent_core.services.errors import BadGatewayError, NotFoundError, ServiceUnavailableError

router = APIRouter(prefix="/memories", tags=["memories"])

EmbedderFactory = Callable[[], EmbeddingProvider]


def get_embedder_factory() -> EmbedderFactory:
    """Proveedor de embeddings resuelto bajo demanda (solo crear/editar contenido lo necesita)."""
    return get_embedding_provider


EmbedderDep = Annotated[EmbedderFactory, Depends(get_embedder_factory)]


@asynccontextmanager
async def _repo(request: Request, principal: Principal) -> AsyncIterator[MemoryRepository]:
    """Repositorio con sesion/transaccion propia, ligado al tenant del JWT."""
    async with request.app.state.session_factory() as session, session.begin():
        yield MemoryRepository(session, principal.tenant_id)


async def _check_restaurant(request: Request, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> None:
    """El restaurante debe ser del tenant del JWT (App API /internal). Falla cerrado, como el chat."""
    client = request.app.state.business_client
    if client is None:
        raise ServiceUnavailableError("No se puede verificar el restaurante: servicio de negocio no configurado")
    try:
        await client.get_restaurant(tenant_id, restaurant_id)
    except BusinessNotFoundError as exc:
        raise NotFoundError("Restaurante no encontrado") from exc  # 404, no 403: no revela otros tenants
    except BusinessClientError as exc:
        raise BadGatewayError("No se pudo verificar el restaurante; intenta de nuevo mas tarde") from exc


def _err(description: str, **examples: str) -> dict:
    content = (
        {"example": {"detail": next(iter(examples.values()))}}
        if len(examples) == 1
        else {"examples": {k: {"value": {"detail": v}} for k, v in examples.items()}}
    )
    return {"model": ErrorOut, "description": description, "content": {"application/json": content}}


_401 = _err("Falta el JWT o es invalido/expirado.", unauthenticated="No autenticado")
_404_MEMORY = _err("La memoria no existe, ya se borro o es de otro tenant.", memory="Memoria no encontrada")
_409 = _err(
    "Ya existe una memoria con el mismo contenido en el mismo alcance, o se alcanzo la cuota de memorias del tenant.",
    duplicate="Ya existe una memoria con ese contenido en este alcance",
    quota="Se alcanzo el limite de memorias de este negocio; borra alguna antes de guardar otra",
)
_VALIDATION_REF = {"$ref": "#/components/schemas/HTTPValidationError"}
_422_LIST = {
    "description": "Cursor invalido (`detail` texto) o parametros fuera de rango (`detail` lista de errores).",
    "content": {
        "application/json": {
            "schema": {"anyOf": [{"$ref": "#/components/schemas/ErrorOut"}, _VALIDATION_REF]},
            "examples": {
                "cursor": {"value": {"detail": "Cursor invalido"}},
                "params": {
                    "value": {
                        "detail": [
                            {
                                "type": "less_than_equal",
                                "loc": ["query", "limit"],
                                "msg": "Input should be less than or equal to 100",
                                "input": "500",
                            }
                        ]
                    }
                },
            },
        }
    },
}
_422_BODY = {
    "description": (
        "Body invalido: contenido vacio, de mas de 500 caracteres o con datos personales (correos, telefonos), "
        "`kind` desconocido o PATCH sin campos."
    ),
    "content": {
        "application/json": {
            "schema": _VALIDATION_REF,
            "example": {
                "detail": [
                    {
                        "type": "value_error",
                        "loc": ["body", "content"],
                        "msg": "Value error, La memoria no debe contener datos personales (correos o telefonos)",
                        "input": "Avisar a cliente@example.com",
                    }
                ]
            },
        }
    },
}
_502_EMBED = _err(
    "El proveedor de embeddings fallo.", embedding="No se pudo calcular el embedding; intenta de nuevo mas tarde"
)
_503_EMBED = _err(
    "No hay proveedor de embeddings configurado.",
    embedding="Memoria no disponible: proveedor de embeddings no configurado",
)


@router.get(
    "",
    operation_id="listMemories",
    summary="Listar memorias del negocio",
    description=(
        "Memorias vivas del tenant del JWT (reglas, preferencias y hechos), de la mas reciente a la mas antigua. "
        "Paginacion keyset con `cursor` opaco: pasa `next_cursor` de la respuesta anterior.\n\n"
        "Sin `restaurant_id` devuelve todas las del tenant (alcance tenant y de cada restaurante). Con `restaurant_id` "
        "devuelve las que aplican a ese restaurante: las suyas y, salvo `include_tenant=false`, las de alcance tenant "
        "(las mismas que el agente puede recuperar en una conversacion de ese restaurante). Nunca devuelve memorias "
        "de otro tenant ni borradas."
    ),
    response_model=MemoryPage,
    responses={401: _401, 422: _422_LIST},
)
async def list_memories(
    request: Request,
    principal: CurrentPrincipal,
    restaurant_id: Annotated[
        uuid.UUID | None,
        Query(description="Solo las memorias que aplican a este restaurante.", examples=["9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"]),
    ] = None,
    include_tenant: Annotated[
        bool, Query(description="Con `restaurant_id`: incluir tambien las de alcance tenant.")
    ] = True,
    kind: Annotated[MemoryKind | None, Query(description="Filtra por tipo.")] = None,
    limit: Annotated[int, Query(ge=1, le=100, description="Tamano de pagina.")] = 50,
    cursor: Annotated[str | None, Query(description="`next_cursor` de la pagina anterior.")] = None,
) -> MemoryPage:
    keyset = decode_cursor(cursor) if cursor else None
    async with _repo(request, principal) as repo:
        rows = await repo.list_memories(
            restaurant_id=restaurant_id, include_tenant=include_tenant, kind=kind, limit=limit, cursor=keyset
        )
        page = rows[:limit]
        return MemoryPage(
            items=[MemoryOut.model_validate(m) for m in page],
            next_cursor=encode_cursor(page[-1].created_at, page[-1].id) if len(rows) > limit else None,
        )


@router.post(
    "",
    operation_id="createMemory",
    summary="Crear una memoria",
    description=(
        "Guarda una regla, preferencia o hecho del negocio y calcula su embedding (OpenAI `text-embedding-3-small`; "
        "el modelo queda registrado en la fila). Desde el panel la creacion es explicita del usuario (no requiere "
        "confirmacion adicional).\n\n"
        "Sin `restaurant_id` aplica a todo el negocio (alcance tenant). Con `restaurant_id` aplica solo a ese "
        "restaurante, que se valida contra el tenant del JWT consultando la App API (404 si no existe o es de otro "
        "tenant; 502/503 si no se puede verificar). El contenido se normaliza (espacios), admite hasta 500 caracteres "
        "y no puede contener datos personales de clientes (correos, telefonos). 409 si ya existe una memoria igual en "
        "el mismo alcance o si el tenant alcanzo su cuota."
    ),
    status_code=status.HTTP_201_CREATED,
    response_model=MemoryOut,
    responses={
        201: {"description": "Memoria creada."},
        401: _401,
        404: _err(
            "El `restaurant_id` no existe o es de otro tenant.", restaurant="Restaurante no encontrado"
        ),
        409: _409,
        422: _422_BODY,
        502: _err(
            "No se pudo verificar el restaurante (App API) o fallo el proveedor de embeddings.",
            restaurant="No se pudo verificar el restaurante; intenta de nuevo mas tarde",
            embedding="No se pudo calcular el embedding; intenta de nuevo mas tarde",
        ),
        503: _err(
            "Servicio de negocio o proveedor de embeddings no configurado.",
            restaurant="No se puede verificar el restaurante: servicio de negocio no configurado",
            embedding="Memoria no disponible: proveedor de embeddings no configurado",
        ),
    },
)
async def create_memory(
    body: MemoryCreate, request: Request, principal: CurrentPrincipal, embedder: EmbedderDep
) -> MemoryOut:
    if body.restaurant_id is not None:
        await _check_restaurant(request, principal.tenant_id, body.restaurant_id)
    # El embedding se calcula fuera de la transaccion y del lock de cuota (KAN-112).
    mem = await persist_memory(
        request.app.state.session_factory,
        principal.tenant_id,
        content=body.content,
        kind=body.kind,
        restaurant_id=body.restaurant_id,
        created_by=principal.user_id,
        embedder=embedder,
        max_per_tenant=get_settings().memory_max_per_tenant,
    )
    return MemoryOut.model_validate(mem)


@router.patch(
    "/{memory_id}",
    operation_id="updateMemory",
    summary="Editar una memoria",
    description=(
        "Cambia el contenido y/o el tipo de una memoria del tenant del JWT. Si cambia el contenido se recalcula el "
        "embedding con el modelo actual (y se actualiza `embedding_model`). El alcance (tenant/restaurante) no se "
        "edita: para moverla, borrala y creala de nuevo. Mismas reglas de contenido que al crear."
    ),
    response_model=MemoryOut,
    responses={401: _401, 404: _404_MEMORY, 409: _409, 422: _422_BODY, 502: _502_EMBED, 503: _503_EMBED},
)
async def update_memory(
    memory_id: uuid.UUID, body: MemoryPatch, request: Request, principal: CurrentPrincipal, embedder: EmbedderDep
) -> MemoryOut:
    mem = await persist_memory_update(
        request.app.state.session_factory,
        principal.tenant_id,
        memory_id,
        embedder=embedder,
        content=body.content,
        kind=body.kind,
    )
    return MemoryOut.model_validate(mem)


@router.delete(
    "/{memory_id}",
    operation_id="deleteMemory",
    summary="Borrar una memoria",
    description=(
        "Borrado logico: la memoria deja de listarse y de recuperarse en el chat de inmediato; la purga dura la hace "
        "un job de mantenimiento. 404 si no existe, ya se borro o es de otro tenant."
    ),
    status_code=status.HTTP_204_NO_CONTENT,
    responses={204: {"description": "Memoria borrada."}, 401: _401, 404: _404_MEMORY},
)
async def delete_memory(memory_id: uuid.UUID, request: Request, principal: CurrentPrincipal) -> Response:
    async with _repo(request, principal) as repo:
        await repo.soft_delete(memory_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
