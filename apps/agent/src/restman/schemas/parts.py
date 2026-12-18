"""Partes tipadas del contenido de un mensaje (`agent.messages.content`, JSONB lista de partes).

Contrato congelado en KAN-96 (plan Confluence 2555905, D2). Cambiarlo es un cambio de contrato: pasa por el
orquestador y obliga a regenerar el cliente y adaptar el web.

- Cada parte lleva `type` (discriminador). La version del esquema de partes se guarda por mensaje en
  `messages.content_version` (`CONTENT_VERSION`); el contenido historico (`[{"type": "text", ...}]`) ya es v1.
- Un mensaje del asistente agrupa en orden su texto y sus `tool_call`/`tool_result`.
- `tool_result` guarda un resumen acotado (`TOOL_RESULT_SUMMARY_MAX`), nunca el resultado completo; si hace
  falta, `ref` apunta al recurso completo.
- `attachment` queda reservado (adjuntos fuera del MVP).
"""

import uuid
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator

CONTENT_VERSION = 1
PART_TYPES = ("text", "tool_call", "tool_result", "proposal_ref", "attachment")
TOOL_RESULT_SUMMARY_MAX = 2000

TOOL_CALL_ID_EX = "toolu_01A09q90qw90lq917835lq9"


class _Part(BaseModel):
    # `type` siempre presente al serializar: el discriminador debe ser obligatorio en el spec/cliente.
    # Campos extra se ignoran (no se prohiben) para poder anadir campos opcionales sin romper lectores antiguos.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class TextPart(_Part):
    """Texto del mensaje (usuario o asistente)."""

    type: Literal["text"] = "text"
    text: str = Field(description="Texto plano/markdown.")

    model_config = ConfigDict(json_schema_extra={"examples": [{"type": "text", "text": "Listo, preparo la propuesta."}]})


class ToolCallPart(_Part):
    """Llamada a una tool hecha por el asistente."""

    type: Literal["tool_call"] = "tool_call"
    id: str = Field(description="Id de la tool call (lo da el modelo); enlaza con `tool_result.id`.")
    name: str = Field(description="Nombre de la tool.", examples=["get_restaurant"])
    args: dict[str, Any] = Field(description="Argumentos con los que se llamo la tool.")

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "type": "tool_call",
                    "id": TOOL_CALL_ID_EX,
                    "name": "get_restaurant",
                    "args": {"restaurant_id": "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"},
                }
            ]
        }
    )


class ToolResultPart(_Part):
    """Resultado (resumido) de una tool call."""

    type: Literal["tool_result"] = "tool_result"
    id: str = Field(description="Id de la tool call a la que responde (`tool_call.id`).")
    name: str | None = Field(default=None, description="Nombre de la tool (redundante con la tool call).")
    ok: bool = Field(description="false si la tool fallo o devolvio un error controlado.")
    summary: str = Field(
        description=f"Resumen acotado del resultado (maximo {TOOL_RESULT_SUMMARY_MAX} caracteres; se trunca).",
    )
    ref: str | None = Field(
        default=None, description="Referencia opcional al resultado completo (id de recurso); no se guarda entero."
    )

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "type": "tool_result",
                    "id": TOOL_CALL_ID_EX,
                    "name": "get_restaurant",
                    "ok": True,
                    "summary": "Tacos El Gordo: 2 sucursales (Centro, Norte), zona horaria America/Mexico_City.",
                    "ref": None,
                }
            ]
        }
    )

    @field_validator("summary", mode="before")
    @classmethod
    def _truncate(cls, v: Any) -> Any:
        if isinstance(v, str) and len(v) > TOOL_RESULT_SUMMARY_MAX:
            return v[: TOOL_RESULT_SUMMARY_MAX - 1] + "…"
        return v


class ProposalRefPart(_Part):
    """Referencia a una propuesta de cambio (`agent.change_proposals`) creada en el turno."""

    type: Literal["proposal_ref"] = "proposal_ref"
    proposal_id: uuid.UUID = Field(description="Id de la propuesta (GET /proposals/{id} para el antes/despues).")

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"type": "proposal_ref", "proposal_id": "5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f"}]
        }
    )


class AttachmentPart(_Part):
    """Adjunto. Reservado: los adjuntos estan fuera del MVP y aun no se generan."""

    type: Literal["attachment"] = "attachment"
    attachment_id: uuid.UUID = Field(description="Id del adjunto.")
    name: str = Field(max_length=255, description="Nombre del archivo.")
    mime_type: str = Field(max_length=127, description="Tipo MIME.", examples=["image/png"])
    size_bytes: int | None = Field(default=None, ge=0, description="Tamano en bytes, si se conoce.")


MessagePart = Annotated[
    TextPart | ToolCallPart | ToolResultPart | ProposalRefPart | AttachmentPart,
    Field(discriminator="type"),
]
PART_MODELS: tuple[type[BaseModel], ...] = (TextPart, ToolCallPart, ToolResultPart, ProposalRefPart, AttachmentPart)

_PARTS = TypeAdapter(list[MessagePart])


def parse_parts(content: list[dict[str, Any]]) -> list[MessagePart]:
    """Valida el JSONB de `messages.content` como lista de partes tipadas (ValidationError si no cumple)."""
    return _PARTS.validate_python(content)


def dump_parts(parts: list[MessagePart]) -> list[dict[str, Any]]:
    """Partes -> JSON serializable para guardar en `messages.content`."""
    return _PARTS.dump_python(parts, mode="json")
