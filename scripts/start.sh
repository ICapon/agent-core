#!/usr/bin/env bash
# pnpm start         -> todo en containers (db, redis, api Nest, agent, web, nginx)
#                       con watcher, salida resumida
# pnpm start --host  -> solo infra en Docker; web/agent/api corren en el host
#                       (nx dev), sin nginx: web :3100, agent :8200, api :8100 directos
# Logs de los servicios: pnpm logs  (el watcher escribe en .logs/watch.log)
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f infra/docker-compose.yml)
LOG_DIR=.logs
mkdir -p "$LOG_DIR"

docker info >/dev/null 2>&1 || { echo "✖ Docker no está corriendo. Ábrelo e intenta de nuevo."; exit 1; }

for app in agent api; do
  if [[ ! -f "apps/$app/.env" && -f "apps/$app/.env.example" ]]; then
    cp "apps/$app/.env.example" "apps/$app/.env"
    echo "→ creado apps/$app/.env desde .env.example (agrega tu API key del LLM en apps/agent/.env)"
  fi
done

PROFILES=(--profile app)

if [[ "${1:-}" == "--host" ]]; then
  echo "→ Levantando Postgres y Redis…"
  "${COMPOSE[@]}" up -d --wait
  echo "→ Migrando…"
  pnpm nx run api:migrate
  pnpm nx run agent:migrate
  echo "→ Iniciando web (:3100), agent (:8200) y api (:8100)…"
  trap 'echo; echo "Servicios Docker siguen arriba. Para apagarlos: pnpm stop"' EXIT
  # Sin nginx no hay mismo origen: la web apunta directo a cada API (override de baseUrl).
  export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-http://localhost:8100/api/v1}"
  pnpm nx run-many -t dev --parallel=3
  exit 0
fi

echo "→ Construyendo y levantando servicios (la primera vez tarda)…"
# Muestra progreso de build/arranque/healthchecks, pero no los logs de los servicios
"${COMPOSE[@]}" "${PROFILES[@]}" up --build -d --wait

cat <<MSG

✔ Servicios listos
  app    http://localhost:8080          (nginx: web + /api + /api/agent)
  agent  http://localhost:8080/api/agent/v1/health
  api    http://localhost:8080/api/v1/health · docs: http://localhost:8080/api/docs
  debug  web :3100 · agent :8200 · api :8100  (solo loopback, sin nginx)
  db     localhost:5442  (postgres)
  redis  localhost:6389

  Watcher activo: los cambios en src se sincronizan solos.
  Logs: pnpm logs   ·   Detener: Ctrl+C (o pnpm stop)
MSG

trap 'echo; echo "→ Deteniendo containers…"; "${COMPOSE[@]}" --profile app down >/dev/null 2>&1; echo "✔ Detenido"' EXIT
"${COMPOSE[@]}" "${PROFILES[@]}" watch --no-up >"$LOG_DIR/watch.log" 2>&1
