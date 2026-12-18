<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->

# API Definition of Done

Applies from the first endpoint. Every new or modified endpoint MUST:

1. Document `summary`, `description`, `responses` (including errors) and request/response examples.
2. Regenerate the OpenAPI spec: `packages/app-api-client/openapi/app.json` (NestJS, `/api/v1`), `packages/app-api-client-py/openapi/app-internal.json` (NestJS `/internal`) or `packages/agent-api-client/openapi/agent.json` (FastAPI agent, `/api/agent/v1`).
3. Regenerate the TypeScript client from that spec.
4. Include tests covering the endpoint.

APIs are always documented in `packages/app-api-client` / `packages/agent-api-client`; do not merge endpoint changes without the spec and client updated.

# Comandos y política de API

- Flujo de generación (specs + clients): `pnpm generate:clients` (= `pnpm nx run-many -t generate-clients`) o por app `pnpm nx run api:generate-clients` / `pnpm nx run agent:generate-clients`. Por defecto es **live**: descarga el spec del servicio levantado (`API_URL` por defecto `http://localhost:8100`, `AGENT_URL` por defecto `http://localhost:8200`; el spec interno de Nest usa `AGENT_CORE_SERVICE_TOKEN`), lo normaliza y regenera los clients. Requiere `nx dev api` / `nx dev agent` arriba (no se cachea). `--source=offline` (p. ej. `pnpm nx run api:generate-clients --source=offline`) exporta los specs desde el código sin servicios (es lo que usa CI).
- Specs offline: `pnpm nx run api:openapi` (público) y `api:openapi-internal` (`/internal`) para Nest; `agent:openapi` / `agent:openapi-check` para el agente. Clientes desde el spec versionado: `pnpm nx run-many -t generate` y `-t generate-check` (CI falla ante drift). Los clients TypeScript (`typescript-axios`, openapi-generator-cli 7.27.0, versión fijada en `openapitools.json`) **requieren Java 17** (Temurin); el cliente Python usa openapi-python-client vía `uv`. Nunca edites a mano `src/generated` ni `src/agent_core_app_api`.
- `GET /api/docs-internal-json` (spec de `/internal` en vivo, solo con `X-Service-Token`) se sirve solo si `AGENT_CORE_EXPOSE_INTERNAL_DOCS=true` (por defecto true únicamente con `AGENT_CORE_ENV=local`); en producción debe quedar desactivado y nginx responde 404 hacia fuera.
- Convención de `operationId`: verbo + recurso en camelCase (`listOrganizations`, `createRestaurant`, `getCurrentUser`); define el nombre del método generado en el client. En Nest es el nombre del método del controller (`operationIdFactory`), en FastAPI se fija con `operation_id=` en cada ruta. Renombrarlo es un cambio de contrato: regenera clients y adapta los hooks del web.
- Convención del web: los componentes y páginas solo usan los hooks de TanStack Query (`apps/web/src/lib/<feature>/queries.ts`). Las clases `*Api` generadas (`OrganizationsApi`, etc.) no se importan fuera de `apps/web/src/lib` (regla ESLint `no-restricted-imports`); la instancia vive en `apps/web/src/lib/http/client.ts`.
- Tests: `pnpm nx run api:e2e` (Postgres :5442), `pnpm nx run agent:contract` (contra la App API real), e2e del sistema en `apps/e2e-system`. BD: `pnpm db:migrate` / `pnpm db:reset`.
- `/internal/*` es solo servicio a servicio: header `X-Service-Token` = `AGENT_CORE_SERVICE_TOKEN` (vacío = cerrado), nginx responde 404 hacia fuera y su spec es `packages/app-api-client-py/openapi/app-internal.json`, no el público.
- Monorepo: `apps/api` = App API NestJS (dueña de las tablas de negocio, migraciones TypeORM); `apps/agent` = FastAPI + LangGraph (solo esquema `agent`, Alembic); `packages/app-api-client`, `app-api-client-py`, `agent-api-client` = specs + clientes generados.

# Local stack (Docker)

- `pnpm start` levanta todo con el perfil compose `app` (db, redis, api-migrate -> agent-migrate -> api, agent -> web -> nginx); `pnpm stop` lo baja; `pnpm db:reset` borra volúmenes y rearranca. No uses `down -v` sobre el proyecto `agent-core` salvo que el usuario lo pida; para pruebas usa `docker compose -p <otro>`.
- Puertos: nginx :8080 (entrada única), api Nest :8100, agent :8200, web :3100 (loopback), Postgres :5442, Redis :6389.
- nginx: `/api/agent/` -> agente (SSE sin buffering), `/api/` -> Nest (`/api/docs`), `/internal/` -> 404 externo, `/` -> web.
- `AGENT_CORE_JWT_SECRET` y `AGENT_CORE_SERVICE_TOKEN` se comparten entre api y agent; en prod vienen de secretos.
