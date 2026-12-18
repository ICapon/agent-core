import base64
import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response, status

from agent_core.api.deps import CurrentPrincipal
from agent_core.repositories.conversations import ConversationRepository
from agent_core.repositories.proposals import ProposalRepository
from agent_core.schemas.chat import ErrorOut
from agent_core.schemas.conversations import (
    ConversationOut,
    ConversationPage,
    ConversationPatch,
)
from agent_core.services.errors import InvalidCursorError

router = APIRouter(prefix="/conversations", tags=["conversations"])

_401 = {
    "model": ErrorOut,
    "description": "Falta el JWT o es invalido/expirado.",
    "content": {"application/json": {"example": {"detail": "No autenticado"}}},
}
_404 = {
    "model": ErrorOut,
    "description": "La conversacion no existe o es de otro tenant/usuario.",
    "content": {"application/json": {"example": {"detail": "Conversacion no encontrada"}}},
}


def encode_cursor(updated_at: datetime, conversation_id: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(f"{updated_at.isoformat()}|{conversation_id}".encode()).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        raw = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode()
        ts, _, cid = raw.partition("|")
        return datetime.fromisoformat(ts), uuid.UUID(cid)
    except (ValueError, UnicodeDecodeError) as e:
        raise InvalidCursorError() from e


async def get_repo(request: Request, principal: CurrentPrincipal):
    """Repositorio con sesion/transaccion por request, ligado al tenant/usuario del JWT."""
    async with request.app.state.session_factory() as session, session.begin():
        yield ConversationRepository(session, principal)


RepoDep = Annotated[ConversationRepository, Depends(get_repo)]


@router.get(
    "",
    operation_id="listConversations",
    summary="Listar conversaciones del usuario",
    description=(
        "Conversaciones del usuario autenticado (tenant_id y user_id salen del JWT), de la mas reciente a la mas "
        "antigua. Paginacion keyset con `cursor` opaco: pasa `next_cursor` de la respuesta anterior. "
        "Con `restaurant_id` devuelve solo las conversaciones de ese restaurante (las legacy sin restaurante "
        "solo aparecen sin filtro). Por defecto excluye las archivadas; con `archived=true` devuelve solo las "
        "archivadas. Las borradas nunca aparecen."
    ),
    response_model=ConversationPage,
    responses={401: _401, 422: {"model": ErrorOut, "description": "Cursor o parametros invalidos."}},
)
async def list_conversations(
    repo: RepoDep,
    limit: Annotated[int, Query(ge=1, le=100, description="Tamano de pagina.")] = 20,
    cursor: Annotated[str | None, Query(description="`next_cursor` de la pagina anterior.")] = None,
    restaurant_id: Annotated[
        uuid.UUID | None,
        Query(
            description="Filtra por restaurante; si se omite se listan todas las del usuario.",
            examples=["9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"],
        ),
    ] = None,
    archived: Annotated[bool, Query(description="false (defecto): solo no archivadas; true: solo archivadas.")] = False,
) -> ConversationPage:
    rows = await repo.list_conversations(limit, decode_cursor(cursor) if cursor else None, restaurant_id, archived)
    page = rows[:limit]
    next_cursor = encode_cursor(page[-1].updated_at, page[-1].id) if len(rows) > limit else None
    return ConversationPage(items=[ConversationOut.model_validate(c) for c in page], next_cursor=next_cursor)


@router.patch(
    "/{conversation_id}",
    operation_id="renameConversation",
    summary="Renombrar o archivar una conversacion",
    description=(
        "Actualiza una conversacion del usuario autenticado. `title` la renombra y fija `title_source=user` "
        "(el titulo automatico ya no la sobrescribe); `archived=true` la archiva (sale del listado por defecto, "
        "sin purga) y `archived=false` la desarchiva. Hay que enviar al menos uno de los dos campos. "
        "No cambia `updated_at`, asi el orden del listado no se altera."
    ),
    response_model=ConversationOut,
    responses={
        401: _401,
        404: _404,
        422: {
            "model": ErrorOut,
            "description": "Cuerpo invalido (titulo vacio o demasiado largo, o ningun campo).",
        },
    },
)
async def rename_conversation(conversation_id: uuid.UUID, body: ConversationPatch, repo: RepoDep) -> Any:
    conv = None
    if body.title is not None:
        conv = await repo.rename(conversation_id, body.title)
    if body.archived is not None:
        conv = await repo.set_archived(conversation_id, body.archived)
    return conv


@router.delete(
    "/{conversation_id}",
    operation_id="deleteConversation",
    summary="Borrar una conversacion",
    description=(
        "Borrado logico: la conversacion deja de aparecer y de aceptar mensajes (404 en adelante) y se borran ya "
        "los checkpoints del hilo del agente (thread_id = conversation_id); sus propuestas de cambio pendientes pasan a "
        "`expired` y ya no se pueden aprobar. Los mensajes se purgan despues por el "
        "job de mantenimiento (30 dias). Borrar una ya borrada o ajena devuelve 404."
    ),
    status_code=status.HTTP_204_NO_CONTENT,
    responses={204: {"description": "Conversacion borrada."}, 401: _401, 404: _404},
)
async def delete_conversation(
    conversation_id: uuid.UUID, request: Request, repo: RepoDep, principal: CurrentPrincipal
) -> Response:
    await repo.delete(conversation_id)
    # Las propuestas pendientes del hilo borrado dejan de ser aprobables ya (misma transaccion que `deleted_at`).
    await ProposalRepository(repo.session, principal.tenant_id).expire_for_conversation(conversation_id)
    await request.app.state.checkpointer.adelete_thread(str(conversation_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
