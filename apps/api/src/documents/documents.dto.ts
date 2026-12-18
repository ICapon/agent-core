import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsBoolean, IsInt, IsISO8601, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
} from 'class-validator';
import {
  CLASSIFICATION_STATUSES, CLASSIFIED_BY, type ClassificationStatus, type ClassifiedBy, DOCUMENT_CATEGORIES, DOCUMENT_ERROR_CODES, DOCUMENT_KINDS, type DocumentCategory,
  type DocumentErrorCode, type DocumentKind, INDEX_STATUSES, type IndexStatus,
} from '../database/entities';
import { MediaDto } from '../media/media.dto';

const UUID_EX = '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f';
const ORG_EX = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
export const JOB_TYPES = ['classify', 'sync_metadata', 'delete_index'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/** Objeto abierto que escribe el clasificador (agente). Las claves conocidas son todas opcionales. */
export class DocumentExtractedMetaDto {
  @ApiPropertyOptional({ example: 'es' }) language?: string;
  @ApiPropertyOptional({ type: [String], example: ['Contiene folio fiscal y RFC del emisor'] }) reasons?: string[];
  @ApiPropertyOptional({ enum: ['index_only', 'propose_finance_entry', 'manual_review'], example: 'propose_finance_entry', description: 'Sugerencia; nada se ejecuta solo.' }) suggested_action?: string;
  @ApiPropertyOptional({ type: [String], example: ['missing_period'] }) quality_warnings?: string[];
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, example: { folio: 'A-1042', tax_total: '259.31' } }) fields?: Record<string, unknown>;
  @ApiPropertyOptional({ example: 3 }) sections?: number;
  @ApiPropertyOptional({ example: false }) truncated?: boolean;
  @ApiPropertyOptional({ example: false }) ocr_used?: boolean;
  @ApiPropertyOptional({ example: 'claude-sonnet-5-5' }) model?: string;
  @ApiPropertyOptional({ example: '2026-12-06.1' }) prompt_version?: string;
}

/** Un uso del documento (`media_usages`): hoy solo `finance_entry` (comprobante de un movimiento). */
export class DocumentUsageDto {
  @ApiProperty({ example: 'finance_entry', description: 'Tipo de propietario del uso (`media_usages.owner_type`).' }) owner_type!: string;
  @ApiProperty({ format: 'uuid', example: '3c2d1e0f-9a8b-4c7d-8e6f-5a4b3c2d1e0f', description: 'Id del propietario (p. ej. el movimiento de finanzas).' }) owner_id!: string;
}

export class DocumentDto {
  @ApiProperty({ format: 'uuid', example: UUID_EX, description: 'Es el `media_asset_id` (mismo uuid que `media.id` y que la key de S3).' }) media_asset_id!: string;
  @ApiProperty({ format: 'uuid', example: ORG_EX }) organization_id!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) restaurant_id!: string | null;
  @ApiProperty({ enum: DOCUMENT_KINDS, example: 'finance_document' }) kind!: DocumentKind;
  @ApiProperty({ nullable: true, type: String, example: 'Factura Su Karne diciembre', description: 'Si es null la UI usa `media.original_filename`.' }) title!: string | null;
  @ApiProperty({ enum: DOCUMENT_CATEGORIES, nullable: true, example: 'supplier_invoice' }) category!: DocumentCategory | null;
  @ApiProperty({ nullable: true, type: String, example: 'factura', description: 'Etiqueta libre (factura, ticket, estado de cuenta...).' }) doc_type!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-01', description: 'YYYY-MM-DD.' }) period_from!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-31' }) period_to!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'Su Karne SA de CV' }) vendor!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '1884.00', description: 'Decimal como string, igual que `finance_entries.amount`.' }) amount!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'MXN', description: 'ISO 4217.' }) currency!: string | null;
  @ApiProperty({ type: DocumentExtractedMetaDto }) extracted_meta!: DocumentExtractedMetaDto;
  @ApiProperty({ enum: CLASSIFICATION_STATUSES, example: 'classified' }) classification_status!: ClassificationStatus;
  @ApiProperty({ nullable: true, type: Number, example: 0.93, description: '0 a 1.' }) classification_confidence!: number | null;
  @ApiProperty({ enum: CLASSIFIED_BY, nullable: true, example: 'ai' }) classified_by!: ClassifiedBy | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) confirmed_by!: string | null;
  @ApiProperty({ nullable: true, type: String, example: null }) confirmed_at!: string | null;
  @ApiProperty({ enum: DOCUMENT_ERROR_CODES, nullable: true, example: null, description: 'Solo relevante con `classification_status=failed` (o `pending` tras un reintento).' }) error_code!: DocumentErrorCode | null;
  @ApiProperty({ enum: INDEX_STATUSES, example: 'indexed' }) index_status!: IndexStatus;
  @ApiProperty({ example: 0, description: 'Cuantos modulos referencian el documento (`media_usages`); mientras sea > 0 no se puede borrar (409).' }) usage_count!: number;
  @ApiProperty({ type: MediaDto, description: 'Asset embebido: `url` presignada corta, `content_type`, `size_bytes`, `original_filename`.' }) media!: MediaDto;
  @ApiProperty({ example: '2026-12-06T18:00:01.000Z' }) created_at!: string;
  @ApiProperty({ example: '2026-12-06T18:00:40.000Z' }) updated_at!: string;
  @ApiPropertyOptional({ type: [DocumentUsageDto], description: 'Referencias que usan el documento. Solo en `getDocument` (en el listado se omite; usa `usage_count`).', example: [{ owner_type: 'finance_entry', owner_id: '3c2d1e0f-9a8b-4c7d-8e6f-5a4b3c2d1e0f' }] }) usages?: DocumentUsageDto[];
}

export class QuotaUsageDto {
  @ApiProperty({ example: 120 }) used!: number;
  @ApiProperty({ example: 2000 }) limit!: number;
}

export class DocumentQuotaDto {
  @ApiProperty({ type: QuotaUsageDto, description: 'Documentos vivos (`ready` o `pending`). Limite `DOCUMENTS_QUOTA_MAX_DOCUMENTS`.' }) documents!: QuotaUsageDto;
  @ApiProperty({ type: QuotaUsageDto, description: 'Bytes de esos documentos. Limite `DOCUMENTS_QUOTA_MAX_BYTES`.' }) bytes!: QuotaUsageDto;
  @ApiProperty({ type: QuotaUsageDto, description: 'Subidas iniciadas en las ultimas 24 h. Limite `DOCUMENTS_QUOTA_MAX_UPLOADS_PER_DAY`.' }) uploads_today!: QuotaUsageDto;
}

export class DocumentListDto {
  @ApiProperty({ type: [DocumentDto] }) items!: DocumentDto[];
  @ApiProperty({ example: 12, description: 'Total que cumple el filtro (sin paginar).' }) total!: number;
}

export class ListDocumentsQueryDto {
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES }) @IsOptional() @IsIn(DOCUMENT_CATEGORIES) category?: DocumentCategory;
  @ApiPropertyOptional({ enum: CLASSIFICATION_STATUSES }) @IsOptional() @IsIn(CLASSIFICATION_STATUSES) classification_status?: ClassificationStatus;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() restaurant_id?: string;
  @ApiPropertyOptional({ enum: DOCUMENT_KINDS }) @IsOptional() @IsIn(DOCUMENT_KINDS) kind?: DocumentKind;
  @ApiPropertyOptional({ example: '2026-12-01', description: 'El periodo del documento se solapa con [period_from, period_to]; los documentos sin periodo no coinciden.' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_from?: string;
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_to?: string;
  @ApiPropertyOptional({ example: 'karne', maxLength: 100, description: 'Busqueda (ILIKE) en titulo, proveedor y nombre de archivo.' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @ApiPropertyOptional({ default: 0, minimum: 0 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}

/** Todos opcionales; `null` borra el valor. Cualquier campo presente marca el documento como editado por el usuario (`classified_by=user`). */
export class UpdateDocumentDto {
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 200, example: 'Factura Su Karne diciembre' }) @IsOptional() @IsString() @MaxLength(200) title?: string | null;
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES, nullable: true, example: 'supplier_invoice', description: 'Asignar `payroll`/`bank_statement` solo lo pueden owner/admin (403).' }) @IsOptional() @IsIn(DOCUMENT_CATEGORIES) category?: DocumentCategory | null;
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 80, example: 'factura' }) @IsOptional() @IsString() @MaxLength(80) doc_type?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: '2026-12-01' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_from?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: '2026-12-31', description: 'No puede ser anterior a `period_from`.' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_to?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 200, example: 'Su Karne SA de CV' }) @IsOptional() @IsString() @MaxLength(200) vendor?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: '1884.00', description: 'Decimal positivo con hasta 2 decimales.' }) @IsOptional() @Matches(AMOUNT, { message: 'amount debe ser un decimal con hasta 2 decimales' }) amount?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: 'MXN', description: 'ISO 4217 en mayusculas.' }) @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency debe ser un codigo ISO 4217 en mayusculas' }) currency?: string | null;
  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String, description: 'Debe ser de la organizacion; actualiza el restaurante del asset.' }) @IsOptional() @IsUUID() restaurant_id?: string | null;
}

/** Mismos campos que `UpdateDocumentDto`: se aplican y luego se confirma. */
export class ConfirmDocumentDto extends UpdateDocumentDto {}

// ---- /internal -------------------------------------------------------------------------------------------------------

export class ClaimDocumentJobsDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 10, default: 3, example: 3 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) limit?: number;
  @ApiPropertyOptional({ enum: JOB_TYPES, isArray: true, example: ['classify', 'sync_metadata', 'delete_index'], description: 'Por defecto los tres.' }) @IsOptional() @IsArray() @ArrayMaxSize(3) @IsIn(JOB_TYPES, { each: true }) job_types?: JobType[];
  @ApiPropertyOptional({ maxLength: 64, example: 'agent-1', description: 'Solo para logs.' }) @IsOptional() @IsString() @MaxLength(64) worker_id?: string;
}

export class DocumentJobDto {
  @ApiProperty({ enum: JOB_TYPES, example: 'classify' }) job_type!: JobType;
  @ApiProperty({ format: 'uuid', example: '5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f', description: 'Token del claim vigente; se devuelve en cada PATCH.' }) claim_id!: string;
  @ApiProperty({ example: '2026-12-06T18:15:00.000Z' }) lease_expires_at!: string;
  @ApiProperty({ example: 1, description: 'Intentos de clasificacion tras este claim (1..); 1 en los otros tipos de job.' }) attempt!: number;
  @ApiProperty({ format: 'uuid', example: ORG_EX, description: 'Igual a `organization_id`.' }) tenant_id!: string;
  @ApiProperty({ format: 'uuid', example: UUID_EX }) document_id!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) restaurant_id!: string | null;
  @ApiProperty({ enum: DOCUMENT_KINDS, example: 'finance_document' }) kind!: DocumentKind;
  @ApiProperty({ example: 'application/pdf' }) content_type!: string;
  @ApiProperty({ example: 184320 }) size_bytes!: number;
  @ApiProperty({ nullable: true, type: String, example: 'factura-1042.pdf' }) original_filename!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }) checksum_sha256!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'Factura Su Karne diciembre', description: 'Metadatos actuales (para `sync_metadata` y como pista).' }) title!: string | null;
  @ApiProperty({ enum: DOCUMENT_CATEGORIES, nullable: true, example: 'supplier_invoice' }) category!: DocumentCategory | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-01' }) period_from!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-31' }) period_to!: string | null;
  @ApiProperty({ enum: CLASSIFICATION_STATUSES, example: 'pending' }) classification_status!: string;
}

export class DocumentJobListDto {
  @ApiProperty({ type: [DocumentJobDto], description: 'Vacio = nada pendiente.' }) items!: DocumentJobDto[];
}

export class InternalDocumentDownloadDto {
  @ApiProperty({ example: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/.../original.pdf?X-Amz-Signature=...', description: 'GET presignado del original.' }) url!: string;
  @ApiProperty({ example: 900, description: 'Segundos de vigencia (`DOCUMENTS_INTERNAL_PRESIGN_TTL_SECONDS`).' }) expires_in!: number;
  @ApiProperty({ example: 'application/pdf' }) content_type!: string;
  @ApiProperty({ example: 184320 }) size_bytes!: number;
  @ApiProperty({ nullable: true, type: String, example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }) checksum_sha256!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'factura-1042.pdf' }) original_filename!: string | null;
}

export class UpdateInternalDocumentClassificationDto {
  @ApiProperty({ format: 'uuid', example: '5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f' }) @IsUUID() claim_id!: string;
  @ApiProperty({ enum: ['classified', 'needs_review', 'failed'], example: 'classified' }) @IsIn(['classified', 'needs_review', 'failed']) classification_status!: 'classified' | 'needs_review' | 'failed';
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES, nullable: true, example: 'supplier_invoice' }) @IsOptional() @IsIn(DOCUMENT_CATEGORIES) category?: DocumentCategory | null;
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 80, example: 'factura' }) @IsOptional() @IsString() @MaxLength(80) doc_type?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 200, example: 'Factura Su Karne diciembre' }) @IsOptional() @IsString() @MaxLength(200) title?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: '2026-12-01' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_from?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: '2026-12-31' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_to?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 200, example: 'Su Karne SA de CV' }) @IsOptional() @IsString() @MaxLength(200) vendor?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: '1884.00' }) @IsOptional() @Matches(AMOUNT, { message: 'amount debe ser un decimal con hasta 2 decimales' }) amount?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, example: 'MXN' }) @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency debe ser un codigo ISO 4217 en mayusculas' }) currency?: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number, minimum: 0, maximum: 1, example: 0.93 }) @IsOptional() @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(1) classification_confidence?: number | null;
  @ApiPropertyOptional({ type: DocumentExtractedMetaDto, description: 'Se reemplaza completo.', example: { language: 'es', suggested_action: 'propose_finance_entry', reasons: ['Folio y RFC del emisor'], quality_warnings: [] } }) @IsOptional() @IsObject() extracted_meta?: Record<string, unknown>;
  @ApiPropertyOptional({ enum: DOCUMENT_ERROR_CODES, nullable: true, description: 'Obligatorio si `classification_status=failed`.' }) @IsOptional() @IsIn(DOCUMENT_ERROR_CODES) error_code?: DocumentErrorCode | null;
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 300, description: 'Mensaje corto, sin contenido del documento.' }) @IsOptional() @IsString() @MaxLength(300) error_detail?: string | null;
  @ApiPropertyOptional({ default: false, description: 'Solo con `failed`: reintentar con backoff (30 s x 2^(intentos-1), tope 1 h) mientras queden intentos.' }) @IsOptional() @IsBoolean() retryable?: boolean;
  @ApiPropertyOptional({ minimum: 1, maximum: 86400, example: 3600, description: 'Solo con `failed` + `retryable`: aplaza el job esa cantidad de segundos (en lugar del backoff exponencial) y NO cuenta como intento (se devuelve el que sumo el claim), por lo que nunca termina en `max_attempts`. Para limites diarios (`error_code=quota_exceeded`).' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(86400) retry_after_seconds?: number;
}

export class UpdateInternalDocumentIndexDto {
  @ApiProperty({ format: 'uuid', example: '5f0c1e2a-7a3b-4c9d-8e1f-2a3b4c5d6e7f' }) @IsUUID() claim_id!: string;
  @ApiProperty({ enum: ['indexed', 'purged', 'failed'], example: 'indexed', description: '`indexed` tras indexar o tras `sync_metadata`; `purged` tras borrar los chunks; `failed` si el indexado fallo (no toca la clasificacion).' }) @IsIn(['indexed', 'purged', 'failed']) index_status!: 'indexed' | 'purged' | 'failed';
  @ApiPropertyOptional({ minimum: 0, example: 12, description: 'Requerido con `indexed`.' }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) chunk_count?: number;
  @ApiPropertyOptional({ enum: DOCUMENT_ERROR_CODES, default: 'indexing_failed', description: 'Solo con `failed`.' }) @IsOptional() @IsIn(DOCUMENT_ERROR_CODES) error_code?: DocumentErrorCode;
  @ApiPropertyOptional({ maxLength: 300, description: 'Solo con `failed`; mensaje corto sin contenido del documento.' }) @IsOptional() @IsString() @MaxLength(300) error_detail?: string;
  @ApiPropertyOptional({ default: false, description: 'Solo con `failed`: reintentar solo el indexado con backoff mientras queden intentos.' }) @IsOptional() @IsBoolean() retryable?: boolean;
  @ApiPropertyOptional({ minimum: 1, maximum: 86400, example: 3600, description: 'Solo con `failed` + `retryable`: reentrega el indexado tras esa cantidad de segundos (en lugar del backoff) sin contar intento.' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(86400) retry_after_seconds?: number;
}

/** Documento tal como lo lee el agente de IA (`/internal`, solo lectura). */
export class InternalDocumentDto {
  @ApiProperty({ format: 'uuid', example: UUID_EX, description: 'Id del documento (= `document_id`).' }) media_asset_id!: string;
  @ApiProperty({ format: 'uuid', example: ORG_EX, description: 'Igual a `organization_id`.' }) tenant_id!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) restaurant_id!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'Factura Su Karne diciembre' }) title!: string | null;
  @ApiProperty({ enum: DOCUMENT_CATEGORIES, nullable: true, example: 'supplier_invoice' }) category!: DocumentCategory | null;
  @ApiProperty({ nullable: true, type: String, example: 'factura' }) doc_type!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-01' }) period_from!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-31' }) period_to!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'Su Karne SA de CV' }) vendor!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '1884.00', description: 'Decimal como string.' }) amount!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'MXN' }) currency!: string | null;
  @ApiProperty({ enum: CLASSIFICATION_STATUSES, example: 'classified' }) classification_status!: ClassificationStatus;
  @ApiProperty({ nullable: true, type: Number, example: 0.93, description: '0 a 1.' }) classification_confidence!: number | null;
  @ApiProperty({ type: DocumentExtractedMetaDto, example: { language: 'es', suggested_action: 'propose_finance_entry', reasons: ['Folio y RFC del emisor'], quality_warnings: [] } }) extracted_meta!: DocumentExtractedMetaDto;
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Usuario que subio el documento.' }) created_by!: string | null;
  @ApiProperty({ example: '2026-12-06T18:00:01.000Z' }) created_at!: string;
}

export class InternalDocumentListDto {
  @ApiProperty({ type: [InternalDocumentDto] }) items!: InternalDocumentDto[];
  @ApiProperty({ example: 12, description: 'Total que cumple el filtro (sin paginar).' }) total!: number;
}

export class ListInternalDocumentsQueryDto {
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES }) @IsOptional() @IsIn(DOCUMENT_CATEGORIES) category?: DocumentCategory;
  @ApiPropertyOptional({ enum: CLASSIFICATION_STATUSES, description: 'Estado de clasificacion.' }) @IsOptional() @IsIn(CLASSIFICATION_STATUSES) status?: ClassificationStatus;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() restaurant_id?: string;
  @ApiPropertyOptional({ example: '2026-12-01', description: 'El periodo del documento se solapa con [period_from, period_to]; los documentos sin periodo no coinciden.' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_from?: string;
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DATE) @IsISO8601({ strict: true }) period_to?: string;
  @ApiPropertyOptional({ type: Boolean, default: false, example: true, description: 'Si es `true` excluye `payroll`, `bank_statement` y los documentos sin categoria (aun sin revisar: podrian ser sensibles).' }) @IsOptional() @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value)) @IsBoolean() exclude_sensitive?: boolean;
  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @ApiPropertyOptional({ default: 0, minimum: 0 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}

export class GetInternalDocumentQueryDto {
  @ApiPropertyOptional({ type: Boolean, default: false, example: true, description: 'Si es `true` y el documento es sensible o no tiene categoria, responde 404.' }) @IsOptional() @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value)) @IsBoolean() exclude_sensitive?: boolean;
}
