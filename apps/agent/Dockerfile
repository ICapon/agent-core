# Agente FastAPI (apps/agent). Context = raíz del repo.
#   target dev  -> Nx + uvicorn --reload (usado por docker-compose)
#   target prod -> solo Python + venv, sin Node/Nx, usuario no root, healthcheck propio
# Las migraciones NO corren aquí: las ejecuta el servicio one-shot `agent-migrate` (mismo image).
FROM node:22-slim AS dev
# CAs del sistema: el Python de uv (standalone) las usa para HTTPS (OpenAI, etc.); sin ellas -> CERTIFICATE_VERIFY_FAILED.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/
WORKDIR /workspace
ENV NX_DAEMON=false NX_NO_CLOUD=true CI=true \
    UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_INSTALL_DIR=/opt/python UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1

# Nx (solo devDependencies del root)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml nx.json tsconfig.base.json tsconfig.json ./
COPY apps/web/package.json apps/web/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter agent-core

# Deps de Python (capa cacheada)
COPY packages/app-api-client-py packages/app-api-client-py
COPY apps/agent/pyproject.toml apps/agent/uv.lock apps/agent/.python-version apps/agent/
RUN --mount=type=cache,target=/root/.cache/uv \
    cd apps/agent && uv sync --frozen --no-install-project

COPY apps/agent apps/agent
EXPOSE 8200
CMD ["pnpm", "nx", "dev", "agent", "--configuration=docker"]

# --- prod: imagen mínima, sin Node ni Nx, usuario no root ---
FROM python:3.13-slim AS prod
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/
ENV UV_PROJECT_ENVIRONMENT=/opt/venv UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 PATH="/opt/venv/bin:$PATH"
WORKDIR /app/apps/agent
COPY apps/agent/pyproject.toml apps/agent/uv.lock apps/agent/.python-version ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project
COPY apps/agent/src src
COPY apps/agent/migrations migrations
COPY apps/agent/alembic.ini ./
RUN useradd --system --uid 10001 app && chown -R app /app
USER app
EXPOSE 8200
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8200/api/agent/v1/health').status<500 else 1)"
# AGENT_CORE_JWT_SECRET, AGENT_CORE_SERVICE_TOKEN y las URLs de BD llegan por entorno/secretos.
CMD ["uvicorn", "agent_core.main:app", "--host", "0.0.0.0", "--port", "8200", "--app-dir", "src"]
