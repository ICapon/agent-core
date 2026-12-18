"""Mensajes de una conversacion: historial paginado y edicion (rama con `parent_message_id`).

Rutas bajo `/api/agent/v1/conversations/{conversation_id}/messages...`. Dueno: KAN-98.

Regenerar la respuesta del asistente requiere ejecutar el grafo (SSE) y vive en `services/chat.py`/`api/v1/chat.py`;
aqui solo se crea la rama de datos (`editMessage`) y se expone `parent_message_id` para que la UI agrupe ramas.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from agent_core.api.v1.conversations import RepoDep, _401, _404
from agent_core.schemas.chat import ErrorOut
from agent_core.schemas.conversations import MessageEdit, MessageOut, MessagePage
from agent_core.schemas.parts import TextPart, dump_parts
from agent_core.services.errors import ConflictError

router = APIRouter(prefix="/conversations", tags=["messages"])

_MSG_404 = {
    "model": ErrorOut,
    "description": "La conversacion o el mensaje no existe, o es de otro tenant/usuario.",
    "content": {"application/json": {"example": {"detail": "Mensaje no encontrado"}}},
}


@router.get(
    "/{conversation_id}/messages",
    operation_id="listConversationMessages",
    summary="Historial de mensajes (keyset por seq)",
    description=(
        "Mensajes de una conversacion del usuario, del mas nuevo al mas antiguo. Paginacion keyset por `seq` "
        "(`seq < before_seq`), nunca OFFSET: pasa `next_before_seq` para cargar mensajes mas antiguos. "
        "`content` son partes tipadas (`text`, `tool_call`, `tool_result`, `proposal_ref`, `attachment`). "
        "El `status` indica si el mensaje esta `complete`, `interrupted` (stream cortado) o `error`. "
        "Las ramas por edicion llevan `parent_message_id` (el mensaje que reemplazan)."
    ),
    response_model=MessagePage,
    responses={401: _401, 404: _404},
)
async def list_messages(
    conversation_id: uuid.UUID,
    repo: RepoDep,
    limit: Annotated[int, Query(ge=1, le=200, description="Tamano de pagina.")] = 50,
    before_seq: Annotated[int | None, Query(ge=1, description="Solo mensajes con seq menor a este valor.")] = None,
) -> MessagePage:
    rows = await repo.list_messages(conversation_id, before_seq, limit)
    page = rows[:limit]
    return MessagePage(
        items=[MessageOut.model_validate(m) for m in page],
        next_before_seq=page[-1].seq if len(rows) > limit else None,
    )


@router.post(
    "/{conversation_id}/messages/{message_id}/edit",
    operation_id="editMessage",
    summary="Editar un mensaje del usuario (crea una rama)",
    description=(
        "Crea un mensaje de usuario nuevo con el texto editado y `parent_message_id` apuntando al original. "
        "No muta el historial: el original se conserva y el nuevo recibe el siguiente `seq`. Solo se pueden "
        "editar mensajes con rol `user`. No ejecuta al agente: el cliente pide la nueva respuesta aparte."
    ),
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
    responses={
        201: {"description": "Rama creada."},
        401: _401,
        404: _MSG_404,
        409: {
            "model": ErrorOut,
            "description": "Solo se pueden editar mensajes del usuario.",
            "content": {"application/json": {"example": {"detail": "Solo se pueden editar mensajes del usuario"}}},
        },
        422: {"model": ErrorOut, "description": "Texto vacio o demasiado largo."},
    },
)
async def edit_message(
    conversation_id: uuid.UUID, message_id: uuid.UUID, body: MessageEdit, repo: RepoDep
) -> MessageOut:
    original = await repo.get_message(conversation_id, message_id)
    if original.role != "user":
        raise ConflictError("Solo se pueden editar mensajes del usuario")
    msg = await repo.add_edited_message(conversation_id, original, dump_parts([TextPart(text=body.text)]))
    return MessageOut.model_validate(msg)
