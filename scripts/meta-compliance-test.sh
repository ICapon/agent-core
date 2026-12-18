#!/usr/bin/env bash
# Prueba los callbacks de cumplimiento de Meta (Deauthorize y Data Deletion) firmando un `signed_request` igual que Meta
# (HMAC-SHA256 del payload en base64url, con el app secret). Sirve para verificar el tunel y la configuracion sin tocar el App Dashboard.
# Uso:
#   AGENT_CORE_META_APP_SECRET=... bash scripts/meta-compliance-test.sh <modo> [BASE_URL]
# Modos: deauthorize | data-deletion | status | invalid-signature
#   status: pide data-deletion y consulta la URL de estado que devuelve.
# BASE_URL: http://localhost:8080 (nginx local, por defecto) o la URL HTTPS de tu tunel.
# META_USER_ID (opcional): id de usuario de Meta de prueba (por defecto uno de ejemplo).
# El secreto se lee del entorno (nunca se imprime). Esperado: 200 (deauthorize), 200 + JSON (data-deletion), 400 (invalid-signature).
set -euo pipefail

MODE="${1:-data-deletion}"
BASE="${2:-${BASE_URL:-http://localhost:8080}}"
API="$BASE/api/v1/integrations/meta"
SECRET="${AGENT_CORE_META_APP_SECRET:?Define AGENT_CORE_META_APP_SECRET en el entorno}"
USER_ID="${META_USER_ID:-1234567890}"

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
signed_request() { # signed_request <secret>
  local payload sig
  payload="$(printf '{"algorithm":"HMAC-SHA256","issued_at":%s,"user_id":"%s"}' "$(date +%s)" "$USER_ID" | b64url)"
  sig="$(printf '%s' "$payload" | openssl dgst -sha256 -hmac "$1" -binary | b64url)"
  printf '%s.%s' "$sig" "$payload"
}
post() { # post <ruta> <signed_request>
  curl -sS -w "\nHTTP %{http_code}\n" -X POST "$API/$1" --data-urlencode "signed_request=$2"
}

case "$MODE" in
  deauthorize)       post deauthorize "$(signed_request "$SECRET")" ;;
  data-deletion)     post data-deletion "$(signed_request "$SECRET")" ;;
  invalid-signature) post data-deletion "$(signed_request "not-the-secret")" ;;
  status)
    OUT="$(curl -sS -X POST "$API/data-deletion" --data-urlencode "signed_request=$(signed_request "$SECRET")")"
    echo "$OUT"
    URL="$(printf '%s' "$OUT" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p')"
    [ -n "$URL" ] && curl -sS -w "\nHTTP %{http_code}\n" "$URL"
    ;;
  *) echo "Modo desconocido: $MODE (deauthorize | data-deletion | status | invalid-signature)" >&2; exit 2 ;;
esac
