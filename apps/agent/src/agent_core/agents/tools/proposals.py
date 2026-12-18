"""Tools de propuesta con aprobacion humana (framework generico). Dueno: KAN-107.

Plan Confluence 2555905 (D8) y 2555935 (T-T5). Las tools de escritura NUNCA aplican cambios: validan, insertan una fila
`pending` en `agent.change_proposals` y pausan el grafo con `interrupt()` hasta que el usuario aprueba o rechaza desde
`POST /proposals/{id}/approve|reject` (que reanuda con `Command(resume=...)`).

Este modulo es el NUCLEO: arma la funcion `propose` (comun a todos los tipos) y reune las tools que cada
`ProposalHandler` registrado aporta (ver `agent_core/proposals/registry.py`). Para sumar un tipo de propuesta se registra
un handler; no se edita este archivo.

Seguridad (todo se verifica por codigo, nunca por texto del modelo):
- `tenant_id`, `user_id` y la conversacion salen de la config del turno (la arma `ChatService` desde el JWT), nunca de
  argumentos del modelo.
- `after` se valida en el handler; lo que se aprueba es lo guardado, no lo que diga el modelo.
- Al reanudar, la tool vuelve a ejecutarse desde el principio (semantica de `interrupt()`): la propuesta se busca por
  `tool_call_id` (no se duplica) y el resultado que ve el modelo sale del ESTADO EN BD, no del valor del resume.
"""

import inspect
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import structlog
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import BaseTool
from langgraph.types import interrupt
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import agent_core.proposals as proposal_registry
from agent_core.agents.tools.memory import NO_CONTEXT, turn_scope
from agent_core.core.config import get_settings
from agent_core.db.models_proposals import ChangeProposal
from agent_core.proposals import ProposalInputError, ProposalToolkit
from agent_core.repositories.proposals import ProposalRepository
from agent_core.services.business_client import BusinessClient, BusinessClientError
from agent_core.services.errors import ConflictError

log = structlog.get_logger()

__all__ = ["ProposalInputError", "make_proposal_tools"]


def _utcnow() -> datetime:
    """Reloj inyectable en tests."""
    return datetime.now(UTC)


def _outcome(row: ChangeProposal) -> dict[str, Any]:
    """Lo que ve el modelo tras reanudar: SIEMPRE el estado de la BD, nunca el texto del resume."""
    handler = proposal_registry.get_handler(row.kind)
    if handler is not None and handler.outcome is not None:
        custom = handler.outcome(row)
        if custom is not None:
            return custom
    base = {"proposal_id": str(row.id), "kind": row.kind, "summary": row.summary, "published": False}
    result = row.apply_result or {}
    if row.status == "applied":
        return {
            **base,
            "status": "applied",
            "published": True,
            "message": "El usuario aprobo y el cambio YA esta aplicado y verificado.",
        }
    if row.status == "error":
        failed = [r for r in (result.get("results") or []) if r.get("status") != "applied"]
        return {
            **base,
            "status": "error",
            "message": "El usuario aprobo, pero NO se confirmaron todos los cambios. Dilo asi; no afirmes que se aplico.",
            "problems": [{"status": r.get("status"), "detail": r.get("detail")} for r in failed][:10]
            or [result.get("error") or "No se confirmaron los cambios (sin detalle)."],
        }
    if row.status == "approved" and result.get("publish_status") == "unsupported":
        detail = ((result.get("results") or [{}])[0]).get("detail") or "el destino no esta listo"
        return {
            **base,
            "status": "approved",
            "publish_status": "unsupported",
            "message": f"El usuario aprobo la propuesta, pero NO se aplico: {detail}. No afirmes que esta aplicada.",
        }
    if row.status == "approved":
        return {
            **base,
            "status": row.status,
            "message": "El usuario aprobo la propuesta. Aun NO esta aplicada: queda registrada como aprobada. "
            "Dilo asi al usuario.",
        }
    if row.status == "rejected":
        return {**base, "status": "rejected", "message": "El usuario rechazo la propuesta. No se hizo ningun cambio."}
    if row.status == "expired":
        return {**base, "status": "expired", "message": "La propuesta expiro sin decision. No se hizo ningun cambio."}
    return {**base, "status": row.status, "message": "La propuesta sigue pendiente de decision. No se hizo ningun cambio."}


def make_proposal_tools(
    client: BusinessClient | None,
    session_factory: async_sessionmaker[AsyncSession] | None,
    clock: Callable[[], datetime] | None = None,
) -> list[BaseTool]:
    """Tools de todos los handlers registrados. Sin cliente de negocio o sin BD (propuestas) no hay tools."""
    if client is None or session_factory is None:
        return []
    now_fn = clock or _utcnow

    async def propose(
        kind: str,
        config: RunnableConfig,
        tool_call_id: str,
        build: Callable[[datetime], Any],  # (summary, before, after) o awaitable de esa tupla
    ) -> dict[str, Any]:
        handler = proposal_registry.get_handler(kind)
        if handler is None:
            return {"error": f"Tipo de propuesta no soportado: {kind}."}
        ctx = turn_scope(config)
        if ctx is None:
            return NO_CONTEXT
        raw_thread = ((config or {}).get("configurable") or {}).get("thread_id")
        try:
            conversation_id = uuid.UUID(str(raw_thread)) if raw_thread else None
        except ValueError:
            conversation_id = None
        # Al reanudar tras `interrupt()` esta funcion corre otra vez desde el principio: la propuesta ya existe.
        async with session_factory() as session, session.begin():
            existing = await ProposalRepository(session, ctx.tenant_id).get_by_tool_call(tool_call_id, conversation_id)
        if existing is None:
            try:
                built = build(now_fn())
                summary, before, after = await built if inspect.isawaitable(built) else built
                if handler.validate is not None:
                    handler.validate(before, after)
            except (ProposalInputError, BusinessClientError) as exc:
                return {"error": str(exc)}
            try:
                async with session_factory() as session, session.begin():
                    existing = await ProposalRepository(session, ctx.tenant_id).create(
                        conversation_id=conversation_id,
                        kind=kind,
                        summary=summary,
                        before=before,
                        after=after,
                        created_by=ctx.user_id,
                        tool_call_id=tool_call_id,
                        ttl=timedelta(hours=get_settings().proposal_ttl_hours),
                        now=now_fn(),
                    )
            except ConflictError as exc:
                return {"error": exc.detail}
            log.info("proposal_created", proposal_id=str(existing.id), kind=kind, tenant_id=str(ctx.tenant_id))
        proposal_id = existing.id
        # Pausa el grafo. El payload solo identifica la propuesta; el contenido a aprobar vive en la BD.
        interrupt({"proposal_id": str(proposal_id), "kind": kind})
        async with session_factory() as session, session.begin():
            row = await ProposalRepository(session, ctx.tenant_id).get(proposal_id)
        return _outcome(row)

    toolkit = ProposalToolkit(client=client, propose=propose)
    tools: list[BaseTool] = []
    seen: set[str] = set()
    for handler in proposal_registry.handlers():
        if handler.tools is None:
            continue
        for t in handler.tools(toolkit):
            if t.name not in seen:
                seen.add(t.name)
                tools.append(t)
    return tools
