# Módulo `media` (imágenes en S3) — contrato para otros módulos

Épica KAN-240 · plan: Confluence AR 5177345. Código: `apps/api/src/media`.

## Qué es
Biblioteca de imágenes por organización. Los bytes viven en S3 (`{S3_KEY_PREFIX}/{organization_id}/{kind}/{asset_id}/original.{ext}`, prefijo = `S3_KEY_PREFIX` o `AGENT_CORE_ENV` si está vacío, variantes `thumb.webp` y `w1080.webp`); la fila `media_assets` guarda `bucket` + `object_key` y metadata. La URL **nunca** se guarda: la API la calcula al leer (CDN si `visibility=public` y hay `S3_PUBLIC_BASE_URL`; si no, presigned GET de TTL corto).

Toda imagen se normaliza al subir (EXIF/GPS eliminado, orientación aplicada) y se rechaza SVG/HEIC/archivos ilegibles.

## Cómo consumirla desde otro módulo
1. La UI sube con `<ImageUploader kind onUploaded>` o elige con `<MediaPicker>`; ambos entregan un `MediaAsset` cuyo `id` es el `media_asset_id`.
2. El módulo consumidor guarda ese id (columna `*_media_id` / tabla puente) y llama, **dentro de su transacción**:
   - `MediaService.assertAttachable(orgId, assetId, { kind, em })` para validar antes de escribir (422 si no existe, es de otra organización, no está `ready` o es de otro `kind`);
   - `MediaService.attachUsage(orgId, assetId, ownerType, ownerId, { kind, em })` tras guardar;
   - `MediaService.detachUsage(assetId, ownerType, ownerId, em)` al cambiar/quitar la imagen o anular el dueño.
3. Mientras exista un `media_usages`, `DELETE /media/{id}` responde 409 y la UI muestra «En uso (n)».
4. Importa `MediaModule` (exporta `MediaService`). No importes `StoragePort`.

## Integraciones hechas
| Módulo | Campo | owner_type | Kind | Notas |
| --- | --- | --- | --- | --- |
| Finanzas (KAN-180/271) | `finance_entries.receipt_media_id` (`receipt_media_id` en `EntryInputDto`, `UpdateEntryDto` y `EntryDto`) | `finance_entry` | `finance_receipt` (siempre `private`) | Anular el movimiento libera la imagen. Roles de captura (owner/admin/approver/proposer) pueden subir y ligar. |

## Contrato futuro: marketing (KAN-270)
Aún no existe módulo de marketing. Cuando exista debe usar una tabla puente, no un array en el post:

```
marketing_post_media (
  post_id         uuid  FK marketing_posts ON DELETE CASCADE,
  media_asset_id  uuid  FK media_assets    ON DELETE RESTRICT,
  position        int   NOT NULL,
  PRIMARY KEY (post_id, media_asset_id)
)
```
- `owner_type = 'marketing_post'`, `owner_id = post_id`; `attachUsage` con `kind: 'marketing_post'` al añadir y `detachUsage` al quitar o borrar el post.
- Imágenes de publicación: `kind=marketing_post`, `visibility=public` (Meta Graph API exige una URL pública y accesible; requiere CloudFront con OAC y `S3_PUBLIC_BASE_URL`). Usar la variante `w1080` para feeds.
- Antes de integrar, validar contra la Graph API formato (jpeg/png), proporciones y tamaño máximo permitidos; si hace falta otra variante se añade en `VARIANT_SPECS` (`image-processor.ts`).
- Rol para publicar/subir marketing: decisión D5 (hoy owner/admin).

## Operación
- Variables: `S3_BUCKET` (vacío = módulo deshabilitado, 503), `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `S3_PUBLIC_BASE_URL`, `MEDIA_MAX_BYTES`, `MEDIA_PRESIGN_TTL_SECONDS`, `MEDIA_ALLOWED_MIME`, `MEDIA_PENDING_EXPIRY_MINUTES`, `MEDIA_CLEANUP_INTERVAL_SECONDS`, `MEDIA_DELETED_RETENTION_DAYS`. Credenciales por rol IAM o `AWS_*`.
- S3 local: `pnpm s3:up` (SeaweedFS, `http://localhost:8333`, `S3_FORCE_PATH_STYLE=true`). Spec contra S3 real: `S3_TEST_ENDPOINT=http://localhost:8333 pnpm nx run api:e2e -- --testPathPatterns=media`.
- Bucket (checklist del plan): Block Public Access, CORS para los orígenes de la web (`POST`/`GET`, `ExposeHeaders: ETag`), IAM mínimo (`PutObject`, `GetObject`, `DeleteObject`, `ListBucket` sobre `{S3_KEY_PREFIX}/*`), lifecycle (abortar multipart a 1 día), cifrado SSE-S3.
- El job de limpieza (`MediaCleanupService`) vence subidas `pending`, purga assets borrados tras la retención y limpia prefijos de organizaciones que ya no existen.

## Documentos (KAN-318)

`media` admite una segunda familia de archivos, la de **documentos** (PDF, DOCX, XLSX, CSV, TXT), con tres kinds nuevos: `finance_document`, `report` y `document_other` (`DOCUMENT_KINDS`, `isDocumentKind`). Detalle de interfaces: `docs/documents-contract.md`.

- **Siempre privados** y por kind de documento solo se aceptan tambien imagenes (tickets fotografiados) sin variantes; EXIF/GPS se elimina como siempre.
- **Aislamiento:** `listMedia` (incluso con `?kind=report`), `getMedia`, `getMediaUrl` y `deleteMedia` tratan los kinds de documento como inexistentes (404 / lista vacia). Solo `createMediaUpload` y `completeMediaUpload` los aceptan; se leen, corrigen, confirman, reclasifican y borran por `/documents`. `uploadMedia` (multipart) los rechaza con 422: se suben solo con URL presignada (hasta `DOCUMENTS_MAX_BYTES`, 25 MiB).
- **Inspector por familia** (`media/file-inspector.ts`): strategy `image | document`. El documento se valida por magic bytes: PDF (`%PDF-`; cifrado = aviso `pdf_encrypted`), OOXML por el directorio central del zip leido a mano (sin descomprimir ni dependencias): `word/document.xml` = docx, `xl/workbook.xml` = xlsx; `vbaProject.bin` = `macro_enabled`; anti zip bomb (`DOCUMENTS_MAX_UNCOMPRESSED_BYTES`, `DOCUMENTS_MAX_ZIP_ENTRIES`, razon por entrada <= 200; zip64 = `zip_bomb`); csv/txt = UTF-8 valido sin NUL, decididos por el MIME declarado; ejecutables (`MZ`, ELF, Mach-O, `#!`) rechazados. Rechazos: `unsupported_format|macro_enabled|executable` -> 415; `zip_bomb|corrupt|too_large` -> 422. Formatos fuera de v1: doc, xls, ppt, odt, ods, xlsm, docm, xlsb, rtf, SVG, HEIC, GIF.
- **Dedupe:** un documento con el mismo sha256 que otro `ready` de la organizacion se rechaza con 409 `Este documento ya fue subido (id: ...)`. El sha256 de documentos se calcula en streaming sobre el objeto completo.
- **Fila `documents`** (1:1, `media_asset_id` = `document_id`, FK `ON DELETE CASCADE`): se crea en la misma transaccion que marca el asset `ready` mediante `MediaService.registerReadyHook` (`DocumentsModule`, sin ciclo de modulos). Guarda clasificacion (`category`, `title`, periodo, `vendor`, `amount`, `extracted_meta`...), estado (`pending|classified|needs_review|confirmed|failed`), indexado (`none|indexed|sync_pending|purge_pending|purged`) y la cola de jobs. `content_type` de `media_assets` se amplio a 128 caracteres (el MIME de OOXML mide 73).
- **Permisos** (`documents.permissions.ts`): `owner`/`admin` todo; `approver`/`proposer` suben y ven/editan documentos con categoria no sensible (y los suyos mientras no tengan categoria), no asignan `payroll`/`bank_statement`, borran solo los suyos; `viewer` nada. Lo que no pueden ver responde 404.
- **Cola de jobs (`/internal`, pull):** `POST /internal/documents/jobs/claim` reclama jobs `classify`, `sync_metadata` y `delete_index` con `FOR UPDATE SKIP LOCKED` y lease (`DOCUMENTS_JOB_LEASE_SECONDS`); el agente descarga el original con `download-url` (presigned, `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`) y reporta con `PATCH .../classification` e `.../index`. Los 409 llevan `{detail, code}` con `code` en `claim_mismatch | document_edited | document_deleted`. Un fallo de indexado (`index_status: 'failed'`) no toca la clasificacion y se reintenta solo el indexado. Reintentos de clasificacion con backoff `30 s x 2^(n-1)` (tope 1 h) hasta `DOCUMENTS_JOB_MAX_ATTEMPTS`, luego `failed/max_attempts`.
- **Borrado y purga:** `deleteDocument` hace soft delete y deja `index_status=purge_pending`; `purgeDeleted` usa `DOCUMENTS_DELETED_RETENTION_DAYS` (30) para documentos (7 para imagenes) y omite los assets cuyo documento aun espera el borrado de fragmentos en el agente.
- **Configuracion:** `DOCUMENTS_MAX_BYTES`, `DOCUMENTS_ALLOWED_MIME`, `DOCUMENTS_MAX_UNCOMPRESSED_BYTES`, `DOCUMENTS_MAX_ZIP_ENTRIES`, `DOCUMENTS_DELETED_RETENTION_DAYS`, `DOCUMENTS_JOB_LEASE_SECONDS`, `DOCUMENTS_JOB_MAX_ATTEMPTS`, `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS` (ver `apps/api/.env.example`).

