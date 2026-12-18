import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { INTERNAL_PREFIX } from '../app.setup';
import { ApiError, ApiValidationError } from '../common/swagger';
import { DocumentJobConflictResponseDto } from '../common/error-response.dto';
import { ServiceTokenGuard } from '../internal/service-token.guard';
import {
  ClaimDocumentJobsDto, DocumentJobListDto, GetInternalDocumentQueryDto, InternalDocumentDto, InternalDocumentListDto, ListInternalDocumentsQueryDto, InternalDocumentDownloadDto, UpdateInternalDocumentClassificationDto, UpdateInternalDocumentIndexDto,
} from './documents.dto';
import { DocumentsJobsService } from './documents-jobs.service';

const uuid = () => new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException('El identificador debe ser un UUID valido') });
const NOTE = ' Servicio a servicio (no actua en nombre de un usuario). Requiere el header `X-Service-Token`. Uso interno.';
const TENANT = { name: 'tenant_id', format: 'uuid', example: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', description: 'Id del tenant (= `organization_id`).' } as const;
const DOC = { name: 'document_id', format: 'uuid', example: '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f', description: 'Id del documento (= `media_asset_id`).' } as const;
const E401 = () => ApiError(401, 'Falta el header `X-Service-Token`.', 'Falta el token de servicio');
const E403 = () => ApiError(403, 'Token de servicio incorrecto o no configurado.', 'Token de servicio invalido');
const E404 = () => ApiError(404, 'El documento no existe o pertenece a otro tenant.', 'Documento no encontrado');
const json = (example: unknown) => ({ content: { 'application/json': { example } } });
const E409 = (description: string, code: string, detail: string) => ApiResponse({ status: 409, description, type: DocumentJobConflictResponseDto, example: { detail, code } });
const INTERNAL_DOC_EX = {
  media_asset_id: DOC.example, tenant_id: TENANT.example, restaurant_id: null, title: 'Factura Su Karne diciembre', category: 'supplier_invoice', doc_type: 'factura', period_from: '2026-12-01',
  period_to: '2026-12-31', vendor: 'Su Karne SA de CV', amount: '1884.00', currency: 'MXN', classification_status: 'classified', classification_confidence: 0.93,
  extracted_meta: { language: 'es', suggested_action: 'propose_finance_entry', reasons: ['Folio y RFC del emisor'], quality_warnings: [] },
  created_by: '5b6f1c2d-3e4a-4f5b-8c9d-0e1f2a3b4c5d', created_at: '2026-12-06T18:00:01.000Z',
};
const CLAIM = '5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f';

/** Cola de jobs de documentos para el agente (KAN-318, decision D3: cola en BD, modelo pull). */
@ApiTags('internal')
@ApiSecurity('ServiceToken')
@UseGuards(ServiceTokenGuard)
@Controller(INTERNAL_PREFIX)
export class DocumentsInternalController {
  constructor(private readonly jobs: DocumentsJobsService) {}

  @Post('documents/jobs/claim')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Reclamar jobs de documentos',
    description: 'El worker del agente reclama hasta `limit` jobs (cross-tenant) con `FOR UPDATE SKIP LOCKED`, seguro con varias instancias. Tipos: `classify` (documento `pending` y asset `ready`, respetando el backoff), `sync_metadata` (`index_status=sync_pending`) y `delete_index` (`index_status=purge_pending`). Cada job lleva un `claim_id` con lease de `DOCUMENTS_JOB_LEASE_SECONDS`; si vence, otro worker puede reclamarlo. Un `classify` que ya supero `DOCUMENTS_JOB_MAX_ATTEMPTS` se marca `failed` (`max_attempts`) en lugar de entregarse. Lista vacia = nada pendiente.' + NOTE,
  })
  @ApiResponse({
    status: 200, type: DocumentJobListDto, description: 'Jobs reclamados.',
    ...json({ items: [{ job_type: 'classify', claim_id: CLAIM, lease_expires_at: '2026-12-06T18:15:00.000Z', attempt: 1, tenant_id: TENANT.example, document_id: DOC.example, restaurant_id: null, kind: 'finance_document', content_type: 'application/pdf', size_bytes: 184320, original_filename: 'factura-1042.pdf', checksum_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', title: null, category: null, period_from: null, period_to: null, classification_status: 'pending' }] }),
  })
  @E401() @E403() @ApiValidationError('`limit` fuera de 1..10 o `job_types` invalido.')
  claimInternalDocumentJobs(@Body() dto: ClaimDocumentJobsDto) {
    return this.jobs.claim(dto);
  }

  @Get('tenants/:tenant_id/documents')
  @ApiOperation({
    summary: 'Listar documentos de un tenant',
    description: 'Lectura para el agente de IA: documentos `ready` del tenant, mas recientes primero, con filtros por `category`, `status` (clasificacion), `restaurant_id` y periodo (solapamiento con [`period_from`, `period_to`]; sin periodo no coincide) y paginacion (`limit` maximo 50, por defecto 50). Con `exclude_sensitive=true` se omiten `payroll`, `bank_statement` y los documentos sin categoria (aun sin revisar, podrian ser sensibles). Un tenant sin documentos devuelve una lista vacia; un tenant inexistente, 404. No incluye el archivo: para descargarlo usa `download-url`.' + NOTE,
  })
  @ApiParam(TENANT)
  @ApiResponse({ status: 200, type: InternalDocumentListDto, description: 'Pagina de documentos.', ...json({ items: [INTERNAL_DOC_EX], total: 1 }) })
  @E401() @E403() @ApiError(404, 'El tenant no existe.', 'Tenant no encontrado') @ApiValidationError('`tenant_id` no es UUID o filtros invalidos (enum, fecha, `limit` fuera de 1..50).')
  listInternalDocuments(@Param('tenant_id', uuid()) tenant: string, @Query() q: ListInternalDocumentsQueryDto) {
    return this.jobs.listDocuments(tenant, q);
  }

  @Get('tenants/:tenant_id/documents/:document_id')
  @ApiOperation({ summary: 'Leer un documento de un tenant', description: 'Metadatos de clasificacion de un documento `ready` (sin el archivo). Con `exclude_sensitive=true` responde 404 si el documento es `payroll`, `bank_statement` o no tiene categoria.' + NOTE })
  @ApiParam(TENANT) @ApiParam(DOC)
  @ApiResponse({ status: 200, type: InternalDocumentDto, description: 'Documento.', ...json(INTERNAL_DOC_EX) })
  @E401() @E403() @E404() @ApiValidationError('Identificador no valido.')
  getInternalDocument(@Param('tenant_id', uuid()) tenant: string, @Param('document_id', uuid()) id: string, @Query() q: GetInternalDocumentQueryDto) {
    return this.jobs.getDocument(tenant, id, q);
  }

  @Get('tenants/:tenant_id/documents/:document_id/download-url')
  @ApiOperation({ summary: 'URL de descarga del original de un documento', description: 'URL presignada GET del original (TTL `DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`) y sus metadatos, para que el agente extraiga el texto.' + NOTE })
  @ApiParam(TENANT) @ApiParam(DOC)
  @ApiResponse({ status: 200, type: InternalDocumentDownloadDto, description: 'URL y metadatos.', ...json({ url: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/.../original.pdf?X-Amz-Signature=...', expires_in: 900, content_type: 'application/pdf', size_bytes: 184320, checksum_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', original_filename: 'factura-1042.pdf' }) })
  @E401() @E403() @E404() @ApiError(409, 'El asset aun no esta `ready`.', 'El documento aun no esta listo') @ApiValidationError('Identificador no valido.')
  getInternalDocumentDownload(@Param('tenant_id', uuid()) tenant: string, @Param('document_id', uuid()) id: string) {
    return this.jobs.getDownload(tenant, id);
  }

  @Patch('tenants/:tenant_id/documents/:document_id/classification')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Registrar el resultado de la clasificacion',
    description: 'El agente guarda la clasificacion (`classified` o `needs_review`, `classified_by=ai`; no libera el claim porque aun indexa) o un error (`failed`). Con `failed` y `retryable=true` mientras queden intentos el documento sigue `pending` con backoff `30 s x 2^(intentos-1)` (tope 1 h); si no, queda `failed`. Con `retry_after_seconds` (p. ej. `error_code=quota_exceeded` por tope diario) el job se aplaza esa cantidad de segundos y NO consume intento (se devuelve el que sumo el claim), por lo que nunca acaba en `max_attempts`. Nunca sobrescribe un documento confirmado o editado por el usuario (409 `document_edited`, libera el claim). 409 `claim_mismatch` si el claim no es el vigente o el lease vencio; 409 `document_deleted` si el documento se borro.' + NOTE,
  })
  @ApiParam(TENANT) @ApiParam(DOC)
  @ApiResponse({ status: 204, description: 'Resultado guardado.' })
  @E401() @E403() @E404()
  @E409('Conflicto con `code`: `claim_mismatch` (claim vencido o ajeno), `document_edited` (el usuario edito/confirmo; libera el claim) o `document_deleted`.', 'claim_mismatch', 'El claim ya no es el vigente')
  @ApiValidationError('Cuerpo invalido, `error_code` faltante con `failed` o periodo incoherente.')
  async updateInternalDocumentClassification(@Param('tenant_id', uuid()) tenant: string, @Param('document_id', uuid()) id: string, @Body() dto: UpdateInternalDocumentClassificationDto): Promise<void> {
    await this.jobs.updateClassification(tenant, id, dto);
  }

  @Patch('tenants/:tenant_id/documents/:document_id/index')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Registrar el estado del indexado de fragmentos',
    description: '`indexed` (con `chunk_count`) tras indexar o tras `sync_metadata`; `purged` tras borrar los fragmentos; ambos liberan el claim. `failed` (`error_code` por defecto `indexing_failed`, `retryable`) reporta un fallo de indexado SIN tocar la clasificacion: con `retryable` y mientras queden intentos el documento se reentrega tras un backoff como job `classify` cuyo `classification_status` ya no es `pending` (el worker solo reindexa, sin LLM); si no, libera el claim. Con `retry_after_seconds` la reentrega ocurre tras esos segundos sin consumir intento. Si el usuario edito el documento mientras el agente lo clasificaba/indexaba (`sync_pending` desde un claim `classify`) el estado queda `sync_pending` y se reentrega como `sync_metadata`.' + NOTE,
  })
  @ApiParam(TENANT) @ApiParam(DOC)
  @ApiResponse({ status: 204, description: 'Estado guardado.' })
  @E401() @E403() @E404() @E409('Conflicto con `code`: `claim_mismatch` o `document_deleted`.', 'claim_mismatch', 'El claim ya no es el vigente')
  @ApiValidationError('Cuerpo invalido o `chunk_count` faltante con `indexed`.')
  async updateInternalDocumentIndex(@Param('tenant_id', uuid()) tenant: string, @Param('document_id', uuid()) id: string, @Body() dto: UpdateInternalDocumentIndexDto): Promise<void> {
    await this.jobs.updateIndex(tenant, id, dto);
  }
}
