"""Schemas de las propuestas de cambio (`/proposals`). Dueno: KAN-107 (plan Confluence 2555905 D8)."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ProposalStatus = Literal["pending", "approved", "rejected", "applied", "expired", "error"]

PROPOSAL_ID_EX = "5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f"
CONV_ID_EX = "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10"
USER_ID_EX = "1b7c2d9e-3f4a-4b5c-8d6e-7f8a9b0c1d2e"

PROPOSAL_EX: dict[str, Any] = {
    "id": PROPOSAL_ID_EX,
    "kind": "meta_post",
    "status": "pending",
    "conversation_id": CONV_ID_EX,
    "summary": "Publicar en Facebook (Mi Pagina): Hola a todos, esta semana ...",
    "before": {"channel": "facebook_page", "page_name": "Mi Pagina"},
    "after": {"channel": "facebook_page", "page_name": "Mi Pagina", "message": "Hola a todos, esta semana ..."},
    "created_by": USER_ID_EX,
    "decided_by": None,
    "decided_at": None,
    "decision_note": None,
    "expires_at": "2026-11-28T10:00:00Z",
    "created_at": "2026-11-27T10:00:00Z",
    "updated_at": "2026-11-27T10:00:00Z",
}


class ProposalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, json_schema_extra={"examples": [PROPOSAL_EX]})

    id: uuid.UUID
    kind: str = Field(description="Tipo de propuesta registrado en el agente (p. ej. `meta_post`).")
    status: ProposalStatus = Field(
        description=(
            "pending (espera decision), approved (aprobada; aun no aplicada), rejected, applied (el destino confirmo "
            "el cambio), error (aprobada pero el destino no lo confirmo, total o parcialmente; ver `apply_result`) o "
            "expired (nadie decidio a tiempo)."
        )
    )
    conversation_id: uuid.UUID | None = Field(description="Conversacion que origino la propuesta.")
    summary: str = Field(description="Resumen legible del cambio, generado por codigo (no por el modelo).")
    before: dict[str, Any] = Field(description="Estado de contexto al proponer (p. ej. canal y pagina).")
    after: dict[str, Any] = Field(description="Cambio validado por codigo: lo que se aprueba es exactamente esto.")
    created_by: uuid.UUID = Field(description="Usuario cuya conversacion origino la propuesta.")
    decided_by: uuid.UUID | None = Field(description="Usuario que aprobo o rechazo.")
    decided_at: datetime | None
    decision_note: str | None = Field(description="Nota opcional de quien decidio.")
    applied_at: datetime | None = Field(default=None, description="Cuando se aplico (solo `applied`).")
    apply_result: dict[str, Any] | None = Field(
        default=None, description="Resultado al aplicar (`results[].status`: applied, error, unsupported...)."
    )
    expires_at: datetime = Field(description="Si sigue pendiente a esta hora, pasa a `expired`.")
    created_at: datetime
    updated_at: datetime


class ProposalPage(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"items": [PROPOSAL_EX], "next_cursor": None}]})

    items: list[ProposalOut]
    next_cursor: str | None = Field(description="Cursor opaco de la siguiente pagina; null si no hay mas.")


class ProposalDecisionIn(BaseModel):
    """Body opcional de approve/reject."""

    model_config = ConfigDict(json_schema_extra={"examples": [{"note": "Ok, publicalo"}]})

    note: str | None = Field(default=None, max_length=500, description="Nota opcional de la decision.")


class ProposalDecisionOut(ProposalOut):
    model_config = ConfigDict(
        from_attributes=True,
        json_schema_extra={
            "examples": [
                {**PROPOSAL_EX, "status": "approved", "decided_by": USER_ID_EX, "conversation_resumed": True}
            ]
        },
    )

    conversation_resumed: bool = Field(
        description=(
            "true si la decision reanudo el grafo de la conversacion (el asistente responde en el hilo). false si el "
            "hilo ya no estaba esperando esta propuesta (el usuario siguio la conversacion): la decision igual queda "
            "registrada."
        )
    )
