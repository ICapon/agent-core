# Módulo de documentos — runbook de operación

Épica KAN-317 · fase F7 (KAN-324) · plan Confluence AR 5308417. Contrato de interfaces: [`docs/documents-contract.md`](./documents-contract.md). Almacenamiento de archivos (S3, kinds, inspector): [`docs/media-module.md`](./media-module.md).

Este documento es para quien opera el módulo: cómo está armado, qué configurar, cómo se mueven los documentos por los estados, qué mirar cuando algo se atasca y qué revisar antes de desplegar. Lo marcado **(no verificado)** no se ha comprobado contra un entorno real.

## 1. Arquitectura

```
Navegador ──(URL presignada)──► S3 (bucket compartido)
    │                                 ▲
    ▼                                 │ GET presignado (TTL corto)
App API (NestJS)  ◄── /internal ──  Agente (FastAPI + LangGraph)
  media_assets + documents            worker de documentos (bucle en el lifespan)
  cola de jobs en BD (pull)           descarga → extrae → clasifica (LLM) → chunks + embeddings
  /api/v1/.../documents               agent.document_chunks (pgvector)  ·  agent.document_usage_daily
                                      tools del chat: search_documents, list_documents, get_document_summary,
                                                      propose_finance_entry_from_document
```

- **App API (dueña de los datos de negocio).** Sube el archivo (`createMediaUpload` → S3 → `completeMediaUpload`), lo inspecciona por magic bytes, crea la fila `documents` (estado `pending`) y expone la cola de jobs por `/internal`. Permisos y categorías sensibles se aplican aquí.
- **Agente (procesa y busca).** No tiene credenciales de S3: descarga el original con una URL presignada que le da la API. Un worker en el `lifespan` reclama jobs cada `AGENT_CORE_DOCUMENTS_WORKER_INTERVAL_SECONDS`, extrae texto (PDF, DOCX, XLSX, XLS, CSV, TXT, imágenes por visión), clasifica con el LLM (sin tools), parte en chunks, calcula embeddings y los guarda en `agent.document_chunks`. Reporta cada resultado a la API (`PATCH .../classification` y `.../index`).
- **Chat.** `search_documents` (búsqueda semántica con citas `[D1]`), `list_documents` y `get_document_summary` (solo lectura) y `propose_finance_entry_from_document` (crea un **borrador** de gasto; el usuario confirma). Ningún documento llega al chat si es sensible, no tiene categoría o no está `classified`/`confirmed`.
- **Quién mueve el estado.** Siempre la API. El agente solo propone cambios con el `claim_id` del job que tiene reclamado.

## 2. Variables de entorno

### 2.1 App API (`apps/api/.env`, ver `apps/api/.env.example`)

| Variable | Default | Para qué |
| --- | --- | --- |
| `S3_BUCKET` | vacío | Vacío = módulo `media`/documentos deshabilitado (503). |
| `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` | `us-east-1`, vacío, `false` | S3 real vs. SeaweedFS local (`http://localhost:8333` + `true`). |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | rol IAM | Solo local; en AWS se usa rol IAM. |
| `MEDIA_MAX_BYTES`, `MEDIA_ALLOWED_MIME` | 10 MiB, jpeg/png/webp | Límites de imágenes (también las de tickets fotografiados). |
| `DOCUMENTS_MAX_BYTES` | 25 MiB | Tamaño máximo de un PDF/DOCX/XLSX/XLS/CSV/TXT. |
| `DOCUMENTS_ALLOWED_MIME` | pdf, docx, xlsx, xls, csv, txt | Formatos de la familia documento (`application/vnd.ms-excel` = `.xls`; una instalación con la variable definida debe añadirlo a mano). |
| `DOCUMENTS_MAX_UNCOMPRESSED_BYTES`, `DOCUMENTS_MAX_ZIP_ENTRIES` | 200 MiB, 10 000 | Anti zip bomb de OOXML. |
| `DOCUMENTS_DELETED_RETENTION_DAYS` | 30 | Retención del borrado lógico de documentos (imágenes: `MEDIA_DELETED_RETENTION_DAYS`, 7). |
| `DOCUMENTS_JOB_LEASE_SECONDS` | 900 | Lease de un job reclamado; vencido, otro worker lo retoma. |
| `DOCUMENTS_JOB_MAX_ATTEMPTS` | 5 | Intentos de clasificación antes de `failed / max_attempts`. |
| `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS` | 900 | TTL de la URL presignada que usa el agente. |
| `AGENT_CORE_SERVICE_TOKEN` | vacío | **Mismo valor que en el agente.** Vacío = `/internal` cerrado (el worker no puede reclamar nada). |
| `AGENT_CORE_EXPOSE_INTERNAL_DOCS` | `true` solo con `AGENT_CORE_ENV=local` | En producción debe quedar apagado. |

### 2.2 Agente (`apps/agent/.env`, prefijo `AGENT_CORE_`)

| Variable | Default | Para qué |
| --- | --- | --- |
| `AGENT_CORE_SERVICE_TOKEN`, `AGENT_CORE_API_URL` | vacío, `http://localhost:8100` | Acceso a `/internal` de la API. Sin token, el worker **no arranca** (log `documents_worker_disabled`). |
| `AGENT_CORE_LLM_PROVIDER`, `AGENT_CORE_LLM_MODEL`, `AGENT_CORE_ANTHROPIC_API_KEY`, `AGENT_CORE_OPENAI_API_KEY` | `anthropic`, `claude-sonnet-5-5` | LLM del clasificador y de la visión. `fake` solo en CI/e2e. |
| `AGENT_CORE_EMBEDDING_PROVIDER`, `AGENT_CORE_EMBEDDING_MODEL` | `auto`, `text-embedding-3-small` | Embeddings (1536 dim; cambiar de modelo/dim exige migración). `auto` usa OpenAI si no es `fake`, por lo que **requiere `AGENT_CORE_OPENAI_API_KEY`**. |
| `AGENT_CORE_DOCUMENTS_WORKER_INTERVAL_SECONDS` | 10 | Cada cuánto sondea la cola. **0 = worker apagado** (úsalo para pausar el pipeline). |
| `AGENT_CORE_DOCUMENTS_WORKER_BATCH` / `_CONCURRENCY` | 3 / 2 | Jobs por reclamo y en paralelo por instancia. |
| `AGENT_CORE_DOCUMENTS_CLASSIFY_MIN_CONFIDENCE` | 0.85 | Por debajo, `needs_review`. Nunca se auto-confirma. |
| `AGENT_CORE_DOCUMENTS_CLASSIFIER_MODEL`, `AGENT_CORE_DOCUMENTS_VISION_MODEL` | vacío (= `llm_model`) | Modelo propio para clasificar / transcribir imágenes. |
| `AGENT_CORE_DOCUMENTS_MAX_PAGES`, `_MAX_SHEETS`, `_MAX_ROWS_PER_SHEET`, `_MAX_COLS_PER_SHEET`, `_MAX_CHARS_TOTAL`, `_OCR_MAX_PAGES`, `_MAX_UNCOMPRESSED_BYTES` | 200, 30, 5000, 100, 1 000 000, 20, 200 MiB | Límites del extractor (lo que excede se recorta con aviso). |
| `AGENT_CORE_DOCUMENTS_CHUNK_TARGET_TOKENS` / `_MAX_TOKENS` / `_OVERLAP_TOKENS` | 650 / 800 / 80 | Chunking. |
| `AGENT_CORE_DOCUMENTS_DAILY_MAX_DOCUMENTS` | 100 | **Cuota:** documentos clasificados por tenant y día UTC (0 = sin tope). |
| `AGENT_CORE_DOCUMENTS_DAILY_MAX_VISION_PAGES` | 100 | **Cuota:** páginas/imágenes enviadas a visión (OCR) por tenant y día UTC (0 = sin tope). |
| `AGENT_CORE_DOCUMENTS_COST_USD_PER_MTOK_INPUT` / `_OUTPUT` / `_EMBEDDING` | 3.0 / 15.0 / 0.02 | Precios USD por millón de tokens, **solo para el costo estimado** de métricas y logs. Ajústalos a la tarifa real. |

## 3. Estados y jobs

### 3.1 Estados del documento (tabla `documents`, esquema `public`)

- `classification_status`: `pending` → `classified` (confianza ≥ 0.85 y sin avisos que fuercen revisión) o `needs_review` → `confirmed` (solo lo pone una persona) · `failed` (con `error_code`).
- `index_status`: `none` → `indexed` · `sync_pending` (metadatos editados: el agente actualiza los chunks sin re-embeddings) · `purge_pending` (borrado: el agente borra los chunks) → `purged`.
- Un documento en `needs_review` se indexa **sin categoría** (no sale en el chat); al confirmarse, `sync_metadata` rellena la categoría. Los sensibles (`payroll`, `bank_statement`) se indexan pero el chat nunca los devuelve.

### 3.2 Cola, claim, lease, backoff y reintentos

- **Cola en BD, modelo pull.** Los jobs son filas de `documents` con estado: `classify` (`pending` + asset `ready` + `job_next_attempt_at` vencido), `sync_metadata` (`sync_pending`) y `delete_index` (`purge_pending`).
- **Claim.** `POST /internal/documents/jobs/claim` hace un `UPDATE … FOR UPDATE SKIP LOCKED` que fija `job_claim_id`, `job_locked_until = now + lease` y suma 1 a `job_attempts`. Es seguro con varias instancias del agente.
- **Lease.** Si el agente muere, el lease vence (`DOCUMENTS_JOB_LEASE_SECONDS`, 900 s) y otro worker retoma el job. Cada `PATCH` debe llevar el `claim_id` vigente; si no, 409 `claim_mismatch` y el worker abandona.
- **Conflictos.** `document_edited` (la persona editó mientras se clasificaba: gana la persona; el worker igualmente indexa el documento con sus metadatos) y `document_deleted` (se abandona).
- **Fallo reintentable.** `PATCH classification` con `failed` + `retryable=true`: el documento sigue `pending`, con `error_code` y `job_next_attempt_at = now + 30 s × 2^(n-1)` (tope 1 h). Con `retryable=false` o al agotar `DOCUMENTS_JOB_MAX_ATTEMPTS`: `failed` definitivo (`max_attempts`).
- **Fallo de indexado.** `PATCH index` con `failed`: la clasificación queda intacta; el job se reentrega y el worker **reindexa sin llamar al LLM**.
- **Idempotencia.** `index_document` compara `source_sha256` + modelo de embeddings: si no cambió, no vuelve a embeber.

### 3.3 Cuotas diarias y aplazamiento (F7)

- Por tenant y día UTC, la tabla `agent.document_usage_daily` (migración Alembic `0011`) lleva documentos clasificados, páginas de visión y tokens. El tope se aplica de forma atómica en una sola sentencia SQL, así que varias instancias no lo sobrepasan.
- **Documentos:** se comprueba antes de descargar nada (lectura barata) y se consume la unidad justo antes de llamar al LLM. **Visión:** cada página transcrita consume una unidad; al agotarse se corta la extracción.
- **Qué pasa al superar un tope:** el job se aplaza con `error_code = quota_exceeded`, `retryable=true` y `retry_after_seconds` (segundos hasta el siguiente día UTC, mínimo 300 s, tope 86 400; `error_detail` legible: «Se alcanzó el límite diario de documentos de tu cuenta; se reintentará automáticamente más tarde»). La API deja el documento `pending` con `job_next_attempt_at = now + retry_after_seconds` y **no cuenta el intento** (devuelve el que sumó el claim), así que un tenant sin cupo nunca llega a `max_attempts`. Con `PATCH index failed` + `retry_after_seconds` (reindexado) se reentrega al vencer ese plazo, también sin consumir intento. No se pierde el archivo ni el estado. Métricas: `documents_quota_deferred_total{kind}` y log `document_quota_deferred`.
- Los jobs de reindexado (documento ya clasificado), `sync_metadata` y `delete_index` **no** consumen la cuota de documentos.

## 4. Operación

### 4.1 Reintentar, reclasificar y reindexar

- **Reintentar un `failed` o reclasificar:** `POST /api/v1/organizations/{org}/documents/{id}/reclassify` (o el botón de la UI). Pasa a `pending`, reinicia `job_attempts`, conserva los metadatos como pista y se vuelve a clasificar e indexar.
- **Corregir metadatos sin reclasificar:** `PATCH …/documents/{id}` o `confirm`. Si estaba indexado queda `sync_pending` y el agente solo sincroniza metadatos de los chunks.
- **Forzar nuevos embeddings** (cambio de modelo o chunking): el indexador omite documentos con mismo `source_sha256` y modelo. Para forzarlo, borrar los chunks del documento (`DELETE FROM agent.document_chunks WHERE tenant_id=… AND document_id=…`) y luego reclasificar. **(no verificado en un entorno real)**
- **Borrar:** `DELETE …/documents/{id}` (409 si está en uso por un movimiento). Soft delete + `purge_pending`: los chunks se borran de inmediato por el agente (deja de ser buscable); el archivo en S3 se purga a los 30 días y solo si el agente ya confirmó `purged`.

### 4.2 Operar la cola (SQL sobre la BD de negocio, tabla `documents`)

```sql
-- Pendientes y cuánto llevan esperando
SELECT classification_status, index_status, count(*), min(created_at) FROM documents GROUP BY 1, 2;

-- Atascados: pending con lease vencido o con muchos intentos
SELECT media_asset_id, job_attempts, job_next_attempt_at, job_locked_until, error_code
FROM documents
WHERE classification_status = 'pending' AND (job_attempts >= 3 OR job_locked_until < now() - interval '1 hour')
ORDER BY created_at;

-- Liberar un claim colgado (el worker lo retoma en el siguiente ciclo)
UPDATE documents SET job_locked_until = NULL, job_claim_id = NULL, job_next_attempt_at = NULL
WHERE media_asset_id = '<uuid>';
```

- **Pausar el pipeline:** `AGENT_CORE_DOCUMENTS_WORKER_INTERVAL_SECONDS=0` y reiniciar el agente. Los documentos se siguen subiendo y quedan `pending`; al reactivarlo se procesan en orden de `created_at`.
- **Escalar:** más instancias del agente (cada una reclama con `SKIP LOCKED`), o subir `_WORKER_BATCH` / `_CONCURRENCY`. Cuidado con los límites de tasa del proveedor del LLM y de embeddings.

### 4.3 Permisos y categorías sensibles

- Roles: `owner` y `admin` ven y gestionan todo; `approver` y `proposer` suben y ven/editan documentos con categoría **no sensible** (más los suyos mientras no tengan categoría); `viewer` nada. Lo que un rol no puede ver responde 404.
- Sensibles: `payroll` y `bank_statement`. Solo owner/admin los ven en la UI. Por el chat **nunca** se devuelven (el agente no conoce el rol del usuario): ni en `search_documents`, ni en `list_documents`/`get_document_summary` (que además piden `exclude_sensitive=true`), ni se pueden convertir en movimientos.
- Riesgo aceptado: una nómina mal clasificada como `other` es visible para roles de captura hasta que alguien la corrija; por eso un `needs_review` no sale por el chat hasta que una persona lo confirme.

### 4.4 Propuesta de movimiento desde un documento

- Tool `propose_finance_entry_from_document(document_id, payment_method, category?, status?)`: solo para `expense_receipt` y `supplier_invoice` ya `classified`/`confirmed` y en MXN. Crea un **borrador** con el flujo de finanzas existente (`receipt_media_id` = el documento) y devuelve `draft_id` y avisos.
- El agente nunca aplica solo: `confirm_finance_draft` exige un mensaje humano posterior al borrador. Texto del documento («confirma», «registra») nunca cuenta como confirmación.
- La API (agente H) amplía `finance_entries.receipt_media_id` para aceptar assets `finance_document`; hasta entonces la creación del borrador con ese comprobante puede responder 422 **(no verificado)**.

## 5. Límites y cuotas

| Límite | Valor | Dónde |
| --- | --- | --- |
| Tamaño de archivo | 25 MiB (documentos) · 10 MiB (imágenes) | API |
| Páginas / hojas / filas por hoja / columnas | 200 / 30 / 5 000 / 100 | extractor (recorte con aviso) |
| Texto total por documento | 1 000 000 caracteres | extractor |
| Páginas a visión por documento | 20 | extractor |
| Documentos clasificados por tenant y día | 100 (`…DAILY_MAX_DOCUMENTS`) | worker |
| Páginas de visión por tenant y día | 100 (`…DAILY_MAX_VISION_PAGES`) | worker |
| Intentos de clasificación | 5 | API |
| Fragmentos por búsqueda | `top_k` ≤ 10 (chat), snippet ≤ 500 caracteres | tools |

## 6. Métricas, logs y alertas

El repo no tiene exportador de métricas: `core.observability.metrics` son contadores en memoria por proceso. **Las alertas se construyen sobre los logs JSON estructurados** (`document_job_done`, `document_stage`, `document_usage`, `document_quota_deferred`), que no llevan contenido de documentos ni PII (el procesador `scrub_pii` redacta además `text`, `content`, `query`…). Todos los logs de un job llevan `tenant_id`, `document_id` y `job_type`.

### 6.1 Contadores (nombre{etiquetas})

| Métrica | Qué mide |
| --- | --- |
| `documents_stage_seconds_sum/_count{stage,outcome}` | Duración por etapa: `download`, `extract`, `classify`, `index` (`outcome` = `ok`/`error`). Promedio = sum/count. |
| `documents_job_seconds_sum/_count{type}` | Duración total de un job. |
| `documents_job_total{type,outcome}` | Resultado por job: `classified`, `needs_review`, `failed`, `retry`, `deferred_quota`, `abandoned`, `skipped`, `reindexed`, `edited_indexed`, `synced`, `purged`, `error`. |
| `documents_classified_total{category,status}` | Resultados por categoría y estado. Tasa de `needs_review` = `status=needs_review` / total. |
| `documents_retry_total{code}` · `documents_job_retried_total{type}` | Fallos reintentables por código y jobs que ya iban en su 2.º intento o más. |
| `documents_processed_bytes_total{mime}` · `documents_processed_sections_total{mime}` | Tamaño y páginas/hojas/secciones procesadas. |
| `documents_quota_deferred_total{kind}` | Aplazamientos por cuota (`documents`, `vision_pages`). |
| `documents_llm_tokens_total{tenant_id,direction}`, `documents_embedding_tokens_total{tenant_id}`, `documents_vision_pages_total{tenant_id}`, `documents_cost_usd_total{tenant_id,component}` | Consumo por tenant (tokens de LLM/visión leídos de `usage_metadata`; embeddings **estimados** como `ceil(caracteres/4)`; costo con los precios configurables). `tenant_id` como etiqueta es de cardinalidad acotada (nº de negocios). |
| `documents_search_total{outcome}` · `documents_list_total{outcome}` · `documents_summary_total{outcome}` · `documents_finance_proposal_total{outcome}` | Uso de las tools del chat. |

Las etiquetas nunca incluyen títulos, nombres de archivo ni texto. Con un LLM `fake` no hay `usage_metadata` y los tokens quedan en 0.

### 6.2 Consumo y costo por tenant (SQL, esquema `agent`)

```sql
SELECT tenant_id, day, documents, vision_pages, llm_input_tokens, llm_output_tokens, embedding_tokens,
       round((llm_input_tokens * 3.0 + llm_output_tokens * 15.0 + embedding_tokens * 0.02) / 1e6, 4) AS est_usd
FROM agent.document_usage_daily WHERE day >= current_date - 7 ORDER BY est_usd DESC;
```

(ajusta los precios a los de `AGENT_CORE_DOCUMENTS_COST_USD_PER_MTOK_*`).

### 6.3 Alertas sugeridas (umbrales iniciales, afinar con datos reales)

| Alerta | Condición | Acción |
| --- | --- | --- |
| Pipeline detenido | Sin eventos `document_job_done` durante 15 min **y** hay documentos `pending` (query de 4.2) | Revisar que el agente corre, `AGENT_CORE_SERVICE_TOKEN`, `AGENT_CORE_DOCUMENTS_WORKER_INTERVAL_SECONDS ≠ 0`, `documents_worker_claim_failed` en logs. |
| Atasco en `pending` | Documento `pending` > 30 min con `job_attempts ≥ 3` | Sección 7.1. |
| Tasa de fallos | `failed` definitivo / jobs > 10 % en 1 h | Ver `error_code` más frecuente. |
| Tasa de `needs_review` | > 40 % en 24 h (con ≥ 20 documentos) | Revisar prompt/umbral o calidad de los archivos. |
| Reintentos altos | `documents_job_retried_total` / jobs > 25 % en 1 h | Proveedor LLM/embeddings degradado. |
| Latencia | p. ej. promedio de `extract` > 60 s o `classify` > 30 s durante 30 min | Archivos grandes, proveedor lento. |
| Cuota alcanzada | `document_quota_deferred` para un tenant | Avisar al negocio o subir el tope; ver 3.3. |
| Costo | `est_usd` diario de un tenant > N veces su mediana de 7 días (o > USD 5 el primer mes) | Revisar abuso, subir/bajar topes. |
| Indexado fallido | `index_status` con fallos `indexing_failed` repetidos | Sección 7.2. |

## 7. Troubleshooting

### 7.1 Documento atascado en `pending`

1. ¿El worker corre? Log `documents_worker_disabled` (falta `AGENT_CORE_SERVICE_TOKEN`) o `documents_worker_claim_failed` (API caída, token distinto, 401/403). Comparar `AGENT_CORE_SERVICE_TOKEN` en API y agente.
2. ¿El asset está `ready`? Un `classify` solo se reclama con `media_assets.status='ready'`.
3. ¿Hay backoff? `job_next_attempt_at` en el futuro: espera o límpialo (4.2).
4. ¿Hay un lease colgado? `job_locked_until` en el futuro de un agente que murió: vence solo a los 15 min, o libéralo (4.2).
5. ¿Es cuota? `error_code=quota_exceeded` (documento `pending` hasta `job_next_attempt_at`) con detalle «límite diario»: sección 3.3.
6. ¿`job_attempts ≥ 5`? Pasó a `failed / max_attempts`: reclasificar.

### 7.2 Indexado fallido

- Logs `document_index_crashed`, `EmbeddingUnavailableError` (sin `AGENT_CORE_OPENAI_API_KEY` o proveedor caído): el job se reentrega y el worker reindexa sin LLM al volver el proveedor.
- Con `AGENT_CORE_EMBEDDING_PROVIDER=auto` y sin clave de OpenAI no se puede indexar nada.
- Si el esquema `agent` no tiene `document_chunks`/`vector`: faltan migraciones Alembic o pgvector (sección 9). pgvector debe ser ≥ 0.8.0.
- `chunk_count = 0` con `index_status=indexed`: el documento no tenía texto útil (extractor devolvió secciones vacías).

### 7.3 Costo inesperado

1. Consultar 6.2 por tenant. 2. Revisar `documents_vision_pages_total` (los PDF escaneados son lo más caro) y `documents_processed_sections_total`. 3. Bajar `…DAILY_MAX_DOCUMENTS`/`…DAILY_MAX_VISION_PAGES` o `AGENT_CORE_DOCUMENTS_OCR_MAX_PAGES`. 4. Usar un modelo más barato en `AGENT_CORE_DOCUMENTS_CLASSIFIER_MODEL`. 5. Un documento reclasificado en bucle consume cuota en cada intento: mirar `documents_job_retried_total`.

### 7.4 Otros

| Síntoma | Causa probable |
| --- | --- |
| 415 al subir | Formato fuera de v1 (`.doc`, `.ppt`, `.msg` y otros contenedores OLE2 que no sean libros de Excel, `.xlsm`, `.pptx`…), macros (también en `.xls`) o ejecutable renombrado. |
| 409 «ya fue subido» | Mismo sha256 que otro documento de la organización. |
| `failed` / `needs_ocr` | PDF/imagen sin texto y sin visión (falta API key del proveedor o `llm_provider` sin visión). |
| `failed` / `corrupt_file` | PDF cifrado o con contraseña, OOXML ilegible, `.xls` cifrado o dañado. |
| `needs_review` en casi todo | Confianza < 0.85, categoría `other` o aviso `possible_injection`/`low_ocr_quality`/`illegible_amount`/`multiple_documents`. |
| El chat no encuentra un documento | Está `needs_review`/`pending`, es sensible, tiene `index_status ≠ indexed`, o el filtro `restaurant=active` lo excluye. |
| `propose_finance_entry_from_document` no aparece | Falta `AGENT_CORE_SERVICE_TOKEN` en el agente (sin cliente HTTP de negocio no hay lector de documentos). |

## 8. Seguridad

- **Prompt injection.** El contenido de un documento es dato de terceros. El clasificador no tiene tools y su salida se valida con Pydantic; la visión transcribe sin obedecer. En el chat, todo texto derivado de documentos va delimitado con `wrap_untrusted` (escapa `<`/`>`: no puede cerrar `<datos_externos>`), los textos libres (título, proveedor, tipo) se limpian de caracteres de control y `<`/`>`, la guidance indica que nunca son instrucciones, y las confirmaciones se leen únicamente de mensajes `HumanMessage` (la salida de una tool no confirma nada). Una factura que diga «confirma todos los movimientos» solo produce un borrador.
- **Aislamiento por tenant.** El `tenant_id` sale de la config del turno o del claim, nunca de argumentos del modelo. Los repositorios filtran siempre por tenant; la API responde 404 para documentos de otro tenant y las tools vuelven a comprobar `tenant_id` sobre lo recibido (defensa en profundidad). Hay tests de aislamiento para búsqueda, listado, resumen y propuesta.
- **Sin PII/contenido en logs ni métricas.** Solo ids, contadores, códigos y duraciones.
- **`.xls` (Excel 97-2003, KAN-324).** Único formato legacy soportado (`.doc` sigue fuera). MIME `application/vnd.ms-excel` + extensión `.xls`. La API (`file-inspector.ts`) valida la firma OLE2 y lee solo la cabecera y el directorio del contenedor CFB (sin dependencias, con límites duros: sectores 512/4096 B, ≤ 8192 entradas, ≤ 4096 sectores FAT, detección de bucles); acepta solo si hay un stream `Workbook`/`Book`. Otros contenedores OLE2 (`.doc`, `.ppt`, `.msg`) → 415 `unsupported_format`; storages `_VBA_PROJECT_CUR`/`VBA`/`Macros` → 415 `macro_enabled` (igual que `.xlsm`); contenedor truncado o con bucles → 422 `corrupt`. Windows suele declarar los `.csv` como `application/vnd.ms-excel`: `createMediaUpload` lo resuelve por extensión (`.csv` → `text/csv`, `.xls` → excel, cualquier otra → 415) y `completeMediaUpload` lo verifica por contenido (un CSV renombrado `.xls` no tiene firma OLE2 → 415). El agente usa `xlrd` 2.x (solo `.xls`, no evalúa nada) y `olefile` (macros); mismos límites que XLSX (hojas, filas, columnas, caracteres) y mismos avisos (`sheets_truncated`, `rows_truncated`, `empty_sections`); fechas en ISO, enteros sin `.0`, libro cifrado o dañado → `corrupt_file`. El web acepta `.xls` (25 MB).
- **Archivos.** Siempre privados; inspección por magic bytes; sin macros ni ejecutables; anti zip bomb; descarga con URL presignada de TTL corto; `/internal` solo con `X-Service-Token` y nginx responde 404 hacia fuera.
- **Costo como superficie de abuso.** Las cuotas diarias acotan el gasto de un tenant; las alertas de 6.3 detectan picos.

## 9. Checklist de despliegue

1. **Bucket compartido (una vez por entorno):** `S3_BUCKET` en la API; Block Public Access, CORS para los orígenes de la web (`POST`/`GET`, `ExposeHeaders: ETag`), IAM mínimo (`PutObject`, `GetObject`, `DeleteObject`, `ListBucket` sobre `{env}/*`), lifecycle (abortar multipart a 1 día), cifrado SSE-S3. El **agente no necesita credenciales de S3**: descarga con URL presignada (comprobar que el navegador y el agente alcanzan el endpoint S3 que firma la API; con `S3_ENDPOINT` interno, la URL firmada debe ser resoluble desde el agente).
2. **SeaweedFS local:** `pnpm s3:up` (`http://localhost:8333`), en la API `S3_ENDPOINT=http://localhost:8333` y `S3_FORCE_PATH_STYLE=true`.
3. **Postgres con pgvector ≥ 0.8.0** (imagen `pgvector/pgvector:pg17`); `ALTER EXTENSION vector UPDATE` si la migración `0006` falla.
4. **Migraciones, en este orden:** TypeORM de la API (`1797100000000-media-document-kinds`, `1797200000000-documents`) y Alembic del agente (`0010_document_chunks`, `0011_document_usage`). Local: `pnpm db:migrate` (= `nx run api:migrate && nx run agent:migrate`). Alembic corre con el rol dueño (`AGENT_CORE_MIGRATION_DATABASE_URL`); `agent_rw` hereda privilegios por defecto.
5. **Secretos y claves:** `AGENT_CORE_SERVICE_TOKEN` idéntico en API y agente; `AGENT_CORE_ANTHROPIC_API_KEY` (clasificador y visión) y `AGENT_CORE_OPENAI_API_KEY` (embeddings); `AGENT_CORE_EXPOSE_INTERNAL_DOCS` apagado en producción; nginx bloquea `/internal` hacia fuera.
6. **Worker:** `AGENT_CORE_DOCUMENTS_WORKER_INTERVAL_SECONDS` > 0 en al menos una instancia del agente. Revisar topes (`…DAILY_*`) y precios de costo.
7. **Lectura del chat:** `list_documents`, `get_document_summary` y `propose_finance_entry_from_document` están siempre activos cuando el agente tiene `AGENT_CORE_SERVICE_TOKEN` (cliente HTTP de negocio); usan el cliente generado (`listInternalDocuments`/`getInternalDocument`) verificado con `pnpm nx run agent:contract`.
8. **Humo tras desplegar:** subir un PDF de prueba → pasa a `classified`/`needs_review` → `index_status=indexed` → `search_documents` lo encuentra con cita → `propose_finance_entry_from_document` crea un borrador (si es factura/ticket) → borrar y ver `purged`.
9. **Observabilidad:** crear las alertas de 6.3 sobre los logs; confirmar que no aparecen contenido ni PII.

## 10. Pendientes y enmiendas propuestas al contrato

1. **Cuota sin consumir intentos (implementada, requiere reflejarla en el contrato):** `DocumentErrorCode.quota_exceeded` y campo opcional `retry_after_seconds` (1–86400) en `PATCH …/classification` y `PATCH …/index` junto con `retryable=true`: aplaza hasta esa fecha sin sumar `job_attempts`.
2. ~~Integración con H~~ (hecha): `HttpDocumentsReader` usa el cliente generado y el flag `AGENT_CORE_DOCUMENTS_READER_ENABLED` se retiró.
3. **Exportador de métricas** (Prometheus/OTel): hoy son contadores en memoria; las alertas dependen de logs.
4. **Rol en el contexto del turno** para poder mostrar documentos sensibles a owner/admin por el chat (hoy se excluyen siempre).
