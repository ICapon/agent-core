import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../auth/access-token.guard';
import { Auth } from '../auth/current-user.decorator';
import { ApiError, ApiValidationError } from '../common/swagger';
import { MediaUrlDto } from '../media/media.dto';
import { ConfirmDocumentDto, DocumentDto, DocumentListDto, DocumentQuotaDto, ListDocumentsQueryDto, UpdateDocumentDto } from './documents.dto';
import { DocumentsService } from './documents.service';

const uuid = () => new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException('El identificador debe ser un UUID valido') });
const ORG = { name: 'organization_id', format: 'uuid', example: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', description: 'Id del cliente (organizacion).' } as const;
const ID = { name: 'document_id', format: 'uuid', example: '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f', description: 'Id del documento (es el `media_asset_id`).' } as const;
const E401 = () => ApiError(401, 'No autenticado.', 'No autenticado');
const E403 = (detail = 'Tu rol no tiene acceso a los documentos de este cliente') => ApiError(403, 'El rol del usuario no alcanza para esta operacion.', detail);
const E404 = (what = 'Documento') => ApiError(404, `${what} no existe, esta borrado o el usuario no puede verlo (no se filtra su existencia).`, `${what} no encontrado`);
const E503 = () => ApiError(503, 'El almacenamiento S3 no esta configurado (`S3_BUCKET` vacio).', 'El almacenamiento de imagenes no esta configurado (S3_BUCKET)');
const json = (example: unknown) => ({ content: { 'application/json': { example } } });
const ROLE_NOTE = ' Permisos: `owner`/`admin` ven y gestionan todo; `approver`/`proposer` solo documentos con categoria no sensible (y los suyos mientras no tengan categoria) y no pueden asignar `payroll`/`bank_statement`; `viewer` nada.';

const MEDIA_EX = {
  id: '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f', organization_id: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', restaurant_id: null, kind: 'finance_document', status: 'ready',
  content_type: 'application/pdf', size_bytes: 184320, checksum_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', width: null, height: null,
  original_filename: 'factura-1042.pdf', visibility: 'private', variants: {}, usage_count: 0,
  url: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/1b4e28ba-2fa1-11d2-883f-0016d3cca427/finance_document/9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f/original.pdf?X-Amz-Signature=...',
  created_at: '2026-12-06T18:00:00.000Z', uploaded_at: '2026-12-06T18:00:01.000Z',
};
const DOC_EX = {
  media_asset_id: MEDIA_EX.id, organization_id: MEDIA_EX.organization_id, restaurant_id: null, kind: 'finance_document', title: 'Factura Su Karne diciembre', category: 'supplier_invoice',
  doc_type: 'factura', period_from: '2026-12-01', period_to: '2026-12-31', vendor: 'Su Karne SA de CV', amount: '1884.00', currency: 'MXN',
  extracted_meta: { language: 'es', suggested_action: 'propose_finance_entry', reasons: ['Folio y RFC del emisor'], quality_warnings: [] },
  classification_status: 'classified', classification_confidence: 0.93, classified_by: 'ai', confirmed_by: null, confirmed_at: null, error_code: null, index_status: 'indexed',
  usage_count: 0, media: MEDIA_EX, created_at: '2026-12-06T18:00:01.000Z', updated_at: '2026-12-06T18:00:40.000Z',
};

/**
 * Documentos por cliente (KAN-318). La subida reutiliza `media` (`createMediaUpload` + `completeMediaUpload` con un kind de documento:
 * `finance_document`, `report`, `document_other`); aqui se leen, corrigen, confirman y borran. Los endpoints de `media` tratan estos kinds
 * como inexistentes.
 */
@ApiTags('documents')
@UseGuards(AccessTokenGuard)
@Controller('organizations/:organization_id/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar documentos',
    description: 'Documentos `ready` del cliente, mas recientes primero, con filtros por categoria, estado de clasificacion, restaurante, tipo, periodo (solapamiento) y texto (`q`: titulo, proveedor o nombre de archivo), y paginacion. Cada item incluye el asset embebido con su `url` presignada.' + ROLE_NOTE,
  })
  @ApiParam(ORG)
  @ApiResponse({ status: 200, type: DocumentListDto, description: 'Pagina de documentos.', ...json({ items: [DOC_EX], total: 1 }) })
  @E401() @E403() @E404('Cliente') @ApiValidationError('Filtros invalidos (enum, fecha o limites).') @E503()
  listDocuments(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Query() q: ListDocumentsQueryDto) {
    return this.documents.list(ctx.user.id, org, q);
  }

  @Get('quota')
  @ApiOperation({
    summary: 'Cuotas de documentos del cliente',
    description: 'Uso actual frente a los limites por organizacion: documentos vivos (`DOCUMENTS_QUOTA_MAX_DOCUMENTS`, 2000), bytes (`DOCUMENTS_QUOTA_MAX_BYTES`, 2 GiB) y subidas en las ultimas 24 h (`DOCUMENTS_QUOTA_MAX_UPLOADS_PER_DAY`, 200). Al excederse una, `createMediaUpload` con un kind de documento responde 413 (documentos/bytes) o 429 (subidas por dia) con `code: quota_exceeded`. Son agregados de toda la organizacion, sin contenido.' + ROLE_NOTE,
  })
  @ApiParam(ORG)
  @ApiResponse({ status: 200, type: DocumentQuotaDto, description: 'Uso y limites.', ...json({ documents: { used: 120, limit: 2000 }, bytes: { used: 734003200, limit: 2147483648 }, uploads_today: { used: 8, limit: 200 } }) })
  @E401() @E403() @E404('Cliente') @ApiValidationError('Identificador no valido.') @E503()
  getDocumentQuota(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string) {
    return this.documents.getQuota(ctx.user.id, org);
  }

  @Get(':document_id')
  @ApiOperation({ summary: 'Detalle de un documento', description: 'Metadatos, estado de clasificacion e indexado, el asset embebido (`media`) con `url` presignada corta y `usages` (referencias que lo usan, p. ej. el movimiento de finanzas al que sirve de comprobante).' + ROLE_NOTE })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: DocumentDto, description: 'Documento.', ...json({ ...DOC_EX, usage_count: 1, usages: [{ owner_type: 'finance_entry', owner_id: '3c2d1e0f-9a8b-4c7d-8e6f-5a4b3c2d1e0f' }] }) })
  @E401() @E403() @E404() @ApiValidationError('Identificador no valido.') @E503()
  getDocument(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('document_id', uuid()) id: string) {
    return this.documents.get(ctx.user.id, org, id);
  }

  @Patch(':document_id')
  @ApiOperation({
    summary: 'Corregir los metadatos de un documento',
    description: 'Cambios parciales (`null` borra el valor). Cualquier campo marca el documento como editado por el usuario (`classified_by=user`: la IA ya no lo sobrescribe); si estaba indexado, queda `sync_pending` para que el agente sincronice los metadatos de sus fragmentos (sin recalcular embeddings). No cambia el estado, salvo `failed` -> `needs_review` cuando se da `category`. No se puede editar un documento borrado.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: DocumentDto, description: 'Documento actualizado.', ...json({ ...DOC_EX, classified_by: 'user', index_status: 'sync_pending', vendor: 'Su Karne' }) })
  @E401() @E403('Solo owner o admin pueden asignar esta categoria') @E404() @ApiError(409, 'El documento fue borrado.', 'El documento fue borrado')
  @ApiValidationError('Campos invalidos, `period_to` anterior a `period_from` o restaurante ajeno al cliente.')
  updateDocument(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('document_id', uuid()) id: string, @Body() dto: UpdateDocumentDto) {
    return this.documents.update(ctx.user.id, org, id, dto);
  }

  @Post(':document_id/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirmar la clasificacion de un documento',
    description: 'Aplica las ediciones opcionales del cuerpo y fija `classification_status=confirmed` (con `confirmed_by`/`confirmed_at`). Permitido desde `classified`, `needs_review` o `failed` (en `failed` el cuerpo debe traer `category`). Idempotente si ya estaba confirmado. Desde `pending` responde 409. Un documento nunca se confirma solo: lo hace una persona.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: DocumentDto, description: 'Documento confirmado.', ...json({ ...DOC_EX, classification_status: 'confirmed', confirmed_by: '5b6f1c2d-3e4a-4f5b-8c9d-0e1f2a3b4c5d', confirmed_at: '2026-12-06T18:05:00.000Z' }) })
  @E401() @E403('Tu rol no puede editar este documento') @E404() @ApiError(409, 'El documento sigue en cola de clasificacion o fue borrado.', 'Aun se esta clasificando')
  @ApiValidationError('Falta `category` (documento `failed`, o sin categoria) o campos invalidos.')
  confirmDocument(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('document_id', uuid()) id: string, @Body() dto: ConfirmDocumentDto) {
    return this.documents.confirm(ctx.user.id, org, id, dto);
  }

  @Post(':document_id/reclassify')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Reclasificar un documento',
    description: 'Vuelve el documento a `pending` y lo reencola para el agente (reinicia intentos, borra el error y la confirmacion; conserva los metadatos actuales como pistas). Responde 409 si ya esta `pending` o si esta borrado.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: DocumentDto, description: 'Documento en cola.', ...json({ ...DOC_EX, classification_status: 'pending', classified_by: null, classification_confidence: 0.93 }) })
  @E401() @E403('Tu rol no puede editar este documento') @E404() @ApiError(409, 'Ya esta en cola de clasificacion o fue borrado.', 'El documento ya esta en cola de clasificacion')
  @ApiValidationError('Identificador no valido.')
  reclassifyDocument(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('document_id', uuid()) id: string) {
    return this.documents.reclassify(ctx.user.id, org, id);
  }

  @Delete(':document_id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Borrar un documento',
    description: 'Borrado logico: deja de listarse y de ser buscable de inmediato (se encola el borrado de sus fragmentos en el agente) y su objeto se purga a los `DOCUMENTS_DELETED_RETENTION_DAYS` dias (30 por defecto), cuando el agente confirmo el borrado de los fragmentos. Si otro modulo lo referencia (`usage_count` > 0) responde 409. `approver`/`proposer` solo borran los suyos con categoria no sensible.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 204, description: 'Documento borrado.' })
  @E401() @E403('Tu rol no puede borrar este documento') @E404() @ApiValidationError('Identificador no valido.')
  @ApiError(409, 'El documento esta en uso.', 'El documento esta en uso (1 referencia); quitalo de ahi antes de borrarlo')
  async deleteDocument(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('document_id', uuid()) id: string): Promise<void> {
    await this.documents.remove(ctx.user.id, org, id);
  }

  @Get(':document_id/url')
  @ApiOperation({
    summary: 'URL de descarga de un documento',
    description: 'URL presignada GET con TTL corto (`MEDIA_PRESIGN_TTL_SECONDS`) y `Content-Disposition: attachment` con el nombre original saneado. La descarga queda en el log de auditoria.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: MediaUrlDto, description: 'URL de descarga.', ...json({ url: MEDIA_EX.url, expires_in: 300 }) })
  @E401() @E403() @E404() @ApiValidationError('Identificador no valido.') @E503()
  getDocumentUrl(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('document_id', uuid()) id: string) {
    return this.documents.getUrl(ctx.user.id, org, id);
  }
}
