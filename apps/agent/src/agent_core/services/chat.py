"""Turno de chat: persiste el mensaje del usuario, corre el grafo LangGraph con checkpointer y emite SSE.

Reglas (plan Confluence 1146881, seccion 4):
- El mensaje del usuario se guarda al recibirlo.
- El del asistente se guarda UNA vez al terminar el turno (no por token). Si el stream se corta
  (cliente desconecta / cancelacion) se guarda lo acumulado con status=interrupted.
- restaurant_id del body se valida contra el tenant del JWT (App API /internal); la conversacion lo guarda.
- thread_id del checkpointer = conversation_id, que solo se acepta si pertenece al tenant/usuario del JWT.
"""

import asyncio
import json
import time
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import aclosing
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import structlog
from langchain_core.messages import AIMessageChunk, HumanMessage, ToolMessage
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.agents.context import BRANCH_ID_CONFIG_KEY, BRANCH_NAME_CONFIG_KEY, SUMMARY_CONFIG_KEY
from agent_core.agents.nodes.guard import turn_run_config
from agent_core.agents.prompts import PROMPT_VERSION
from agent_core.agents.state import GRAPH_VERSION
from agent_core.core.config import get_settings
from agent_core.core.observability import langfuse_config, turn_context
from agent_core.core.security import Principal
from agent_core.repositories.conversations import ConversationRepository
from agent_core.schemas.chat import ChatIn, ChatInterruptEvent, ChatToolCallEvent, ChatToolResultEvent, ChatUsageEvent
from agent_core.schemas.parts import ProposalRefPart, TextPart, ToolCallPart, ToolResultPart, dump_parts
from agent_core.services.business_client import BusinessClient, BusinessClientError, BusinessNotFoundError
from agent_core.services.errors import (
    BadGatewayError,
    ConflictError,
    NotFoundError,
    ServiceUnavailableError,
)
from agent_core.services.graph_compat import INCOMPATIBLE_NOTICE, CompatResult, check_thread_compat
from agent_core.services.locks import acquire_conversation_lock, release_conversation_lock
from agent_core.services.proposals import pending_proposal_interrupts
from agent_core.services.turn_hooks import TurnContext, run_turn_hooks

log = structlog.get_logger()

TITLE_MAX = 60


@dataclass(frozen=True)
class Turn:
    conversation_id: uuid.UUID
    user_message_id: uuid.UUID
    user_seq: int
    principal: Principal
    message: str
    restaurant_id: uuid.UUID | None
    summary: str | None = None  # resumen rodante vigente (KAN-106); lo antepone agents/context.py a la ventana
    lock_owner: uuid.UUID | None = None  # token del lock por conversacion (KAN-110); stream() lo libera siempre
    branch_id: uuid.UUID | None = None  # sucursal activa del turno (ya validada contra el restaurante); no se persiste
    branch_name: str | None = None


def sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _text_of(chunk: Any) -> str:
    """Texto de un chunk de modelo; ignora tool calls, ToolMessages y bloques no textuales."""
    if not isinstance(chunk, AIMessageChunk):
        return ""
    content = chunk.content
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")


def _now() -> float:
    """Reloj monotono del turno (inyectable en tests)."""
    return time.monotonic()


def _summarize(content: Any) -> str:
    """Resumen acotado del resultado de una tool (nunca se guarda el resultado completo)."""
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        text = "".join(b.get("text", "") if isinstance(b, dict) else str(b) for b in content)
    else:
        text = json.dumps(content, ensure_ascii=False, default=str)
    return ToolResultPart(id="", ok=True, summary=text).summary  # el validador trunca a TOOL_RESULT_SUMMARY_MAX


class TurnRecorder:
    """Acumula lo que ocurre en un turno: partes tipadas (texto, tool_call, tool_result en orden) y uso.

    `feed` recibe cada mensaje del stream `messages` del grafo y devuelve los eventos SSE a emitir. Los tool calls
    llegan fragmentados (`tool_call_chunks`): se emiten completos (`tool_call`) justo antes de su primer resultado
    o al cerrar el turno, de modo que `tool_call` siempre precede a su `tool_result`.
    """

    def __init__(self) -> None:
        self.parts: list[dict[str, Any]] = []
        self.text: list[str] = []  # texto acumulado desde la ultima parte no textual
        self.all_text: list[str] = []
        self.model: str | None = None
        self.input_tokens: int | None = None
        self.output_tokens: int | None = None
        self._pending: dict[tuple[Any, ...], dict[str, Any]] = {}
        self._emitted: set[str] = set()

    def _flush_text(self) -> None:
        if self.text:
            self.parts.extend(dump_parts([TextPart(text="".join(self.text))]))
            self.text = []

    def flush_tool_calls(self) -> list[tuple[str, dict[str, Any]]]:
        events: list[tuple[str, dict[str, Any]]] = []
        for call in self._pending.values():
            if not call.get("id") or call["id"] in self._emitted:
                continue
            try:
                args = json.loads(call["args"]) if call["args"] else {}
            except json.JSONDecodeError:
                args = {}
            part = ToolCallPart(id=call["id"], name=call["name"] or "", args=args if isinstance(args, dict) else {})
            self._flush_text()
            self.parts.extend(dump_parts([part]))
            self._emitted.add(part.id)
            events.append(("tool_call", ChatToolCallEvent(**part.model_dump()).model_dump(mode="json")))
        self._pending = {}
        return events

    def feed(self, ns: Any, chunk: Any) -> list[tuple[str, dict[str, Any]]]:
        if isinstance(chunk, ToolMessage):
            events = self.flush_tool_calls()
            part = ToolResultPart(
                id=chunk.tool_call_id,
                name=chunk.name,
                ok=chunk.status != "error",
                summary=_summarize(chunk.content),
            )
            self._flush_text()
            self.parts.extend(dump_parts([part]))
            events.append(("tool_result", ChatToolResultEvent(**part.model_dump()).model_dump(mode="json")))
            return events
        if not isinstance(chunk, AIMessageChunk):
            return []
        events: list[tuple[str, dict[str, Any]]] = []
        if chunk.usage_metadata:
            self.input_tokens = (self.input_tokens or 0) + int(chunk.usage_metadata.get("input_tokens") or 0)
            self.output_tokens = (self.output_tokens or 0) + int(chunk.usage_metadata.get("output_tokens") or 0)
        meta = chunk.response_metadata or {}
        self.model = meta.get("model_name") or meta.get("model") or self.model
        for tc in chunk.tool_call_chunks or []:
            key = (str(ns), tc.get("index"))  # chunk.id cambia por fragmento: no sirve de clave
            cur = self._pending.get(key)
            if cur is not None and tc.get("id") and cur["id"] and tc["id"] != cur["id"]:
                key = (*key, tc["id"])  # otra tool call con el mismo index
                cur = None
            if cur is None:
                cur = {"id": None, "name": "", "args": ""}
                self._pending[key] = cur
            cur["id"] = tc.get("id") or cur["id"]
            cur["name"] = cur["name"] or tc.get("name") or ""
            cur["args"] += tc.get("args") or ""
        delta = _text_of(chunk)
        if delta:
            self.text.append(delta)
            self.all_text.append(delta)
            events.append(("delta", {"text": delta}))
        return events

    def finish(self) -> list[tuple[str, dict[str, Any]]]:
        """Cierra el turno: emite tool calls sin resultado y deja el texto restante como ultima parte."""
        events = self.flush_tool_calls()
        if self.text or not self.parts:
            self.parts.extend(dump_parts([TextPart(text="".join(self.text))]))
            self.text = []
        return events

    def usage(self, latency_ms: int) -> dict[str, Any]:
        return {
            "model": self.model,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "latency_ms": latency_ms,
        }


class ChatService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        graph: Any,
        business_client: BusinessClient | None = None,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.clock = clock or (lambda: datetime.now(UTC))  # inyectable en tests (TTL del lock sin sleeps)
        self.session_factory = session_factory
        self.graph = graph
        self.business_client = business_client

    async def _check_restaurant(self, restaurant_id: uuid.UUID, principal: Principal):
        """El restaurante debe pertenecer al tenant del JWT. Falla cerrado: sin poder verificarlo no hay turno."""
        if self.business_client is None:
            raise ServiceUnavailableError("No se puede verificar el restaurante: servicio de negocio no configurado")
        try:
            return await self.business_client.get_restaurant(principal.tenant_id, restaurant_id)
        except BusinessNotFoundError as exc:
            # 404 (no 403): no revela si el restaurante existe en otro tenant.
            raise NotFoundError("Restaurante no encontrado") from exc
        except BusinessClientError as exc:
            raise BadGatewayError("No se pudo verificar el restaurante; intenta de nuevo mas tarde") from exc

    async def start_turn(self, body: ChatIn, principal: Principal) -> Turn:
        """Valida/crea la conversacion y guarda el mensaje del usuario.

        Falla antes de abrir el stream: 404 (conversacion o restaurante ajenos), 409 (restaurant_id distinto al de
        la conversacion, o turno en curso en la conversacion: lock por conversacion, KAN-110), 502/503 (no se pudo verificar el restaurante contra la App API).
        """
        branch_name: str | None = None
        if body.restaurant_id is not None:
            detail = await self._check_restaurant(body.restaurant_id, principal)
            if body.branch_id is not None:
                branch = next((b for b in detail.branches if b.id == body.branch_id), None)
                if branch is None:
                    raise NotFoundError("Sucursal no encontrada")
                branch_name = branch.name
        async with self.session_factory() as session, session.begin():
            repo = ConversationRepository(session, principal)
            if body.conversation_id is not None:
                conv = await repo.get(body.conversation_id)
                if body.restaurant_id is not None and conv.restaurant_id not in (None, body.restaurant_id):
                    raise ConflictError("La conversacion pertenece a otro restaurante; inicia una conversacion nueva")
                if conv.restaurant_id is None and body.restaurant_id is not None:
                    conv.restaurant_id = body.restaurant_id  # conversacion legacy: se asocia (ya validado)
                restaurant_id = conv.restaurant_id
            else:
                restaurant_id = body.restaurant_id
                conv = await repo.create(title=body.message.strip()[:TITLE_MAX], restaurant_id=restaurant_id)
            # Lock antes de guardar nada: si hay un turno en curso se responde 409 y el rollback no deja mensaje huerfano.
            owner = await acquire_conversation_lock(
                session, conv.id, principal.tenant_id, get_settings().conversation_lock_ttl_seconds, self.clock()
            )
            msg = await repo.add_message(conv.id, "user", [{"type": "text", "text": body.message}])
            return Turn(
                conv.id, msg.id, msg.seq, principal, body.message, restaurant_id, conv.summary, owner,
                body.branch_id, branch_name,
            )

    async def _save_assistant(self, turn: Turn, rec: TurnRecorder, status: str, latency_ms: int | None = None):
        usage = rec.usage(latency_ms) if latency_ms is not None else {}
        async with self.session_factory() as session, session.begin():
            repo = ConversationRepository(session, turn.principal)
            return await repo.add_message(turn.conversation_id, "assistant", rec.parts, status, **usage)

    async def _guard_reply(self, config: dict[str, Any]) -> str:
        """Texto del rechazo del guard si el turno termino sin respuesta del modelo; "" en cualquier otro caso."""
        try:
            state = await self.graph.aget_state(config)
            messages = (state.values or {}).get("messages") or []
        except Exception:
            log.exception("guard_reply_lookup_failed")
            return ""
        last = messages[-1] if messages else None
        if last is not None and getattr(last, "name", None) == "guard" and isinstance(last.content, str):
            return last.content
        return ""

    async def _interrupt_events(self, config: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
        """Eventos `interrupt` de las propuestas que dejaron el hilo en pausa (vacio si no hay o no se pudo leer)."""
        try:
            pending = await pending_proposal_interrupts(self.graph, config)
        except Exception:
            log.exception("interrupt_lookup_failed")
            return []
        return [
            ("interrupt", ChatInterruptEvent(proposal_id=p.proposal_id, kind=p.kind).model_dump(mode="json"))
            for p in pending
        ]

    async def release_lock(self, turn: Turn) -> None:
        if turn.lock_owner is None:
            return
        try:
            async with self.session_factory() as session, session.begin():
                await release_conversation_lock(session, turn.conversation_id, turn.lock_owner)
        except Exception:
            # Si no se pudo liberar, el TTL del lock lo recupera; nunca debe romper el cierre del stream.
            log.exception("conversation_lock_release_failed", conversation_id=str(turn.conversation_id))

    async def stream(self, turn: Turn) -> AsyncIterator[str]:
        """Corre el turno y libera SIEMPRE el lock por conversacion (fin normal, error, desconexion o cancelacion)."""
        try:
            async with aclosing(self._stream(turn)) as events:
                async for frame in events:
                    yield frame
        finally:
            await asyncio.shield(self.release_lock(turn))

    async def _check_compat(self, turn: Turn) -> CompatResult:
        return await check_thread_compat(
            self.graph,
            self.session_factory,
            turn.principal,
            turn.conversation_id,
            turn.user_seq,
            get_settings().context_max_messages,
            self.clock(),
        )

    async def _stream(self, turn: Turn) -> AsyncIterator[str]:
        yield sse(
            "meta",
            {
                "conversation_id": str(turn.conversation_id),
                "user_message_id": str(turn.user_message_id),
                "user_seq": turn.user_seq,
            },
        )
        inputs: dict[str, Any] = {
            "messages": [HumanMessage(turn.message)],
            "user_id": turn.principal.user_id,
            "graph_version": GRAPH_VERSION,  # queda en cada checkpoint (D4); ver services/graph_compat.py
        }
        if turn.restaurant_id is not None:
            inputs["restaurant_id"] = turn.restaurant_id
        config: dict[str, Any] = {
            **turn_run_config(),  # recursion_limit (A6)
            "configurable": {
                "thread_id": str(turn.conversation_id),
                "tenant_id": str(turn.principal.tenant_id),
                "user_id": str(turn.principal.user_id),
                "user_message_id": str(turn.user_message_id),  # source_message_id de las memorias creadas en el turno
            }
        }
        # Langfuse (no-op si esta apagado): callbacks + session=conversacion, user, tenant; sin contenido en metadata.
        with turn_context(
            tenant_id=turn.principal.tenant_id, conversation_id=turn.conversation_id, user_id=turn.principal.user_id
        ):
            lf = langfuse_config(name="chat_turn", extra_tags=[f"prompt:{PROMPT_VERSION}", f"graph:{GRAPH_VERSION}"])
        if lf:
            config["callbacks"] = lf["callbacks"]
            config["run_name"] = lf["run_name"]
            config["metadata"] = {**lf["metadata"], "prompt_version": PROMPT_VERSION}
        if turn.summary:
            config["configurable"][SUMMARY_CONFIG_KEY] = turn.summary
        if turn.restaurant_id is not None:
            config["configurable"]["restaurant_id"] = str(turn.restaurant_id)
        if turn.branch_id is not None and turn.branch_name is not None:
            config["configurable"][BRANCH_ID_CONFIG_KEY] = str(turn.branch_id)
            config["configurable"][BRANCH_NAME_CONFIG_KEY] = turn.branch_name
        rec = TurnRecorder()
        started = _now()

        def latency() -> int:
            return max(0, round((_now() - started) * 1000))

        try:
            # D4: un checkpoint de otra version del grafo no se reanuda; se reinicia el hilo sembrado desde `messages`.
            compat = await self._check_compat(turn)
            if compat.reset:
                inputs["messages"] = [*compat.seed, HumanMessage(turn.message)]
                if compat.expired_proposals:
                    rec.text.append(INCOMPATIBLE_NOTICE + "\n\n")
                    rec.all_text.append(INCOMPATIBLE_NOTICE + "\n\n")
                    yield sse("delta", {"text": INCOMPATIBLE_NOTICE + "\n\n"})
            # subgraphs=True: los agentes ReAct son subgrafos; sin esto no se emiten tokens, solo el mensaje final.
            # aclosing: si nos cortan, el stream del grafo se cierra limpio (sin corrutinas huerfanas).
            async with aclosing(
                self.graph.astream(inputs, config, stream_mode="messages", subgraphs=True)
            ) as graph_stream:
                async for ns, (chunk, _meta) in graph_stream:
                    for event, data in rec.feed(ns, chunk):
                        yield sse(event, data)
            # KAN-107: el grafo se pauso en un `interrupt()` de propuesta (HITL). Se avisa al cliente y el turno
            # termina normal (`done`); la decision llega por POST /proposals/{id}/approve|reject.
            interrupt_events = await self._interrupt_events(config)
            for event, data in interrupt_events:
                yield sse(event, data)
            if not rec.all_text:
                # El guard corta el turno con un AIMessage(name="guard") que no sale de un LLM y por eso no llega
                # por stream_mode="messages": se emite como delta para que el usuario vea el motivo del rechazo.
                guard_text = await self._guard_reply(config)
                if guard_text:
                    rec.text.append(guard_text)
                    rec.all_text.append(guard_text)
                    yield sse("delta", {"text": guard_text})
            for event, data in rec.finish():
                yield sse(event, data)
            # Se persiste la referencia: sin ella la tarjeta de aprobacion solo existiria en el stream en vivo
            # y desapareceria al recargar el chat.
            rec.parts.extend(
                dump_parts([ProposalRefPart(proposal_id=data["proposal_id"]) for ev, data in interrupt_events if ev == "interrupt"])
            )
        except (asyncio.CancelledError, GeneratorExit):
            # Cliente desconectado: se guarda lo acumulado (texto y tool calls) aunque nos cancelen de nuevo.
            rec.finish()
            await asyncio.shield(self._save_assistant(turn, rec, "interrupted", latency()))
            raise
        except Exception:
            log.exception("chat_turn_failed", conversation_id=str(turn.conversation_id))
            rec.finish()
            msg = await self._save_assistant(turn, rec, "error", latency())
            yield sse("error", {"detail": "El agente fallo al responder", "message_id": str(msg.id)})
            return
        usage = rec.usage(latency())
        msg = await self._save_assistant(turn, rec, "complete", usage["latency_ms"])
        # `usage` solo se emite si el proveedor reporto modelo o tokens (el contrato permite campos null).
        if usage["model"] is not None or usage["input_tokens"] is not None or usage["output_tokens"] is not None:
            yield sse("usage", ChatUsageEvent(**usage).model_dump(mode="json"))
        # Ganchos post-turno (titulo, resumen...): sus eventos SSE salen antes de `done`, que sigue siendo el ultimo.
        hook_ctx = TurnContext(turn, msg.id, msg.seq, "".join(rec.all_text), self.session_factory)
        for event, data in await run_turn_hooks(hook_ctx):
            yield sse(event, data)
        yield sse(
            "done",
            {"message_id": str(msg.id), "seq": msg.seq, "conversation_id": str(turn.conversation_id)},
        )
