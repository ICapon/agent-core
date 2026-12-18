import uuid

from pydantic import BaseModel, ConfigDict, Field, model_validator

from agent_core.schemas.parts import TOOL_CALL_ID_EX, ToolCallPart, ToolResultPart


class ErrorOut(BaseModel):
    detail: str = Field(examples=["Conversacion no encontrada"])


class ChatIn(BaseModel):
    message: str = Field(
        min_length=1, max_length=10_000, description="Mensaje del usuario.", examples=["Sube 10% las hamburguesas"]
    )
    conversation_id: uuid.UUID | None = Field(
        default=None,
        description="Conversacion existente. Si se omite se crea una nueva (su id llega en el evento `meta`).",
        examples=["3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10"],
    )
    restaurant_id: uuid.UUID | None = Field(
        default=None,
        description=(
            "Restaurante sobre el que opera el agente. tenant_id y user_id salen del JWT, nunca del body. Se valida "
            "contra el tenant del JWT (404 si no existe o es de otro tenant; 409 si la conversacion ya es de otro "
            "restaurante). Si se omite en una conversacion existente se usa el restaurante de la conversacion."
        ),
        examples=["9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"],
    )

    branch_id: uuid.UUID | None = Field(
        default=None,
        description=(
            "Sucursal activa del turno (opcional; requiere `restaurant_id`). Se valida contra las sucursales del "
            "restaurante (404 si no pertenece). Es solo el valor por defecto del turno: el agente la usa cuando el "
            "usuario no nombra otra sucursal; sin ella opera sobre todas. No se guarda en la conversacion."
        ),
        examples=["5b8e2a14-3c7d-4f60-9a1e-6d2c8b4f7e03"],
    )

    @model_validator(mode="after")
    def _branch_needs_restaurant(self) -> "ChatIn":
        if self.branch_id is not None and self.restaurant_id is None:
            raise ValueError("branch_id requiere restaurant_id")
        return self

    model_config = {
        "json_schema_extra": {
            "examples": [
                {"message": "Sube 10% las hamburguesas", "restaurant_id": "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"},
                {
                    "message": "Cierra hoy a las 6pm",
                    "restaurant_id": "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44",
                    "branch_id": "5b8e2a14-3c7d-4f60-9a1e-6d2c8b4f7e03",
                },
                {
                    "message": "Y las bebidas?",
                    "conversation_id": "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10",
                },
            ]
        }
    }


CONV_ID_EX = "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10"
MSG_ID_EX = "c4d2a9e7-1b63-4f05-8a7e-2d9b6c3f0e18"


class ChatMetaEvent(BaseModel):
    """Payload `data` del evento SSE `event: meta` (primer evento del turno)."""

    conversation_id: uuid.UUID = Field(description="Conversacion del turno (nueva o existente).")
    user_message_id: uuid.UUID = Field(description="Id del mensaje del usuario ya guardado.")
    user_seq: int = Field(description="Secuencia del mensaje del usuario en la conversacion.")

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "conversation_id": CONV_ID_EX,
                    "user_message_id": "b7e1c0a2-5f3d-4e8a-9c21-7a6d4f2e1b90",
                    "user_seq": 1,
                }
            ]
        }
    }


class ChatDeltaEvent(BaseModel):
    """Payload `data` del evento SSE `event: delta` (fragmento de texto; puede haber muchos)."""

    text: str = Field(description="Fragmento de texto de la respuesta; concatenar en orden.")

    model_config = {"json_schema_extra": {"examples": [{"text": "Listo, "}]}}


class ChatDoneEvent(BaseModel):
    """Payload `data` del evento SSE `event: done` (ultimo evento de un turno correcto)."""

    message_id: uuid.UUID = Field(description="Id del mensaje del asistente guardado (status=complete).")
    seq: int = Field(description="Secuencia del mensaje del asistente en la conversacion.")
    conversation_id: uuid.UUID = Field(description="Conversacion del turno.")

    model_config = {
        "json_schema_extra": {"examples": [{"message_id": MSG_ID_EX, "seq": 2, "conversation_id": CONV_ID_EX}]}
    }


class ChatErrorEvent(BaseModel):
    """Payload `data` del evento SSE `event: error` (reemplaza a `done` si el turno falla)."""

    detail: str = Field(description="Descripcion del fallo.")
    message_id: uuid.UUID = Field(description="Id del mensaje del asistente guardado con status=error (texto parcial).")

    model_config = {
        "json_schema_extra": {"examples": [{"detail": "El agente fallo al responder", "message_id": MSG_ID_EX}]}
    }


PROPOSAL_ID_EX = "5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f"


class ChatToolCallEvent(ToolCallPart):
    """Payload `data` del evento SSE `event: tool_call`: el asistente llamo a una tool.

    Misma forma que la parte `tool_call` que se guarda en el mensaje del asistente (el cliente puede anadirla tal
    cual a las partes del mensaje en curso)."""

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


class ChatToolResultEvent(ToolResultPart):
    """Payload `data` del evento SSE `event: tool_result`: resultado resumido de una tool call (`id` enlaza con el
    `tool_call`). Misma forma que la parte `tool_result` guardada; nunca trae el resultado completo."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "type": "tool_result",
                    "id": TOOL_CALL_ID_EX,
                    "name": "get_restaurant",
                    "ok": True,
                    "summary": "Tacos El Gordo: 2 sucursales (Centro, Norte).",
                    "ref": None,
                }
            ]
        }
    )


class ChatInterruptEvent(BaseModel):
    """Payload `data` del evento SSE `event: interrupt`: el grafo quedo en pausa esperando que el usuario apruebe o
    rechace una propuesta (`POST /proposals/{id}/approve|reject`). Nada se publica sin aprobacion."""

    proposal_id: uuid.UUID = Field(description="Propuesta pendiente de decision (status=pending).")
    kind: str | None = Field(
        description="Tipo de propuesta (p. ej. holiday_hours, close, price_change, pause); null si no aplica.",
    )

    model_config = ConfigDict(
        json_schema_extra={"examples": [{"proposal_id": PROPOSAL_ID_EX, "kind": "holiday_hours"}]}
    )


class ChatTitleEvent(BaseModel):
    """Payload `data` del evento SSE `event: title`: titulo generado automaticamente para la conversacion
    (tras el primer intercambio; nunca sobrescribe un titulo puesto por el usuario, `title_source=user`)."""

    conversation_id: uuid.UUID = Field(description="Conversacion renombrada.")
    title: str = Field(max_length=200, description="Nuevo titulo.")

    model_config = ConfigDict(
        json_schema_extra={"examples": [{"conversation_id": CONV_ID_EX, "title": "Precios de hamburguesas"}]}
    )


class ChatUsageEvent(BaseModel):
    """Payload `data` del evento SSE `event: usage`: consumo del turno (se guarda en el mensaje del asistente:
    `model`, `input_tokens`, `output_tokens`, `latency_ms`). Campos null si el proveedor no los reporta."""

    model: str | None = Field(description="Modelo que respondio.", examples=["claude-sonnet-5-5"])
    input_tokens: int | None = Field(ge=0, description="Tokens de entrada del turno.")
    output_tokens: int | None = Field(ge=0, description="Tokens de salida del turno.")
    latency_ms: int | None = Field(ge=0, description="Duracion del turno en milisegundos.")

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"model": "claude-sonnet-5-5", "input_tokens": 1834, "output_tokens": 212, "latency_ms": 2410}
            ]
        }
    )


# Contrato de eventos SSE de `POST /chat` (congelado en KAN-96). Orden de un turno:
#   meta -> (delta | tool_call | tool_result)* -> interrupt? -> usage? -> title? -> done | error
# `done`/`error` es siempre el ultimo evento. `tool_call`, `tool_result`, `interrupt`, `title` y `usage` estan
# reservados en el contrato y los emite el servicio a partir de KAN-97 (tools/uso), KAN-99 (titulo) y KAN-107
# (interrupt); un cliente debe ignorar eventos que no conozca.
SSE_EVENT_MODELS: dict[str, type[BaseModel]] = {
    "meta": ChatMetaEvent,
    "delta": ChatDeltaEvent,
    "done": ChatDoneEvent,
    "error": ChatErrorEvent,
    "tool_call": ChatToolCallEvent,
    "tool_result": ChatToolResultEvent,
    "interrupt": ChatInterruptEvent,
    "title": ChatTitleEvent,
    "usage": ChatUsageEvent,
}
SSE_EVENT_NAMES: dict[type[BaseModel], str] = {model: name for name, model in SSE_EVENT_MODELS.items()}
