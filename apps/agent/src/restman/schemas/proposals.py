"""Schemas de las propuestas de cambio (`/proposals`). Dueno: KAN-107 (plan Confluence 2555905 D8)."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ProposalKind = Literal["holiday_hours", "closure", "price_change", "pause", "meta_post", "meta_comment_reply"]
ProposalStatus = Literal["pending", "approved", "rejected", "applied", "expired", "error"]

PROPOSAL_ID_EX = "5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f"
RESTAURANT_ID_EX = "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"
CONV_ID_EX = "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10"
USER_ID_EX = "1b7c2d9e-3f4a-4b5c-8d6e-7f8a9b0c1d2e"
BRANCH_ID_EX = "2c6d8e1f-0a3b-4c5d-9e7f-8a1b2c3d4e5f"

PROPOSAL_EX: dict[str, Any] = {
    "id": PROPOSAL_ID_EX,
    "kind": "holiday_hours",
    "status": "pending",
    "restaurant_id": RESTAURANT_ID_EX,
    "conversation_id": CONV_ID_EX,
    "summary": "Horario especial el 2026-12-24 (Centro): 10:00-15:00",
    "before": {
        "restaurant": {"id": RESTAURANT_ID_EX, "name": "Tacos El Gordo", "timezone": "America/Mexico_City"},
        "branches": [{"id": BRANCH_ID_EX, "name": "Centro", "hours": {"mon": [["09:00", "22:00"]]}}],
    },
    "after": {
        "date": "2026-12-24",
        "timezone": "America/Mexico_City",
        "branch_id": BRANCH_ID_EX,
        "closed": False,
        "opens": "10:00",
        "closes": "15:00",
        "note": "Nochebuena",
    },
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
    kind: ProposalKind = Field(description="Tipo de cambio propuesto.")
    status: ProposalStatus = Field(
        description=(
            "pending (espera decision), approved (aprobada; aun no aplicada), rejected, applied (la plataforma confirmo "
            "el cambio al releerla), error (aprobada pero la plataforma no lo confirmo, total o parcialmente; ver "
            "`apply_result`) o expired (nadie decidio a tiempo)."
        )
    )
    restaurant_id: uuid.UUID = Field(description="Restaurante al que aplica el cambio.")
    conversation_id: uuid.UUID | None = Field(description="Conversacion que origino la propuesta.")
    summary: str = Field(description="Resumen legible del cambio, generado por codigo (no por el modelo).")
    before: dict[str, Any] = Field(description="Estado actual del negocio (leido de la App API al proponer).")
    after: dict[str, Any] = Field(description="Cambio validado por codigo: lo que se aprueba es exactamente esto.")
    created_by: uuid.UUID = Field(description="Usuario cuya conversacion origino la propuesta.")
    decided_by: uuid.UUID | None = Field(description="Usuario que aprobo o rechazo.")
    decided_at: datetime | None
    decision_note: str | None = Field(description="Nota opcional de quien decidio.")
    applied_at: datetime | None = Field(default=None, description="Cuando se aplico en la plataforma (solo `applied`).")
    apply_result: dict[str, Any] | None = Field(
        default=None, description="Resultado por producto al aplicar (`results[].status`: applied, stale, failed...)."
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

    model_config = ConfigDict(json_schema_extra={"examples": [{"note": "Ok para Nochebuena"}]})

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
