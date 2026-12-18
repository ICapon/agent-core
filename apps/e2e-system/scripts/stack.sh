#!/usr/bin/env bash
# Stack aislado para el e2e de sistema. Proyecto compose propio: `agent-core-e2e`.
#   stack.sh up    -> build + up --wait (perfil app) con LLM falso
#   stack.sh down  -> down -v SOLO de `agent-core-e2e`
#   stack.sh run   -> up, playwright, down (siempre baja al terminar)
# NUNCA toca el proyecto `agent-core` ni sus volumenes.
set -euo pipefail
cd "$(dirname "$0")/../../.."

PROJECT="${E2E_COMPOSE_PROJECT:-agent-core-e2e}"
if [[ "$PROJECT" == "agent-core" ]]; then
  echo "x E2E_COMPOSE_PROJECT no puede ser agent-core (borraria tus datos de desarrollo)." >&2
  exit 1
fi
COMPOSE=(docker compose -p "$PROJECT" -f infra/docker-compose.yml -f infra/docker-compose.e2e.yml --profile app)

up() {
  for port in 5442 6389 8080 3100 8100 8200 8333; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 && [[ -z "$("${COMPOSE[@]}" ps -q 2>/dev/null)" ]]; then
      echo "x Puerto $port ocupado por otro proceso/stack; libéralo (no lo mato yo)." >&2
      exit 1
    fi
  done
  "${COMPOSE[@]}" up --build -d --wait --wait-timeout 600
}
down() { "${COMPOSE[@]}" down -v --remove-orphans; }

case "${1:-}" in
  up) up ;;
  down) down ;;
  run)
    trap 'status=$?; "${COMPOSE[@]}" logs --tail=80 >&2 || true; down; exit $status' ERR
    up
    pnpm exec playwright test -c apps/e2e-system/playwright.config.ts
    trap - ERR
    down
    ;;
  *) echo "uso: $0 up|down|run" >&2; exit 2 ;;
esac
