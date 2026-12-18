"""Endpoints internos (servicio a servicio). Autenticados con token de servicio, no con JWT de usuario."""

import hmac
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import APIKeyHeader

from agent_core.core.config import get_settings
from agent_core.db.maintenance import delete_tenant_data
from agent_core.schemas.chat import ErrorOut
from agent_core.schemas.internal import TenantDataDeletedOut
from agent_core.services.errors import NotFoundError

SERVICE_TOKEN_HEADER = "X-Service-Token"
_service_token_header = APIKeyHeader(
    name=SERVICE_TOKEN_HEADER,
    auto_error=False,
    scheme_name="ServiceToken",
    description="Token de servicio compartido con la App API (AGENT_CORE_SERVICE_TOKEN).",
)


async def require_service_token(token: Annotated[str | None, Depends(_service_token_header)]) -> None:
    """401 si falta el header; 403 si es incorrecto o si el servidor no tiene token configurado (falla cerrado)."""
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Falta el token de servicio")
    expected = get_settings().service_token
    if not expected or not hmac.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Token de servicio invalido")


router = APIRouter(prefix="/internal", tags=["internal"], dependencies=[Depends(require_service_token)])

_401 = {
    "model": ErrorOut,
    "description": "Falta el header `X-Service-Token`.",
    "content": {"application/json": {"example": {"detail": "Falta el token de servicio"}}},
}
_403 = {
    "model": ErrorOut,
    "description": "Token de servicio incorrecto, o el servicio no tiene AGENT_CORE_SERVICE_TOKEN configurado.",
    "content": {"application/json": {"example": {"detail": "Token de servicio invalido"}}},
}
_404 = {
    "model": ErrorOut,
    "description": "El tenant (o el usuario dentro del tenant) no tiene datos en el agente.",
    "content": {"application/json": {"example": {"detail": "El tenant no tiene datos"}}},
}


@router.delete(
    "/tenants/{tenant_id}/data",
    operation_id="deleteTenantData",
    include_in_schema=False,  # servicio a servicio: fuera del spec/cliente publico del agente
    summary="Borrar los datos de un tenant (o de un usuario del tenant)",
    description=(
        "Uso interno (App API -> agente). Borra de forma irreversible las conversaciones, los mensajes y los "
        "checkpoints de LangGraph del tenant. Con `user_id` solo borra los de ese usuario dentro del tenant. "
        "Requiere el header `X-Service-Token`. Responde 404 si no habia datos que borrar."
    ),
    response_model=TenantDataDeletedOut,
    responses={401: _401, 403: _403, 404: _404},
)
async def delete_tenant(
    tenant_id: uuid.UUID,
    request: Request,
    user_id: Annotated[uuid.UUID | None, Query(description="Limita el borrado a un usuario del tenant.")] = None,
) -> TenantDataDeletedOut:
    async with request.app.state.session_factory() as session, session.begin():
        res = await delete_tenant_data(session, tenant_id, user_id)
    if res.conversations == 0:
        raise NotFoundError("El tenant no tiene datos" if user_id is None else "El usuario no tiene datos en el tenant")
    return TenantDataDeletedOut(
        tenant_id=tenant_id,
        user_id=user_id,
        conversations_deleted=res.conversations,
        messages_deleted=res.messages,
        checkpoint_threads_deleted=res.checkpoint_threads,
    )
