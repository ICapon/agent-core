## Summary

<!-- What does this PR change and why? Reference the Jira key (KAN-N). -->

## Checklist

- [ ] Contracts up to date: `pnpm nx run-many -t generate-check typecheck lint`
- [ ] Tests pass via Nx (`pnpm nx affected -t test build`)

### API Definition of Done (only if endpoints were added or modified)

- [ ] Each endpoint documents `summary`, `description`, `responses` (including errors) and request/response examples
- [ ] OpenAPI spec regenerated (`packages/app-api-client/openapi/app.json` or `packages/agent-api-client/openapi/agent.json`)
- [ ] TypeScript client regenerated (`pnpm nx run <app-api-client|agent-api-client>:generate`) and committed
- [ ] Tests added/updated covering the endpoint(s)
