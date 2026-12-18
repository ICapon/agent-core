# syntax=docker/dockerfile:1
# API NestJS (apps/api). Context = raíz del repo.
#   target dev     -> nx dev api (watcher; usado por docker-compose)
#   target runtime -> imagen mínima con el build de producción
FROM node:22-slim AS base
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
WORKDIR /workspace
ENV NX_DAEMON=false NX_NO_CLOUD=true CI=true

# --- deps: manifests primero -> capa cacheada mientras no cambie el lockfile ---
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml nx.json tsconfig.base.json tsconfig.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages packages
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# --- dev (watcher, usado por docker-compose) ---
FROM deps AS dev
COPY apps/api apps/api
EXPOSE 8100
CMD ["pnpm", "nx", "dev", "api"]

# --- build ---
FROM dev AS build
RUN pnpm nx build api

# --- runtime: solo deps de producción + dist ---
FROM base AS runtime
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages packages
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "api..."
COPY --from=build /workspace/apps/api/dist apps/api/dist
USER node
EXPOSE 8100
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://localhost:8100/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# DATABASE_URL, AGENT_CORE_JWT_SECRET y AGENT_CORE_SERVICE_TOKEN llegan por entorno/secretos (nunca en la imagen).
CMD ["node", "apps/api/dist/main.js"]
