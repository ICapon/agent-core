#!/usr/bin/env bash
# pnpm stop [--volumes]  -> baja infra y containers de la app
set -euo pipefail
cd "$(dirname "$0")/.."
args=(down)
[[ "${1:-}" == "--volumes" ]] && args+=(-v)
docker compose -f infra/docker-compose.yml --profile app "${args[@]}"
