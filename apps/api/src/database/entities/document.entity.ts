import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { jsonbObject, timestamptz } from './columns';
import { MediaAsset } from './media.entity';
import { User } from './tenancy.entity';

/**
 * Documentos (KAN-318): 1:1 sobre `media_assets` (kinds de la familia documento). Organizacion, restaurante, mime, tamano,
 * key, `created_by` y borrado logico se leen de `media_assets`; aqui vive la clasificacion, el indexado y la cola de jobs.
 * `media_asset_id` es el `document_id` publico.
 */
export const DOCUMENT_CATEGORIES = [
  'expense_receipt', 'supplier_invoice', 'sales_report', 'bank_statement', 'payroll',
  'tax_document', 'inventory_sheet', 'contract', 'menu_or_price_list', 'other',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
/** Solo owner/admin las ven, editan o borran. */
export const SENSITIVE_CATEGORIES: readonly DocumentCategory[] = ['payroll', 'bank_statement'];

export const CLASSIFICATION_STATUSES = ['pending', 'classified', 'needs_review', 'confirmed', 'failed'] as const;
export type ClassificationStatus = (typeof CLASSIFICATION_STATUSES)[number];
export const CLASSIFIED_BY = ['ai', 'user'] as const;
export type ClassifiedBy = (typeof CLASSIFIED_BY)[number];
export const INDEX_STATUSES = ['none', 'indexed', 'sync_pending', 'purge_pending', 'purged'] as const;
export type IndexStatus = (typeof INDEX_STATUSES)[number];

export const DOCUMENT_ERROR_CODES = [
  'unsupported_format', 'corrupt_file', 'too_large', 'needs_ocr', 'extraction_failed',
  'classification_failed', 'llm_unavailable', 'indexing_failed', 'max_attempts', 'timeout', 'quota_exceeded',
] as const;
export type DocumentErrorCode = (typeof DOCUMENT_ERROR_CODES)[number];

const list = (v: readonly string[]) => v.map((x) => `'${x}'`).join(',');

@Entity('documents')
@Check('CK_documents_category', `"category" IS NULL OR "category" IN (${list(DOCUMENT_CATEGORIES)})`)
@Check('CK_documents_classification_status', `"classification_status" IN (${list(CLASSIFICATION_STATUSES)})`)
@Check('CK_documents_classified_by', `"classified_by" IS NULL OR "classified_by" IN (${list(CLASSIFIED_BY)})`)
@Check('CK_documents_index_status', `"index_status" IN (${list(INDEX_STATUSES)})`)
@Check('CK_documents_period', `"period_from" IS NULL OR "period_to" IS NULL OR "period_to" >= "period_from"`)
@Index('IDX_documents_status_job', ['classificationStatus', 'jobNextAttemptAt'], { where: `"classification_status" = 'pending'` })
@Index('IDX_documents_index_status', ['indexStatus'], { where: `"index_status" IN ('sync_pending','purge_pending')` })
@Index('IDX_documents_category', ['category'])
export class Document {
  @PrimaryColumn({ type: 'uuid' })
  mediaAssetId!: string;

  /** CASCADE: `purgeDeleted` borra la fila del asset tras la retencion; la proteccion contra borrar en uso la da `media_usages`. */
  @OneToOne(() => MediaAsset, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'media_asset_id', foreignKeyConstraintName: 'FK_documents_media_asset' })
  mediaAsset?: MediaAsset;

  @Column({ type: 'varchar', length: 32, nullable: true })
  category!: DocumentCategory | null;

  /** Etiqueta libre: `factura`, `ticket`, `estado de cuenta`... */
  @Column({ type: 'varchar', length: 80, nullable: true })
  docType!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  title!: string | null;

  @Column({ type: 'date', nullable: true })
  periodFrom!: string | null;

  @Column({ type: 'date', nullable: true })
  periodTo!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  vendor!: string | null;

  /** numeric(14,2) como string (`"1884.00"`), igual que `finance_entries.amount`. */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  amount!: string | null;

  @Column({ type: 'char', length: 3, nullable: true })
  currency!: string | null;

  /** Lo escribe el clasificador (language, reasons, suggested_action, quality_warnings, fields...). */
  @Column(jsonbObject)
  extractedMeta!: Record<string, unknown>;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  classificationStatus!: ClassificationStatus;

  @Column({ type: 'numeric', precision: 4, scale: 3, nullable: true })
  classificationConfidence!: string | null;

  @Column({ type: 'varchar', length: 4, nullable: true })
  classifiedBy!: ClassifiedBy | null;

  @Column({ type: 'uuid', nullable: true })
  confirmedBy!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'confirmed_by', foreignKeyConstraintName: 'FK_documents_confirmed_by' })
  confirmer?: User | null;

  @Column(timestamptz(true))
  confirmedAt!: Date | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  errorCode!: DocumentErrorCode | null;

  /** Mensaje corto, sin contenido del documento. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  errorDetail!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'none' })
  indexStatus!: IndexStatus;

  @Column({ type: 'integer', default: 0 })
  chunkCount!: number;

  @Column(timestamptz(true))
  indexedAt!: Date | null;

  // ---- cola de jobs (modelo pull, ver docs/media-module.md) ----

  @Column({ type: 'integer', default: 0 })
  jobAttempts!: number;

  /** Backoff; NULL = ya. */
  @Column(timestamptz(true))
  jobNextAttemptAt!: Date | null;

  /** Lease del claim vigente. */
  @Column(timestamptz(true))
  jobLockedUntil!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  jobClaimId!: string | null;

  /** Tipo de job del claim vigente (`classify` | `sync_metadata` | `delete_index`); columna interna para resolver el ack de `/index`. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  jobClaimType!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
