# Meta en desarrollo: túnel, URLs y pruebas

Épica KAN-244 · plan: Confluence AR 5079042. Código: `apps/api/src/integrations/meta`.

Meta solo llama a URLs **HTTPS públicas**, así que en local hace falta un túnel hacia nginx (`:8080`). nginx ya enruta todo `/api/` a la App API: **no hay que tocar `infra/nginx`** para los callbacks de Meta.

## 1. Túnel
Cualquier túnel HTTPS hacia `localhost:8080` sirve (ngrok, cloudflared). Con ngrok:

```bash
ngrok http 8080        # copia la URL https://<algo>.ngrok-free.dev
```

Si abres la web por ese host, súmalo a `NEXT_ALLOWED_DEV_ORIGINS` (ver `infra/docker-compose.yml`).

## 2. Variables (`apps/api/.env`)
| Variable | Valor |
| --- | --- |
| `AGENT_CORE_META_APP_ID` / `AGENT_CORE_META_APP_SECRET` | App Dashboard → Configuración de la app → Básica |
| `AGENT_CORE_META_CONFIG_ID` | Facebook Login for Business → Configurations (se usa desde F1) |
| `AGENT_CORE_META_REDIRECT_URI` | `https://<túnel>/api/v1/integrations/meta/callback` |
| `AGENT_CORE_META_VERIFY_TOKEN` | texto aleatorio tuyo; el mismo en la config del webhook (F3) |
| `AGENT_CORE_META_PUBLIC_BASE_URL` | `https://<túnel>` (sin barra final) |
| `AGENT_CORE_META_GRAPH_VERSION` | `v27.0` |

Sin `AGENT_CORE_META_APP_SECRET` los callbacks responden **503**. Si cambia el dominio del túnel, actualiza `REDIRECT_URI`, `PUBLIC_BASE_URL` y las URLs del dashboard (la URL de ngrok gratuito cambia en cada arranque).

## 3. URLs a registrar en el App Dashboard
| Campo en Meta | URL | Método |
| --- | --- | --- |
| Valid OAuth Redirect URIs (FLfB) | `https://<dominio>/api/v1/integrations/meta/callback` | GET (F1) |
| Deauthorize callback URL | `https://<dominio>/api/v1/integrations/meta/deauthorize` | POST |
| Data Deletion Request URL | `https://<dominio>/api/v1/integrations/meta/data-deletion` | POST |
| Webhook callback URL | `https://<dominio>/api/v1/integrations/meta/webhook` | GET/POST (F3) |

Una URL por entorno (dev con túnel, staging, prod). El estado de una solicitud de borrado lo sirve `GET /api/v1/integrations/meta/data-deletion/status?code=…` (es la `url` que se devuelve a Meta).

## 4. Probar sin Meta
```bash
export AGENT_CORE_META_APP_SECRET=...           # el mismo de apps/api/.env
bash scripts/meta-compliance-test.sh data-deletion  https://<túnel>   # 200 + {url, confirmation_code}
bash scripts/meta-compliance-test.sh status         https://<túnel>   # pide el borrado y consulta su estado
bash scripts/meta-compliance-test.sh deauthorize    https://<túnel>   # 200 vacío
bash scripts/meta-compliance-test.sh invalid-signature https://<túnel> # 400
```
Sin argumento de URL usa `http://localhost:8080`. El estado pasa de `pending` a `completed` cuando el worker de jobs toma la tarea (cada `AGENT_CORE_JOBS_WORKER_INTERVAL_SECONDS`, 5 s por defecto).

Para ver el callback real: en el App Dashboard, Meta ofrece botones/herramientas de prueba para algunos callbacks **\[?\] sin verificar**; si no, quitar la app desde Configuración → Aplicaciones y sitios web de una cuenta con rol en la app dispara el Deauthorize.

## 5. Qué hay (F0) y qué falta
- Hecho: firma `signed_request` (HMAC-SHA256, tiempo constante), registro de solicitudes (`meta_data_deletion_requests`), job de borrado, página de estado, 503 sin configurar.
- **Aún no borra datos reales**: en F0 no se guarda ningún dato de Meta. `MetaComplianceService.eraseUserData` y `revokeConnections` son los puntos de extensión de F1 (KAN-256): ahí se borran `meta_connections`/`meta_assets` y sus tokens por `metaUserId`. Al implementarlos hay que añadir el test que lo compruebe.
- Formato exacto del `signed_request` y del JSON de respuesta: **\[?\]** no verificado contra la documentación oficial (ver plan 5079042, sección 5.2).
