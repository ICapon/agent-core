from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from agent_core.api.deps import CurrentPrincipal
from agent_core.core.ratelimit import RATE_LIMIT_RESPONSES, enforce_chat_rate_limit
from agent_core.schemas.chat import SSE_EVENT_MODELS, ChatIn, ErrorOut
from agent_core.services.chat import ChatService

router = APIRouter(prefix="/chat", tags=["chat"])

SSE_EXAMPLE = (
    'event: meta\ndata: {"conversation_id": "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10", '
    '"user_message_id": "b7e1c0a2-5f3d-4e8a-9c21-7a6d4f2e1b90", "user_seq": 1}\n\n'
    'event: delta\ndata: {"text": "Reviso el restaurante. "}\n\n'
    'event: tool_call\ndata: {"type": "tool_call", "id": "toolu_01A09q90qw90lq917835lq9", '
    '"name": "get_restaurant", "args": {"restaurant_id": "9a1c5f70-2e4b-4c68-8f0a-5d3e7b1c2a44"}}\n\n'
    'event: tool_result\ndata: {"type": "tool_result", "id": "toolu_01A09q90qw90lq917835lq9", '
    '"name": "get_restaurant", "ok": true, "summary": "Tacos El Gordo: 2 sucursales (Centro, Norte).", '
    '"ref": null}\n\n'
    'event: delta\ndata: {"text": "Listo, preparo la propuesta."}\n\n'
    'event: usage\ndata: {"model": "claude-sonnet-5-5", "input_tokens": 1834, "output_tokens": 212, '
    '"latency_ms": 2410}\n\n'
    'event: done\ndata: {"message_id": "c4d2a9e7-1b63-4f05-8a7e-2d9b6c3f0e18", "seq": 2, '
    '"conversation_id": "3f2b8c1e-6d1a-4a39-9d57-0c7f1d9a2b10"}\n\n'
)


def get_chat_service(request: Request) -> ChatService:
    return ChatService(
        request.app.state.session_factory, request.app.state.graph, request.app.state.business_client
    )


@router.post(
    "",
    operation_id="sendChatMessage",
    dependencies=[Depends(enforce_chat_rate_limit)],
    summary="Enviar un mensaje al agente (streaming SSE)",
    description=(
        "Guarda el mensaje del usuario, ejecuta el grafo del agente y responde con `text/event-stream`.\n\n"
        "Eventos: `meta` (ids de la conversacion y del mensaje del usuario), `delta` (fragmentos de texto), "
        "`tool_call` (el asistente llama a una tool: `id`, `name`, `args`), `tool_result` (resultado resumido, "
        "enlazado por `id`; truncado a 2000 caracteres, nunca el resultado completo; `ok=false` si la tool fallo), "
        "`usage` (modelo, tokens y latencia del turno; solo si el proveedor los reporta), `done` (mensaje del "
        "asistente guardado) o `error` (reemplaza a `done` si el turno falla). `interrupt` se emite cuando el "
        "turno deja una propuesta de cambio pendiente de aprobacion (`proposal_id`, `kind`), justo antes de `done`; "
        "`title` lleva el titulo automatico. Un cliente debe ignorar los eventos que no conozca. Cada evento es un frame SSE "
        "`event: <nombre>\\ndata: <json>\\n\\n`; el JSON de `data` esta tipado en los schemas `ChatMetaEvent`, "
        "`ChatDeltaEvent`, `ChatToolCallEvent`, `ChatToolResultEvent`, `ChatInterruptEvent`, `ChatTitleEvent`, "
        "`ChatUsageEvent`, `ChatDoneEvent` y `ChatErrorEvent` (ver `x-sse-events`). Orden: `meta`, "
        "(`delta` | `tool_call` | `tool_result`)*, `usage`?, `title`?, y `done` o `error` siempre al final; "
        "`tool_call` siempre precede a su `tool_result`.\n\n"
        "Persistencia: el mensaje del asistente se guarda una vez al terminar el turno como partes tipadas en orden "
        "(`text`, `tool_call`, `tool_result`), junto con `model`, `input_tokens`, `output_tokens` y `latency_ms`. "
        "Si el stream se corta se guarda lo acumulado (incluidas las tool calls ya emitidas) con "
        "`status=interrupted`; si el turno falla, con `status=error`.\n\n"
        "`tenant_id` y `user_id` salen del JWT. Si `conversation_id` no pertenece al usuario responde 404.\n\n"
        "Concurrencia: solo hay un turno a la vez por conversacion. Si ya hay uno en curso responde 409 con el "
        "codigo de dominio `conversation_busy` (no se guarda nada); el lock se libera siempre al terminar el turno "
        "(fin, error o desconexion) y vence solo si el proceso cae. Si la conversacion se creo con otra version del "
        "grafo, el hilo del agente se reinicia desde el historial guardado y las propuestas pendientes de esa "
        "conversacion pasan a `expired` (se avisa con un `delta` al inicio del turno).\n\n"
        "`restaurant_id` (opcional) se valida contra el tenant del JWT consultando la App API: si no existe o es de "
        "otro tenant responde 404 y no se crea ni modifica nada. Una conversacion nueva guarda su `restaurant_id`; "
        "si una conversacion existente ya tiene otro restaurante responde 409; si se omite en una existente se "
        "reutiliza el de la conversacion. Si no se puede verificar el turno se rechaza (502 App API caida, 503 "
        "servicio de negocio sin configurar). `branch_id` (opcional, requiere `restaurant_id`) es la sucursal "
        "seleccionada en la app: se valida contra las sucursales del restaurante (404 `Sucursal no encontrada`) y "
        "el agente la usa por defecto en ese turno; no se guarda en la conversacion. Limite de uso: 429 con `Retry-After` si el usuario o su negocio "
        "superan los mensajes por minuto configurados."
    ),
    response_class=StreamingResponse,
    responses={
        **RATE_LIMIT_RESPONSES,
        200: {
            "description": "Flujo SSE del turno.",
            "content": {
                "text/event-stream": {
                    "schema": {"type": "string"},
                    "example": SSE_EXAMPLE,
                    "x-sse-events": {
                        name: {"$ref": f"#/components/schemas/{m.__name__}"} for name, m in SSE_EVENT_MODELS.items()
                    },
                }
            },
        },
        401: {
            "model": ErrorOut,
            "description": "Falta el JWT o es invalido/expirado.",
            "content": {"application/json": {"example": {"detail": "No autenticado"}}},
        },
        404: {
            "model": ErrorOut,
            "description": (
                "La conversacion no existe o es de otro tenant/usuario, o el `restaurant_id` no existe o es de "
                "otro tenant, o el `branch_id` no es una sucursal de ese restaurante."
            ),
            "content": {
                "application/json": {
                    "examples": {
                        "conversation": {"value": {"detail": "Conversacion no encontrada"}},
                        "restaurant": {"value": {"detail": "Restaurante no encontrado"}},
                        "branch": {"value": {"detail": "Sucursal no encontrada"}},
                    }
                }
            },
        },
        409: {
            "model": ErrorOut,
            "description": (
                "La conversacion ya pertenece a otro restaurante que el `restaurant_id` enviado, o ya hay un turno "
                "en curso en la conversacion (codigo de dominio `conversation_busy`; reintenta al terminar)."
            ),
            "content": {
                "application/json": {
                    "examples": {
                        "restaurant": {
                            "value": {
                                "detail": "La conversacion pertenece a otro restaurante; inicia una conversacion nueva"
                            }
                        },
                        "conversation_busy": {
                            "value": {
                                "detail": "La conversacion tiene un turno en curso; espera a que termine e intenta de nuevo"
                            }
                        },
                    }
                }
            },
        },
        502: {
            "model": ErrorOut,
            "description": "No se pudo verificar el restaurante: la App API fallo.",
            "content": {
                "application/json": {
                    "example": {"detail": "No se pudo verificar el restaurante; intenta de nuevo mas tarde"}
                }
            },
        },
        503: {
            "model": ErrorOut,
            "description": "No se puede verificar el restaurante: servicio de negocio no configurado.",
            "content": {
                "application/json": {
                    "example": {"detail": "No se puede verificar el restaurante: servicio de negocio no configurado"}
                }
            },
        },
    },
)
async def chat(
    body: ChatIn, principal: CurrentPrincipal, service: Annotated[ChatService, Depends(get_chat_service)]
) -> StreamingResponse:
    turn = await service.start_turn(body, principal)
    return StreamingResponse(
        service.stream(turn),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        # Red de seguridad del lock por conversacion: si el cliente corta antes del primer byte el generador nunca
        # arranca y su `finally` no corre; la tarea de fondo corre al cerrar la respuesta (idempotente, por owner).
        background=BackgroundTask(service.release_lock, turn),
    )
