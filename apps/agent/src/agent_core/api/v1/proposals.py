"""Propuestas de cambio con aprobacion humana (`GET /proposals`, `GET /proposals/{id}`,
`POST /proposals/{id}/approve`, `POST /proposals/{id}/reject`). Dueno: KAN-107 (plan Confluence 2555905 D8).

El agente nunca publica: las tools `propose_*` crean una propuesta `pending` y pausan el grafo (`interrupt()`). Estos
endpoints la consultan y la deciden; decidir reanuda el hilo con `Command(resume=...)`. Solo el tenant del JWT ve y
decide sus propuestas (otro tenant = 404). Aprobada queda en `approved`: aun no se aplica en las plataformas.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from agent_core.api.deps import CurrentPrincipal
from agent_core.repositories.proposals import decode_cursor, encode_cursor
from agent_core.schemas.chat import ErrorOut
from agent_core.schemas.proposals import (
    ProposalDecisionIn,
    ProposalDecisionOut,
    ProposalOut,
    ProposalPage,
    ProposalStatus,
)
from agent_core.services.proposals import ProposalService

router = APIRouter(prefix="/proposals", tags=["proposals"])


def get_proposal_service(request: Request) -> ProposalService:
    return ProposalService(
        request.app.state.session_factory,
        request.app.state.graph,
        getattr(request.app.state, "business_client", None),
    )


ServiceDep = Annotated[ProposalService, Depends(get_proposal_service)]


def _err(description: str, **examples: str) -> dict:
    content = (
        {"example": {"detail": next(iter(examples.values()))}}
        if len(examples) == 1
        else {"examples": {k: {"value": {"detail": v}} for k, v in examples.items()}}
    )
    return {"model": ErrorOut, "description": description, "content": {"application/json": content}}


_401 = _err("Falta el JWT o es invalido/expirado.", unauthenticated="No autenticado")
_403 = _err(
    "El rol del usuario en el negocio no permite decidir (solo owner, admin o approver).",
    role="Tu rol no permite aprobar ni rechazar cambios (se requiere owner, admin o approver)",
)
_404 = _err("La propuesta no existe o es de otro tenant.", proposal="Propuesta no encontrada")
_409 = _err(
    "La propuesta ya no esta pendiente: se aprobo, se rechazo o expiro.",
    decided="La propuesta ya no esta pendiente (se decidio o expiro)",
)
_VALIDATION_REF = {"$ref": "#/components/schemas/HTTPValidationError"}
_422_LIST = {
    "description": "Cursor invalido (`detail` texto) o parametros fuera de rango/valor (`detail` lista de errores).",
    "content": {
        "application/json": {
            "schema": {"anyOf": [{"$ref": "#/components/schemas/ErrorOut"}, _VALIDATION_REF]},
            "examples": {
                "cursor": {"value": {"detail": "Cursor invalido"}},
                "params": {
                    "value": {
                        "detail": [
                            {
                                "type": "enum",
                                "loc": ["query", "status"],
                                "msg": "Input should be 'pending', 'approved', 'rejected', 'applied', 'expired' or 'error'",
                                "input": "done",
                            }
                        ]
                    }
                },
            },
        }
    },
}
_422_BODY = {
    "description": "Body invalido (p. ej. `note` de mas de 500 caracteres).",
    "content": {
        "application/json": {
            "schema": _VALIDATION_REF,
            "example": {
                "detail": [
                    {
                        "type": "string_too_long",
                        "loc": ["body", "note"],
                        "msg": "String should have at most 500 characters",
                        "input": "...",
                    }
                ]
            },
        }
    },
}


@router.get(
    "",
    operation_id="listProposals",
    summary="Listar propuestas de cambio",
    description=(
        "Propuestas del tenant del JWT, de la mas reciente a la mas antigua (paginacion keyset con `cursor` opaco: "
        "pasa `next_cursor` de la respuesta anterior). Filtros opcionales: `status`, `restaurant_id` y "
        "`conversation_id`. Las pendientes vencidas se marcan `expired` antes de listar. `before`/`after` son los "
        "datos validados por codigo; lo que se aprueba es `after`."
    ),
    response_model=ProposalPage,
    responses={401: _401, 422: _422_LIST},
)
async def list_proposals(
    principal: CurrentPrincipal,
    service: ServiceDep,
    status: Annotated[ProposalStatus | None, Query(description="Filtra por estado.")] = None,
    restaurant_id: Annotated[uuid.UUID | None, Query(description="Filtra por restaurante.")] = None,
    conversation_id: Annotated[uuid.UUID | None, Query(description="Filtra por conversacion de origen.")] = None,
    limit: Annotated[int, Query(ge=1, le=100, description="Tamano de pagina (1-100).")] = 20,
    cursor: Annotated[str | None, Query(description="`next_cursor` de la pagina anterior.")] = None,
) -> ProposalPage:
    keyset = decode_cursor(cursor) if cursor else None  # InvalidCursorError -> 422
    rows = await service.list_proposals(
        principal,
        status=status,
        restaurant_id=restaurant_id,
        conversation_id=conversation_id,
        limit=limit,
        cursor=keyset,
    )
    page = rows[:limit]
    more = len(rows) > limit
    return ProposalPage(
        items=[ProposalOut.model_validate(r) for r in page],
        next_cursor=encode_cursor(page[-1].created_at, page[-1].id) if more else None,
    )


@router.get(
    "/{proposal_id}",
    operation_id="getProposal",
    summary="Obtener una propuesta de cambio",
    description=(
        "Detalle de una propuesta del tenant del JWT, con `before` (estado actual en la App API al proponer) y "
        "`after` (el cambio validado que se aprobaria). Si la propuesta es de otro tenant responde 404 (no revela "
        "su existencia). Una pendiente vencida se marca `expired` antes de responder."
    ),
    response_model=ProposalOut,
    responses={401: _401, 404: _404},
)
async def get_proposal(proposal_id: uuid.UUID, principal: CurrentPrincipal, service: ServiceDep) -> ProposalOut:
    return ProposalOut.model_validate(await service.get(principal, proposal_id))


_DECISION_NOTE = (
    "Reanuda el hilo del agente con `Command(resume=...)`: el asistente responde en la conversacion (mensaje guardado "
    "en el historial). `conversation_resumed=false` si el hilo ya no esperaba esta propuesta (el usuario siguio la "
    "conversacion o el checkpoint se limpio); la decision queda registrada igual. Lo aprobado es siempre el `after` "
    "guardado en la propuesta, nunca texto del modelo. Solo el tenant dueño decide (otro tenant: 404) y solo con rol "
    "owner, admin o approver (403 si el rol es proposer o viewer; se consulta a la App API en cada decision); 409 si ya "
    "no esta pendiente (decidida o expirada). El body es opcional."
)


@router.post(
    "/{proposal_id}/approve",
    operation_id="approveProposal",
    summary="Aprobar una propuesta de cambio",
    description=(
        "Marca la propuesta `pending` como `approved` (decision atomica, una sola vez) y reanuda el grafo. "
        "Las propuestas de precio y pausa de productos se aplican en la plataforma (Uber Eats) al aprobarse: la App API "
        "relee el menu y solo pasa a `applied` si la plataforma lo confirma; si no, queda en `error` con el detalle en "
        "`apply_result` (un precio que ya cambio en la plataforma se omite como `stale`). Horarios especiales y cierres "
        "tambien se publican en Uber Eats al aprobarse (se verifica releyendo los horarios); si la sucursal no esta conectada "
        "quedan en `approved` con `publish_status=unsupported` en `apply_result`. Si la aplicacion fallo (`error`) o quedo sin confirmar, volver a llamar a este "
        "endpoint la reintenta (idempotente; no reanuda el grafo otra vez). " + _DECISION_NOTE
    ),
    response_model=ProposalDecisionOut,
    responses={401: _401, 403: _403, 404: _404, 409: _409, 422: _422_BODY},
)
async def approve_proposal(
    proposal_id: uuid.UUID,
    principal: CurrentPrincipal,
    service: ServiceDep,
    body: ProposalDecisionIn | None = None,
) -> ProposalDecisionOut:
    row, resumed = await service.decide(principal, proposal_id, "approved", body.note if body else None)
    return ProposalDecisionOut.model_validate({**ProposalOut.model_validate(row).model_dump(), "conversation_resumed": resumed})


@router.post(
    "/{proposal_id}/reject",
    operation_id="rejectProposal",
    summary="Rechazar una propuesta de cambio",
    description=(
        "Marca la propuesta `pending` como `rejected` (decision atomica, una sola vez) y reanuda el grafo para que "
        "el asistente lo comunique; no se hace ningun cambio. " + _DECISION_NOTE
    ),
    response_model=ProposalDecisionOut,
    responses={401: _401, 403: _403, 404: _404, 409: _409, 422: _422_BODY},
)
async def reject_proposal(
    proposal_id: uuid.UUID,
    principal: CurrentPrincipal,
    service: ServiceDep,
    body: ProposalDecisionIn | None = None,
) -> ProposalDecisionOut:
    row, resumed = await service.decide(principal, proposal_id, "rejected", body.note if body else None)
    return ProposalDecisionOut.model_validate({**ProposalOut.model_validate(row).model_dump(), "conversation_resumed": resumed})
