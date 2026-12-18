import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from langchain_core.language_models import BaseChatModel

from agent_core.agents.graph import build_graph
from agent_core.api import internal
from agent_core.api.v1 import chat, conversations, health, memories, messages, proposals
from agent_core.core.config import get_settings
from agent_core.core.observability import configure_logging, flush_langfuse
from agent_core.db.checkpointer import open_checkpointer
from agent_core.db.maintenance import cleanup_old_checkpoints, expire_proposals
from agent_core.db.session import create_engine, create_session_factory
from agent_core.documents.worker import start_documents_worker
from agent_core.schemas.chat import SSE_EVENT_MODELS
from agent_core.services.business_client import BusinessClient, build_business_client
from agent_core.services.errors import DomainError

API_PREFIX = "/api/agent/v1"


async def _cleanup_loop(app: FastAPI, days: int, interval: int) -> None:
    while True:
        await asyncio.sleep(interval)
        try:
            async with app.state.session_factory() as session, session.begin():
                await cleanup_old_checkpoints(session, days)
        except Exception:  # noqa: BLE001 - la limpieza nunca debe tumbar el servicio
            structlog.get_logger().exception("checkpoint_cleanup_failed")


async def _proposal_expiry_loop(app: FastAPI, interval: int) -> None:
    while True:
        await asyncio.sleep(interval)
        try:
            async with app.state.session_factory() as session, session.begin():
                await expire_proposals(session)
        except Exception:  # noqa: BLE001 - la expiracion nunca debe tumbar el servicio
            structlog.get_logger().exception("proposal_expiry_failed")


def make_lifespan(llm: BaseChatModel | None, business_client: BusinessClient | None = None):
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        s = get_settings()
        engine = create_engine(s.database_url)
        client = business_client or build_business_client(s)
        app.state.business_client = client
        app.state.session_factory = create_session_factory(engine)
        try:
            async with open_checkpointer(s.checkpoint_database_url) as saver:
                app.state.checkpointer = saver
                app.state.graph = build_graph(
                    saver, llm, business_client=client, session_factory=app.state.session_factory
                )
                task = None
                if s.checkpoint_cleanup_interval_seconds > 0:
                    task = asyncio.create_task(
                        _cleanup_loop(app, s.checkpoint_retention_days, s.checkpoint_cleanup_interval_seconds)
                    )
                expiry_task = None
                if s.proposal_expiry_interval_seconds > 0:
                    expiry_task = asyncio.create_task(_proposal_expiry_loop(app, s.proposal_expiry_interval_seconds))
                documents_task = start_documents_worker(app, s, llm)  # KAN-320: None si esta desactivado
                try:
                    yield
                finally:
                    for t in (task, expiry_task, documents_task):
                        if t:
                            t.cancel()
                            with contextlib.suppress(asyncio.CancelledError):
                                await t
        finally:
            flush_langfuse()  # envia las trazas pendientes (no-op si Langfuse no se uso)
            if client is not None and business_client is None:
                await client.aclose()
            await engine.dispose()

    return lifespan


def create_app(llm: BaseChatModel | None = None, business_client: BusinessClient | None = None) -> FastAPI:
    configure_logging()  # JSON con contexto del turno y sin PII (KAN-101)
    """`llm` y `business_client` permiten inyectar fakes (tests); en produccion se usan los configurados."""
    s = get_settings()
    app = FastAPI(
        title="Agent Agent Core Agent API",
        version="0.1.0",
        description=(
            "API del agente (LangGraph): chat con streaming SSE y conversaciones. "
            "Autenticacion: JWT de la App API (Bearer o cookie HttpOnly). "
            "Spec versionado en packages/agent-api-client/openapi/agent.json "
            "(se regenera con `pnpm nx run agent:generate-clients`)."
        ),
        servers=[
            {"url": "/", "description": "Mismo origen (gateway nginx)"},
            {"url": "http://localhost:8200", "description": "Agent API local directa"},
        ],
        openapi_tags=[
            {"name": "chat", "description": "Chat con el agente (streaming SSE)"},
            {"name": "conversations", "description": "Conversaciones e historial de mensajes del usuario"},
            {
                "name": "messages",
                "description": "Mensajes de una conversacion: historial paginado, edicion y regeneracion",
            },
            {
                "name": "memories",
                "description": "Memoria larga del negocio (reglas, preferencias y hechos) por tenant y restaurante",
            },
            {
                "name": "proposals",
                "description": "Propuestas de cambio con aprobacion humana: nada se publica sin aprobar",
            },
            {"name": "health", "description": "Estado del servicio"},
            {
                "name": "internal",
                "description": "Servicio a servicio (App API -> agente) con X-Service-Token. No expuesto por el gateway.",
            },
        ],
        docs_url="/api/agent/docs",
        redoc_url="/api/agent/redoc",
        openapi_url="/api/agent/openapi.json",
        lifespan=make_lifespan(llm, business_client),
    )
    app.add_middleware(
        CORSMiddleware, allow_origins=s.cors_origins, allow_methods=["*"], allow_headers=["*"], allow_credentials=True
    )

    @app.exception_handler(DomainError)
    async def _domain_error(_: Request, exc: DomainError) -> JSONResponse:
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)

    app.include_router(health.router, prefix=API_PREFIX, tags=["health"])
    app.include_router(chat.router, prefix=API_PREFIX)
    app.include_router(conversations.router, prefix=API_PREFIX)
    # Routers de C0 (vacios hasta que su dueno los llene): main.py no se vuelve a tocar para registrarlos.
    app.include_router(messages.router, prefix=API_PREFIX)  # KAN-98
    app.include_router(memories.router, prefix=API_PREFIX)  # KAN-105
    app.include_router(proposals.router, prefix=API_PREFIX)  # KAN-107
    app.include_router(internal.router)  # /internal/*: fuera del prefijo publico del gateway
    _install_sse_schemas(app)
    return app


def _install_sse_schemas(app: FastAPI) -> None:
    """Publica en components.schemas los payloads de los eventos SSE del chat (FastAPI no los descubre solo)."""
    original = app.openapi

    def openapi() -> dict:
        if app.openapi_schema is None:
            schema = original()
            schemas = schema.setdefault("components", {}).setdefault("schemas", {})
            for model in SSE_EVENT_MODELS.values():
                js = model.model_json_schema(ref_template="#/components/schemas/{model}", mode="serialization")
                schemas[model.__name__] = {k: v for k, v in js.items() if k != "$defs"}
        return app.openapi_schema

    app.openapi = openapi  # type: ignore[method-assign]


app = create_app()
