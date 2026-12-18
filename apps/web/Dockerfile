# Dev image: se corre con Nx (pnpm nx dev web). Context = raíz del repo.
FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
WORKDIR /workspace
ENV NX_DAEMON=false NX_NO_CLOUD=true NEXT_TELEMETRY_DISABLED=1 CI=true

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml nx.json tsconfig.base.json tsconfig.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
COPY packages packages
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Los clientes de packages/* apuntan a ./dist (gitignored): compilarlos para que la web los resuelva.
RUN for p in packages/*/tsconfig.lib.json; do pnpm exec tsc -p "$p" || exit 1; done

COPY apps/web apps/web
EXPOSE 3100
CMD ["pnpm", "nx", "dev", "web"]
