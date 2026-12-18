import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from agent_core.schemas.parts import MessagePart

CONV_ID = "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10"
CONV_EXAMPLE = {
    "id": CONV_ID,
    "title": "Sube 10% las hamburguesas",
    "title_source": "auto",
    "restaurant_id": "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44",
    "archived_at": None,
    "created_at": "2026-11-25T10:00:00Z",
    "updated_at": "2026-11-25T10:02:31Z",
}
MSG_EXAMPLE = {
    "id": "c4d2a9e7-1b63-4f05-8a7e-2d9b6c3f0e18",
    "seq": 2,
    "role": "assistant",
    "content": [{"type": "text", "text": "Listo, preparo la propuesta."}],
    "status": "complete",
    "parent_message_id": None,
    "model": "claude-sonnet-4-5",
    "input_tokens": 812,
    "output_tokens": 64,
    "latency_ms": 1830,
    "created_at": "2026-11-25T10:00:05Z",
}


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, json_schema_extra={"examples": [CONV_EXAMPLE]})

    id: uuid.UUID
    title: str | None = Field(description="Titulo; por defecto el inicio del primer mensaje.")
    title_source: Literal["auto", "user"] = Field(
        description="`auto`: generado por el agente; `user`: lo puso el usuario (no se sobrescribe)."
    )
    restaurant_id: uuid.UUID | None = Field(
        default=None,
        description="Restaurante de la conversacion; null en conversaciones anteriores a F7 o creadas sin restaurante.",
    )
    archived_at: datetime | None = Field(
        default=None, description="Cuando se archivo; null si no esta archivada (aparece en el listado por defecto)."
    )
    created_at: datetime
    updated_at: datetime


class ConversationPage(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"items": [CONV_EXAMPLE], "next_cursor": "MjAyNi0xMS0yNVQxMDowMjozMVp8M2YyYjhjMWU"}]
        }
    )

    items: list[ConversationOut]
    next_cursor: str | None = Field(description="Cursor opaco para la siguiente pagina; null si no hay mas.")


class ConversationPatch(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"title": "Precios de hamburguesas"}, {"archived": True}]})

    title: str | None = Field(
        default=None, min_length=1, max_length=200, description="Nuevo titulo (fija `title_source` en `user`)."
    )
    archived: bool | None = Field(
        default=None, description="true archiva la conversacion; false la desarchiva. Omitido, no cambia."
    )

    @model_validator(mode="after")
    def _at_least_one(self) -> "ConversationPatch":
        if self.title is None and self.archived is None:
            raise ValueError("Indica al menos `title` o `archived`")
        return self


class MessageEdit(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"text": "Sube 15% las hamburguesas"}]})

    text: str = Field(min_length=1, max_length=10_000, description="Nuevo texto del mensaje del usuario.")


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, json_schema_extra={"examples": [MSG_EXAMPLE]})

    id: uuid.UUID
    seq: int = Field(description="Orden incremental dentro de la conversacion.")
    role: Literal["user", "assistant", "system", "tool"]
    content: list[MessagePart] = Field(description="Partes tipadas del mensaje (discriminadas por `type`).")
    status: Literal["complete", "interrupted", "error"]
    parent_message_id: uuid.UUID | None = Field(
        default=None, description="Si el mensaje es una edicion/rama, el mensaje que reemplaza; null si no."
    )
    model: str | None = Field(default=None, description="Modelo que genero el mensaje (asistente); null si no consta.")
    input_tokens: int | None = Field(default=None, description="Tokens de entrada del turno, si se reportaron.")
    output_tokens: int | None = Field(default=None, description="Tokens de salida del turno, si se reportaron.")
    latency_ms: int | None = Field(default=None, description="Latencia del turno en ms, si se midio.")
    created_at: datetime


class MessagePage(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"items": [MSG_EXAMPLE], "next_before_seq": 2}]})

    items: list[MessageOut] = Field(description="Mensajes del mas nuevo al mas antiguo (seq descendente).")
    next_before_seq: int | None = Field(
        description="Pasalo como `before_seq` para pedir mensajes mas antiguos; null si no hay mas."
    )
