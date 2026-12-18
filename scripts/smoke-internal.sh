#!/usr/bin/env bash
# Humo: /internal/* NO debe ser alcanzable desde fuera (via nginx). Espera 404 o 403.
# Uso: bash scripts/smoke-internal.sh [BASE_URL]   (default http://localhost:8080)
set -uo pipefail
BASE="${1:-${BASE_URL:-http://localhost:8080}}"
fail=0
for p in /internal /internal/ /internal/health /internal/users/1 /internal//x /INTERNAL/ok; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "$BASE$p" || echo 000)
  case "$code" in
    404|403) echo "ok   $code $p" ;;
    *)
      # /INTERNAL no es el prefijo exacto (nginx es case-sensitive): solo informativo.
      if [[ "$p" == /INTERNAL/* ]]; then echo "info $code $p (case distinto, lo resuelve web/api)"; else echo "FAIL $code $p"; fail=1; fi ;;
  esac
done
# Tambien con metodos que mutan
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/internal/anything" || echo 000)
[[ "$code" == 404 || "$code" == 403 ]] && echo "ok   $code POST /internal/anything" || { echo "FAIL $code POST /internal/anything"; fail=1; }
exit $fail
