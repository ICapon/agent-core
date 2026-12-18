import os

# Debe fijarse antes de importar agent_core (get_settings se cachea).
ADMIN_BASE = os.environ.get("AGENT_CORE_TEST_ADMIN_BASE", "postgresql://agent_core:agent_core@localhost:5442")
# BD de test por worktree (se recrea con DROP DATABASE ... FORCE): define AGENT_CORE_TEST_DB para no pisar la de
# otra sesion que corra `agent:test` a la vez (p. ej. agent_core_agent_test_kan96). MIGR_DB deriva de ella.
TEST_DB = os.environ.get("AGENT_CORE_TEST_DB") or "agent_core_agent_test"
MIGR_DB = f"{TEST_DB}_migr"
os.environ["AGENT_CORE_ENV"] = "local"
os.environ["AGENT_CORE_JWT_SECRET"] = "test-secret-test-secret-test-secret-0123456789"
os.environ["AGENT_CORE_DATABASE_URL"] = f"postgresql+asyncpg://agent_rw:agent_rw@localhost:5442/{TEST_DB}"
os.environ["AGENT_CORE_CHECKPOINT_DATABASE_URL"] = f"postgresql://agent_rw:agent_rw@localhost:5442/{TEST_DB}"
os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"] = ADMIN_BASE.replace("postgresql://", "postgresql+asyncpg://") + f"/{TEST_DB}"
os.environ["AGENT_CORE_AGENT_RW_PASSWORD"] = "agent_rw"
os.environ["AGENT_CORE_SERVICE_TOKEN"] = "test-service-token-0123456789"
os.environ["AGENT_CORE_CHECKPOINT_CLEANUP_INTERVAL_SECONDS"] = "0"  # los tests invocan la limpieza a mano
os.environ["AGENT_CORE_DOCUMENTS_WORKER_INTERVAL_SECONDS"] = "0"  # KAN-320: los tests invocan el worker a mano
os.environ["AGENT_CORE_EMBEDDING_PROVIDER"] = "fake"  # KAN-105: embeddings deterministas, sin red

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import asyncpg
import httpx
import jwt
import pytest
import pytest_asyncio
from alembic import command
from alembic.config import Config
from fakes import FakeChatModel

from agent_core.core.config import get_settings
from agent_core.main import create_app

AGENT_DIR = Path(__file__).resolve().parents[1]


def alembic_config(url: str) -> Config:
    cfg = Config(str(AGENT_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(AGENT_DIR / "migrations"))
    cfg.attributes["sqlalchemy_url"] = url
    return cfg


async def recreate_database(name: str) -> None:
    conn = await asyncpg.connect(f"{ADMIN_BASE}/postgres")
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{name}"')
    finally:
        await conn.close()


@pytest_asyncio.fixture(scope="session", autouse=True)
async def _database():
    """DB limpia + migraciones Alembic (como owner); la app corre despues como agent_rw."""
    await recreate_database(TEST_DB)
    url = os.environ["AGENT_CORE_MIGRATION_DATABASE_URL"]
    await asyncio.to_thread(command.upgrade, alembic_config(url), "head")
    yield


@pytest_asyncio.fixture(scope="session")
async def admin():
    conn = await asyncpg.connect(f"{ADMIN_BASE}/{TEST_DB}")
    yield conn
    await conn.close()


@pytest_asyncio.fixture(autouse=True)
async def _clean(_database, admin):
    await admin.execute("TRUNCATE agent.conversations CASCADE")
    if await admin.fetchval("SELECT to_regclass('agent.memories')"):  # KAN-105
        await admin.execute("TRUNCATE agent.memories")
    if await admin.fetchval("SELECT to_regclass('agent.change_proposals')"):  # KAN-107
        await admin.execute("TRUNCATE agent.change_proposals")
    for t in ("checkpoint_writes", "checkpoint_blobs", "checkpoints"):
        if await admin.fetchval("SELECT to_regclass($1)", f"agent.{t}"):
            await admin.execute(f"TRUNCATE agent.{t}")
    yield


@pytest.fixture(scope="session")
def fake_llm():
    return FakeChatModel()


@pytest.fixture(autouse=True)
def _reset_fake_llm(fake_llm):
    fake_llm.reset()


@pytest_asyncio.fixture(scope="session")
async def app(_database, fake_llm):
    """App real (Postgres como agent_rw + checkpointer) con LLM falso; corre el lifespan."""
    application = create_app(llm=fake_llm)
    async with application.router.lifespan_context(application):
        yield application


@pytest_asyncio.fixture
async def client(app):
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture
def settings():
    return get_settings()


def make_token(
    user_id: uuid.UUID | None = None,
    tenant_id: uuid.UUID | None = None,
    *,
    secret: str | None = None,
    ttl: timedelta = timedelta(minutes=15),
    extra: dict | None = None,
    drop: tuple[str, ...] = (),
) -> str:
    s = get_settings()
    claims = {
        "sub": str(user_id or uuid.uuid4()),
        "tenant_id": str(tenant_id or uuid.uuid4()),
        "exp": datetime.now(UTC) + ttl,
        **(extra or {}),
    }
    for k in drop:
        claims.pop(k, None)
    return jwt.encode(claims, secret or s.jwt_secret, algorithm=s.jwt_algorithm)


@pytest.fixture
def token_factory():
    return make_token
