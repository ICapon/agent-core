"""Servicio de propuestas de cambio: lectura, decision (aprobar/rechazar) y reanudacion del grafo. Dueno: KAN-107.

Reglas (plan Confluence 2555905 D8):
- Solo el tenant dueño de la propuesta decide (tenant del JWT; otro tenant = 404). Solo owner/admin/approver deciden
  (rol consultado a la App API; proposer/viewer = 403); `decided_by` registra quien.
- La decision se escribe primero y de forma atomica (`pending` -> `approved|rejected`, una sola vez). Despues se reanuda
  el grafo con `Command(resume=...)`: el resume solo lleva `{proposal_id, decision}` y la tool relee el estado de la
  BD, asi que lo aprobado es siempre el `after` guardado, nunca texto del modelo.
- Aprobada = `approved`; precio/pausa y horarios/cierres se aplican en la plataforma tras aprobarse (`applied` solo si la
  App API lo confirma releyendo; `error` si no; horarios sin conexion quedan `approved` con `publish_status=unsupported`).
"""

import uuid
from dataclasses import dataclass
from typing import Any

import structlog
from langchain_core.messages import AIMessage
from langgraph.types import Command
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.agents.nodes.guard import turn_run_config
from agent_core.core.config import get_settings
from agent_core.core.security import Principal
from agent_core.db.models_proposals import ChangeProposal
from agent_core.repositories.conversations import ConversationRepository
from agent_core.repositories.proposals import ProposalRepository
from agent_core.schemas.parts import TextPart, dump_parts
from agent_core.services.business_client import BusinessClient, BusinessClientError
from agent_core.services.errors import DomainError, ForbiddenError, ServiceUnavailableError
from agent_core.services.graph_compat import is_compatible
from agent_core.services.locks import ConversationBusyError, acquire_conversation_lock, release_conversation_lock

log = structlog.get_logger()


@dataclass(frozen=True)
class PendingInterrupt:
    interrupt_id: str | None
    proposal_id: uuid.UUID
    kind: str | None


# Roles que pueden decidir (aprobar o rechazar) una propuesta: los mismos que publican cambios (web y Telegram).
APPROVER_ROLES: frozenset[str] = frozenset({"owner", "admin", "approver"})


def _text_of(msg: Any) -> str:
    content = getattr(msg, "content", "")
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")


async def pending_proposal_interrupts(graph: Any, config: dict[str, Any]) -> list[PendingInterrupt]:
    """Interrupts de propuesta que el hilo tiene pendientes (los del subgrafo salen en las tasks del padre)."""
    state = await graph.aget_state(config)
    found: list[PendingInterrupt] = []
    for task in getattr(state, "tasks", None) or ():
        for intr in getattr(task, "interrupts", None) or ():
            value = getattr(intr, "value", None)
            if not isinstance(value, dict):
                continue
            try:
                pid = uuid.UUID(str(value.get("proposal_id")))
            except ValueError:
                continue
            kind = value.get("kind")
            found.append(PendingInterrupt(getattr(intr, "id", None), pid, kind if isinstance(kind, str) else None))
    return found


def thread_config(proposal: ChangeProposal) -> dict[str, Any]:
    """Config con la que se reanuda: el contexto sale de la propuesta guardada (tenant verificado), no del cliente."""
    return {
        **turn_run_config(),
        "configurable": {
            "thread_id": str(proposal.conversation_id),
            "tenant_id": str(proposal.tenant_id),
            "user_id": str(proposal.created_by),
            "restaurant_id": str(proposal.restaurant_id),
        },
    }


MENU_KINDS = ("price_change", "pause")
HOURS_KINDS = ("holiday_hours", "closure")
META_KINDS = ("meta_post", "meta_comment_reply")
APPLY_KINDS = MENU_KINDS + HOURS_KINDS + META_KINDS


def menu_changes_from_proposal(row: ChangeProposal) -> list[dict[str, Any]]:
    """Cambios a enviar a la App API, derivados SOLO del `after` guardado (lo aprobado), nunca de texto del modelo."""
    after = row.after or {}
    out: list[dict[str, Any]] = []
    for c in after.get("changes") or []:
        base = {"branch_id": c["branch_id"], "external_id": c["external_id"]}
        if row.kind == "price_change":
            out.append({**base, "field": "price", "price": c["after"], "expected_price": c["before"]})
        else:
            change = {**base, "field": "availability", "available": bool(c["after"])}
            if not c["after"] and after.get("suspend_hours"):
                change["suspend_hours"] = after["suspend_hours"]
            out.append(change)
    return out


def hours_changes_from_proposal(row: ChangeProposal) -> list[dict[str, Any]]:
    """Horarios/cierres a publicar, derivados SOLO del `after` guardado (lo aprobado). Una entrada por sucursal afectada:
    `before.branches` ya trae solo la sucursal elegida o todas las del restaurante."""
    after = row.after or {}
    out: list[dict[str, Any]] = []
    for b in (row.before or {}).get("branches") or []:
        base: dict[str, Any] = {"branch_id": b["id"], "kind": row.kind}
        if row.kind == "holiday_hours":
            change = {**base, "date": after["date"], "closed": bool(after.get("closed"))}
            if not change["closed"]:
                change.update(opens=after["opens"], closes=after["closes"])
            out.append(change)
        else:
            out.append({**base, "start_date": after["start_date"], "end_date": after["end_date"]})
    return out


class ProposalService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        graph: Any,
        business_client: BusinessClient | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.graph = graph
        self.business_client = business_client

    async def _expire(self, principal: Principal) -> None:
        async with self.session_factory() as session, session.begin():
            await ProposalRepository(session, principal.tenant_id).expire_due()

    async def list_proposals(
        self,
        principal: Principal,
        *,
        status: str | None,
        restaurant_id: uuid.UUID | None,
        conversation_id: uuid.UUID | None,
        limit: int,
        cursor: tuple[Any, uuid.UUID] | None,
    ) -> list[ChangeProposal]:
        await self._expire(principal)
        async with self.session_factory() as session, session.begin():
            rows = await ProposalRepository(session, principal.tenant_id).list_proposals(
                status=status,
                restaurant_id=restaurant_id,
                conversation_id=conversation_id,
                limit=limit,
                cursor=cursor,
            )
            session.expunge_all()
            return rows

    async def get(self, principal: Principal, proposal_id: uuid.UUID) -> ChangeProposal:
        await self._expire(principal)
        async with self.session_factory() as session, session.begin():
            row = await ProposalRepository(session, principal.tenant_id).get(proposal_id)
            session.expunge(row)
            return row

    async def _require_approver(self, principal: Principal) -> None:
        """Solo owner/admin/approver deciden. El JWT no lleva rol: se consulta a la App API en cada decision (un rol
        revocado deja de valer al instante). Falla cerrado: si no se puede verificar, no se decide. Sin cliente de
        negocio (sin AGENT_CORE_SERVICE_TOKEN) no hay App API contra la que aplicar nada, asi que no se puede verificar."""
        if self.business_client is None:
            log.warning("proposal_role_check_skipped_no_client", tenant_id=str(principal.tenant_id))
            return
        try:
            role = await self.business_client.get_member_role(principal.tenant_id, principal.user_id)
        except BusinessClientError as exc:
            log.warning("proposal_role_check_failed", tenant_id=str(principal.tenant_id), error=str(exc))
            raise ServiceUnavailableError("No se pudo verificar tu rol; intenta de nuevo") from exc
        if role not in APPROVER_ROLES:
            log.info("proposal_decision_forbidden", tenant_id=str(principal.tenant_id), role=role)
            raise ForbiddenError("Tu rol no permite aprobar ni rechazar cambios (se requiere owner, admin o approver)")

    async def decide(
        self, principal: Principal, proposal_id: uuid.UUID, decision: str, note: str | None
    ) -> tuple[ChangeProposal, bool]:
        """Aprueba/rechaza y reanuda el hilo. Devuelve (propuesta, hilo_reanudado)."""
        await self._require_approver(principal)
        await self._expire(principal)  # una vencida pasa a `expired` y la decision responde 409
        async with self.session_factory() as session, session.begin():
            repo = ProposalRepository(session, principal.tenant_id)
            current = await repo.get(proposal_id)  # 404 si no es del tenant
            if decision == "approved" and current.kind in APPLY_KINDS and current.status in ("approved", "error"):
                # Reintento: ya estaba aprobada pero la aplicacion fallo o quedo a medias. No se vuelve a decidir; se
                # reaplica (idempotente en la App API) y se reanuda el hilo SI sigue esperando esta propuesta (la primera
                # reanudacion pudo fallar; `_resume` no hace nada si el hilo ya avanzo).
                session.expunge(current)
                log.info("proposal_apply_retry", proposal_id=str(current.id), tenant_id=str(principal.tenant_id))
                reapplied = await self._apply(current)
                return reapplied, await self._resume(reapplied, "approved")
            row = await repo.decide(proposal_id, decision, principal.user_id, note)
            session.expunge(row)
        log.info(
            "proposal_decided", proposal_id=str(row.id), decision=decision, tenant_id=str(principal.tenant_id)
        )
        if decision == "approved" and row.kind in APPLY_KINDS:
            row = await self._apply(row)
        return row, await self._resume(row, decision)

    async def _apply(self, row: ChangeProposal) -> ChangeProposal:
        """Aplica una propuesta de menu YA aprobada por una persona (KAN-144). `applied` solo si la App API confirma cada
        cambio releyendo la plataforma; si no, `error` con el detalle por producto (nada se marca aplicado a ciegas).
        Sin cliente de negocio queda `approved` (no hay forma de aplicar)."""
        if self.business_client is None:
            log.warning("proposal_apply_skipped_no_client", proposal_id=str(row.id))
            return row
        unsupported = False
        try:
            if row.kind == "meta_comment_reply":
                after = row.after or {}
                reply = await self.business_client.apply_meta_comment_reply(
                    row.tenant_id,
                    row.restaurant_id,
                    row.id,
                    str(after.get("comment_id") or ""),
                    str(after.get("message") or ""),
                )
                detail = [
                    {"status": reply.status, "detail": reply.detail, "external_comment_id": reply.external_comment_id}
                ]
                applied = reply.status == "applied"
                unsupported = reply.status == "unsupported"
            elif row.kind in META_KINDS:
                after = row.after or {}
                media_id = after.get("media_asset_id")
                post = await self.business_client.apply_meta_post(
                    row.tenant_id,
                    row.restaurant_id,
                    row.id,
                    str(after.get("message") or ""),
                    uuid.UUID(media_id) if media_id else None,
                )
                detail = [
                    {
                        "status": post.status,
                        "detail": post.detail,
                        "external_post_id": post.external_post_id,
                        "permalink_url": post.permalink_url,
                    }
                ]
                applied = post.status == "applied"
                unsupported = post.status == "unsupported"
            elif row.kind in HOURS_KINDS:
                hours = await self.business_client.apply_hours_changes(
                    row.tenant_id, row.restaurant_id, hours_changes_from_proposal(row)
                )
                detail = [{"branch_id": r.branch_id, "kind": r.kind, "status": r.status, "detail": r.detail} for r in hours]
                applied = bool(hours) and all(r.status == "applied" for r in hours)
                unsupported = bool(hours) and all(r.status == "unsupported" for r in hours)
            else:
                results = await self.business_client.apply_menu_changes(
                    row.tenant_id, row.restaurant_id, menu_changes_from_proposal(row)
                )
                detail = [
                    {"branch_id": r.branch_id, "external_id": r.external_id, "field": r.field, "status": r.status, "detail": r.detail}
                    for r in results
                ]
                applied = bool(results) and all(r.status == "applied" for r in results)
            result: dict[str, Any] = {"results": detail}
            if unsupported:
                result["publish_status"] = "unsupported"
        except BusinessClientError as exc:
            applied, unsupported, result = False, False, {"results": [], "error": str(exc)}
        except Exception:  # un fallo inesperado nunca debe romper la decision ya registrada
            log.exception("proposal_apply_failed", proposal_id=str(row.id))
            applied, unsupported, result = False, False, {"results": [], "error": "No se pudo aplicar el cambio en la plataforma."}
        try:
            async with self.session_factory() as session, session.begin():
                repo = ProposalRepository(session, row.tenant_id)
                if unsupported:
                    await repo.mark_unsupported(row.id, result=result)
                else:
                    await repo.mark_apply_result(row.id, applied=applied, result=result)
                fresh = await repo.get(row.id)
                session.expunge(fresh)
        except Exception:
            # La plataforma ya pudo cambiar; si no se guarda el resultado la propuesta queda `approved` y se puede
            # reintentar (idempotente). Nunca se rompe la decision ya registrada.
            log.exception("proposal_apply_result_not_saved", proposal_id=str(row.id), applied=applied)
            return row
        log.info("proposal_applied", proposal_id=str(row.id), applied=applied, tenant_id=str(row.tenant_id))
        return fresh

    async def _resume(self, row: ChangeProposal, decision: str) -> bool:
        """Reanuda el grafo con `Command(resume=...)` si el hilo sigue esperando esta propuesta. La decision ya esta
        registrada: si la reanudacion falla no se revierte (se registra el error y el cliente lo ve en la respuesta)."""
        if row.conversation_id is None:
            return False
        # Un solo escritor por hilo: si hay un turno en curso (o otra reanudacion) la decision queda registrada y el
        # hilo no se reanuda (no 409: la decision ya es valida). El lock se libera siempre, por owner.
        try:
            async with self.session_factory() as session, session.begin():
                owner = await acquire_conversation_lock(
                    session, row.conversation_id, row.tenant_id, get_settings().conversation_lock_ttl_seconds
                )
        except ConversationBusyError:
            log.warning("proposal_resume_skipped_busy", proposal_id=str(row.id))
            return False
        try:
            return await self._resume_locked(row, decision)
        finally:
            try:
                async with self.session_factory() as session, session.begin():
                    await release_conversation_lock(session, row.conversation_id, owner)
            except Exception:  # el TTL lo recupera; nunca debe romper la respuesta de la decision
                log.exception("proposal_resume_lock_release_failed", proposal_id=str(row.id))

    async def _resume_locked(self, row: ChangeProposal, decision: str) -> bool:
        config = thread_config(row)
        try:
            state = await self.graph.aget_state(config)
            if not is_compatible((getattr(state, "values", None) or {}).get("graph_version")):
                # Checkpoint de otra version del grafo (KAN-110): no se reanuda; la decision queda registrada.
                log.warning("proposal_resume_skipped_graph_version", proposal_id=str(row.id))
                return False
            pending = [p for p in await pending_proposal_interrupts(self.graph, config) if p.proposal_id == row.id]
            if not pending:  # el usuario siguio la conversacion o el checkpoint se limpio: nada que reanudar
                return False
            intr = pending[0]
            payload = {"proposal_id": str(row.id), "decision": decision}
            # Con id de interrupt se reanuda solo ese (si hubiera varias propuestas pendientes en el hilo).
            resume: Any = {intr.interrupt_id: payload} if intr.interrupt_id else payload
            result = await self.graph.ainvoke(Command(resume=resume), config)
            await self._save_followup(row, result)
        except Exception:
            log.exception("proposal_resume_failed", proposal_id=str(row.id))
            return False
        return True

    async def _save_followup(self, row: ChangeProposal, result: Any) -> None:
        """Guarda la respuesta del asistente tras la decision como mensaje de la conversacion (del usuario dueno)."""
        messages = (result or {}).get("messages") or []
        last = messages[-1] if messages else None
        text = _text_of(last).strip() if isinstance(last, AIMessage) else ""
        if not text or row.conversation_id is None:
            return
        owner = Principal(user_id=row.created_by, tenant_id=row.tenant_id)
        try:
            async with self.session_factory() as session, session.begin():
                await ConversationRepository(session, owner).add_message(
                    row.conversation_id, "assistant", dump_parts([TextPart(text=text)])
                )
        except DomainError:  # conversacion borrada entretanto
            log.warning("proposal_followup_not_saved", proposal_id=str(row.id))
