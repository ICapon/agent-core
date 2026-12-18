# agent-core

Base general para un agente de IA conversacional multi-canal (web y Telegram) con memoria, documentos y propuestas con aprobación humana. Sin dominio de negocio: se extiende registrando grupos de tools y handlers de propuestas.

## Estructura

| Ruta | Qué es |
|---|---|
| `apps/api` | App API (NestJS, `/api/v1` e `/internal`): auth, organizaciones/equipo, invitaciones, media (S3), documentos, jobs, Telegram y Meta. Dueña de las tablas de negocio (TypeORM). |
| `apps/agent` | Agente (FastAPI + LangGraph, `/api/agent/v1`): chat con streaming, memoria larga, búsqueda en documentos, propuestas. Solo esquema `agent` (Alembic). |
| `apps/web` | Web (Next.js): login, chat, memoria, media, documentos, equipo, integraciones. |
| `apps/e2e-system` | E2E del sistema (Playwright). |
| `packages/*` | Specs OpenAPI y clients generados (`app-api-client`, `app-api-client-py`, `agent-api-client`). |
| `infra/` | Docker Compose (Postgres, Redis, S3 local, nginx). |

## Arranque

```bash
pnpm install
pnpm start          # levanta todo con Docker (nginx en :8080)
pnpm db:migrate     # migraciones api + agent
pnpm test           # nx run-many -t test
```

Convenciones y política de API (OpenAPI, clients, Definition of Done): ver [`CLAUDE.md`](./CLAUDE.md). Planificación: Confluence espacio AC y Jira proyecto AC.
