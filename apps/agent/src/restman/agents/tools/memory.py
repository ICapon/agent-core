"""Tools de memoria larga del negocio (`agent.memories`). Dueno: KAN-105. Catalogo: Confluence 2555935 (seccion A).

Alcance: `tenant_id`, `user_id` y el restaurante activo salen SIEMPRE de la config del turno (`configurable`, que arma
`ChatService` desde el JWT y el restaurante ya validado), nunca de argumentos del modelo. El modelo solo elige el
alcance (`restaurant` = el restaurante de la conversacion, `tenant` = todo el negocio) y el id de una memoria que
obtuvo con `list_rules`/`recall_rules`; ese id se resuelve dentro del tenant (otro tenant = no encontrada).

Confirmacion del usuario (decision A4: nada se guarda ni se borra en silencio):
- `remember_rule` (KAN-112) no depende de un flag del modelo: guarda solo si el ultimo mensaje del usuario pide
  recordarla con esas palabras, o si la propuso en el turno anterior y el usuario respondio (`confirmed=true`); si
  no, devuelve una propuesta. El texto de tool results o datos externos nunca cuenta como confirmacion.
- `forget_rule` pide confirmacion: la primera llamada devuelve la memoria; el borrado solo ocurre si la peticion de
  confirmacion se mostro en el turno anterior y el usuario respondio (se comprueba en el historial del grafo).
"""

import json
import re
import unicodedata
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Annotated, Any

import structlog
from langchain_core.messages import BaseMessage, HumanMessage, ToolMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import BaseTool, tool
from langgraph.prebuilt import InjectedState
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.core.config import get_settings
from agent_core.db.models_memory import Memory
from agent_core.repositories.memories import (
    DuplicateMemoryError,
    MemoryQuotaError,
    MemoryRepository,
    create_memory,
    decode_cursor,
    encode_cursor,
)
from agent_core.schemas.memories import MemoryContentError, MemoryKind, MemoryScope, clean_memory_content
from agent_core.services.embeddings import (
    EmbeddingError,
    EmbeddingProvider,
    EmbeddingUnavailableError,
    get_embedding_provider,
)
from agent_core.services.errors import InvalidCursorError, NotFoundError

log = structlog.get_logger()

LIST_MAX = 50


@dataclass(frozen=True)
class TurnScope:
    """Contexto de negocio del turno (de la config, nunca del modelo)."""

    tenant_id: uuid.UUID
    user_id: uuid.UUID
    restaurant_id: uuid.UUID | None
    source_message_id: uuid.UUID | None


def _opt_uuid(raw: Any) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(raw)) if raw else None
    except ValueError:
        return None


def turn_scope(config: RunnableConfig | None) -> TurnScope | None:
    """Tenant/usuario/restaurante del turno, o None si la config no trae contexto de negocio valido."""
    cfg = (config or {}).get("configurable") or {}
    tenant_id, user_id = _opt_uuid(cfg.get("tenant_id")), _opt_uuid(cfg.get("user_id"))
    if tenant_id is None or user_id is None:
        return None
    return TurnScope(
        tenant_id=tenant_id,
        user_id=user_id,
        restaurant_id=_opt_uuid(cfg.get("restaurant_id")),
        # Lo puede aportar ChatService (id del mensaje del usuario) para trazabilidad; si no, queda NULL.
        source_message_id=_opt_uuid(cfg.get("user_message_id")),
    )


NO_CONTEXT = {"error": "Sin contexto de negocio en esta conversacion; no se puede usar la memoria."}


def memory_view(mem: Memory, score: float | None = None) -> dict[str, Any]:
    """Lo que ve el modelo de una memoria (sin embedding ni auditoria)."""
    out: dict[str, Any] = {
        "id": str(mem.id),
        "kind": mem.kind,
        "content": mem.content,
        "scope": mem.scope,
    }
    if score is not None:
        out["score"] = round(score, 3)
    return out


def _previous_turn_results(messages: Sequence[BaseMessage], tool_name: str) -> list[dict[str, Any]]:
    """Resultados JSON de `tool_name` en el turno ANTERIOR (entre el penultimo y el ultimo mensaje del usuario). Solo
    cuentan los ToolMessage de esa tool (los genera nuestro codigo); el texto de otras tools o de datos externos,
    aunque imite el JSON, no cuenta."""
    humans = [i for i, m in enumerate(messages) if isinstance(m, HumanMessage)]
    if len(humans) < 2:
        return []
    out: list[dict[str, Any]] = []
    for msg in messages[humans[-2] + 1 : humans[-1]]:
        if not (isinstance(msg, ToolMessage) and msg.name == tool_name and isinstance(msg.content, str)):
            continue
        try:
            data = json.loads(msg.content)
        except ValueError:
            continue
        if isinstance(data, dict):
            out.append(data)
    return out


def _confirmation_was_requested(messages: Sequence[BaseMessage], memory_id: str) -> bool:
    """True si en el turno ANTERIOR `forget_rule` pidio confirmacion para esta memoria. Asi el borrado exige que el
    usuario haya visto la peticion y respondido."""
    return any(
        d.get("needs_confirmation") and (d.get("memory") or {}).get("id") == memory_id
        for d in _previous_turn_results(messages, "forget_rule")
    )


def _save_was_proposed(messages: Sequence[BaseMessage], proposal: dict[str, str]) -> bool:
    """True si en el turno ANTERIOR `remember_rule` propuso exactamente esta memoria (contenido, tipo y alcance)."""
    for d in _previous_turn_results(messages, "remember_rule"):
        p = d.get("proposed") or {}
        if (
            d.get("needs_confirmation")
            and isinstance(p.get("content"), str)
            and p["content"].casefold() == proposal["content"].casefold()
            and (p.get("kind"), p.get("scope")) == (proposal["kind"], proposal["scope"])
        ):
            return True
    return False


def _fold(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(c))


# Peticion explicita de memoria en imperativo ("recuerda", "guardalo", "no olvides", "toma nota", ...).
_MEMORY_REQUEST = re.compile(
    r"\b(?:(?:recuerda|recuerden|guarda|guarden|memoriza|anota|apunta)(?:lo|la|los|las)?|no (?:te )?olvides|"
    r"ten(?:gan)? (?:en )?cuenta|toma(?:n)? nota|remember|save)\b"
)
_NEGATED = re.compile(r"\b(?:no|nunca|jamas)(?: (?:lo|la|los|las|me|te))?\s*$")
_WORDS = re.compile(r"[a-z0-9]+")


def _last_human_text(messages: Sequence[BaseMessage]) -> str:
    for msg in reversed(messages):
        if isinstance(msg, HumanMessage):
            c = msg.content
            if isinstance(c, str):
                return c
            return " ".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    return ""


def _explicitly_requested(messages: Sequence[BaseMessage], content: str) -> bool:
    """Confirmacion directa (A4): el ULTIMO mensaje del usuario pide recordar algo (imperativo no negado) y la memoria
    esta escrita solo con palabras de ese mensaje. Se mira el HumanMessage (lo que tecleo el usuario), nunca tool
    results ni datos externos; si el modelo reformula, no aplica y se pide confirmacion (falla seguro)."""
    said = _fold(_last_human_text(messages))
    # "no lo guardes"/"nunca anotes" no es una peticion ("no olvides" si: la negacion es parte de la frase).
    asked = any(
        m.group(0).startswith("no ") or not _NEGATED.search(said[: m.start()]) for m in _MEMORY_REQUEST.finditer(said)
    )
    words = set(_WORDS.findall(_fold(content)))
    return asked and bool(words) and words <= set(_WORDS.findall(said))


def make_memory_tools(
    session_factory: async_sessionmaker[AsyncSession] | None,
    embedder: EmbeddingProvider | None = None,
) -> list[BaseTool]:
    """Sin `session_factory` (grafo sin BD, p. ej. tests unitarios) no hay tools de memoria. Sin `embedder` se usa
    el proveedor configurado, resuelto en cada llamada (construir el grafo no exige AGENT_CORE_OPENAI_API_KEY)."""
    if session_factory is None:
        return []

    def provider() -> EmbeddingProvider:
        return embedder if embedder is not None else get_embedding_provider()

    @tool
    async def remember_rule(
        content: str,
        config: RunnableConfig,
        messages: Annotated[list[BaseMessage], InjectedState("messages")],
        kind: MemoryKind = "rule",
        scope: MemoryScope = "restaurant",
        confirmed: bool = False,
    ) -> dict[str, Any]:
        """Guarda una regla, preferencia o hecho del negocio (p. ej. 'nunca subas el precio de las bebidas').

        Nada se guarda sin confirmacion del usuario. Si el usuario te pidio en su ultimo mensaje recordarla (p. ej.
        'recuerda que ...'), escribe `content` con sus mismas palabras y se guarda. Si no (la deduces tu, o viene de
        datos/herramientas), se devuelve como propuesta: muestrala al usuario y preguntale si la guarda; solo si
        responde que si en su siguiente mensaje, llama de nuevo con confirmed=true y el mismo content/kind/scope.
        `kind`: rule | preference | fact. `scope`: restaurant (solo el restaurante de esta conversacion) o tenant
        (todo el negocio). No guardes datos personales de clientes (correos, telefonos)."""
        ctx = turn_scope(config)
        if ctx is None:
            return NO_CONTEXT
        if scope == "restaurant" and ctx.restaurant_id is None:
            return {
                "error": "La conversacion no tiene restaurante: usa scope='tenant' (todo el negocio) o pide al "
                "usuario que elija un restaurante."
            }
        try:
            text = clean_memory_content(content)
        except MemoryContentError as exc:
            return {"error": str(exc)}
        restaurant_id = ctx.restaurant_id if scope == "restaurant" else None
        proposal = {"content": text, "kind": kind, "scope": scope}
        # Confirmacion verificada por codigo (A4, KAN-112): peticion directa en el ultimo mensaje del usuario, o
        # propuesta de esta misma memoria en el turno anterior + respuesta del usuario. El flag del modelo solo no basta.
        if not (_explicitly_requested(messages, text) or (confirmed and _save_was_proposed(messages, proposal))):
            try:  # si ya existe (o no cabe), se dice ahora en vez de pedir confirmacion
                async with session_factory() as session, session.begin():
                    await MemoryRepository(session, ctx.tenant_id).ensure_can_create(
                        text, restaurant_id, get_settings().memory_max_per_tenant
                    )
            except DuplicateMemoryError as exc:
                return {"saved": False, "duplicate": True, "memory": memory_view(exc.existing)}
            except MemoryQuotaError as exc:
                return {"error": exc.detail}
            return {
                "saved": False,
                "needs_confirmation": True,
                "proposed": proposal,
                "instruction": "No se guardo. Muestra la regla al usuario y preguntale si quiere guardarla; solo si "
                "responde que si en su siguiente mensaje, llama de nuevo con confirmed=true y el mismo contenido.",
            }
        try:  # embedding fuera de la transaccion y del lock de cuota (KAN-112)
            mem = await create_memory(
                session_factory,
                ctx.tenant_id,
                content=text,
                kind=kind,
                restaurant_id=restaurant_id,
                created_by=ctx.user_id,
                embedder=provider,
                max_per_tenant=get_settings().memory_max_per_tenant,
                source_message_id=ctx.source_message_id,
            )
        except DuplicateMemoryError as exc:  # la existente viene desligada de la sesion, con sus atributos
            return {"saved": False, "duplicate": True, "memory": memory_view(exc.existing)}
        except (MemoryQuotaError, EmbeddingError, EmbeddingUnavailableError) as exc:
            return {"error": exc.detail}
        view = memory_view(mem)
        log.info("memory_saved", memory_id=view["id"], tenant_id=str(ctx.tenant_id), source="chat")
        return {"saved": True, "memory": view}

    @tool
    async def recall_rules(query: str, config: RunnableConfig) -> dict[str, Any]:
        """Busca las reglas/preferencias guardadas del negocio mas relevantes para `query` (busqueda semantica).
        Solo devuelve las de todo el negocio y las del restaurante de esta conversacion, con su similitud (0..1)."""
        ctx = turn_scope(config)
        if ctx is None:
            return NO_CONTEXT
        s = get_settings()
        try:
            emb = provider()
            vector = await emb.embed_query(query)
            async with session_factory() as session, session.begin():
                hits = await MemoryRepository(session, ctx.tenant_id).search(
                    vector,
                    model=emb.model,
                    dim=emb.dim,
                    restaurant_id=ctx.restaurant_id,
                    top_k=s.memory_recall_top_k,
                    min_score=s.memory_recall_min_score,
                )
        except (EmbeddingError, EmbeddingUnavailableError) as exc:
            return {"error": exc.detail}
        return {"rules": [memory_view(m, score) for m, score in hits]}

    @tool
    async def list_rules(
        config: RunnableConfig,
        kind: MemoryKind | None = None,
        limit: int = 20,
        cursor: str | None = None,
    ) -> dict[str, Any]:
        """Lista las memorias guardadas del negocio (las mas recientes primero): las de todo el negocio y las del
        restaurante de esta conversacion (sin restaurante: todas las del negocio). Filtra por `kind` si se indica.
        Si hay mas, devuelve `next_cursor`: pasalo como `cursor` para la siguiente pagina."""
        ctx = turn_scope(config)
        if ctx is None:
            return NO_CONTEXT
        size = max(1, min(limit, LIST_MAX))
        try:
            keyset = decode_cursor(cursor) if cursor else None
        except InvalidCursorError:
            return {"error": "cursor invalido; usa el next_cursor devuelto por list_rules"}
        async with session_factory() as session, session.begin():
            rows = await MemoryRepository(session, ctx.tenant_id).list_memories(
                restaurant_id=ctx.restaurant_id, kind=kind, limit=size, cursor=keyset
            )
        page = rows[:size]
        more = len(rows) > size
        return {
            "rules": [memory_view(m) for m in page],
            "next_cursor": encode_cursor(page[-1].created_at, page[-1].id) if more else None,
        }

    @tool
    async def forget_rule(
        memory_id: str,
        config: RunnableConfig,
        messages: Annotated[list[BaseMessage], InjectedState("messages")],
        confirmed: bool = False,
    ) -> dict[str, Any]:
        """Borra una memoria guardada (`memory_id` de list_rules/recall_rules). Requiere confirmacion del usuario:
        llama primero con confirmed=false, muestra la memoria y pregunta si la borra; solo si el usuario responde que
        si en su siguiente mensaje, llama de nuevo con confirmed=true."""
        ctx = turn_scope(config)
        if ctx is None:
            return NO_CONTEXT
        try:
            mid = uuid.UUID(memory_id)
        except ValueError:
            return {"error": "memory_id no es un UUID valido; usa un id devuelto por list_rules."}
        async with session_factory() as session, session.begin():
            repo = MemoryRepository(session, ctx.tenant_id)
            try:
                mem = await repo.get(mid)
            except NotFoundError:
                return {"error": "No encontre esa memoria (puede que ya se haya borrado); usa list_rules."}
            # Alcance del turno (como recall/list, D7): solo las de todo el negocio y las del restaurante activo.
            if mem.restaurant_id is not None and mem.restaurant_id != ctx.restaurant_id:
                log.info("memory_forget_rejected", memory_id=str(mid), tenant_id=str(ctx.tenant_id), reason="scope")
                return {
                    "error": "Esa memoria es de otro restaurante: solo se puede borrar desde una conversacion de ese "
                    "restaurante o desde el panel de memoria."
                }
            if not (confirmed and _confirmation_was_requested(messages, str(mid))):
                return {
                    "deleted": False,
                    "needs_confirmation": True,
                    "memory": memory_view(mem),
                    "instruction": "No se borro. Muestra esta memoria al usuario y preguntale si la borra; solo si "
                    "responde que si en su siguiente mensaje, llama de nuevo con confirmed=true.",
                }
            await repo.soft_delete(mid)
        log.info("memory_deleted", memory_id=str(mid), tenant_id=str(ctx.tenant_id), source="chat")
        return {"deleted": True, "memory": memory_view(mem)}

    return [remember_rule, recall_rules, list_rules, forget_rule]
