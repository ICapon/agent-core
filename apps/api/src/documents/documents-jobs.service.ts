import { ConflictException, Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { DOCUMENT_KINDS, Document, MediaAsset, Organization, SENSITIVE_CATEGORIES } from '../database/entities';
import { MediaService } from '../media/media.service';
import {
  ClaimDocumentJobsDto, GetInternalDocumentQueryDto, InternalDocumentDto, InternalDocumentListDto, ListInternalDocumentsQueryDto, DocumentJobDto, DocumentJobListDto, InternalDocumentDownloadDto, JOB_TYPES, type JobType, UpdateInternalDocumentClassificationDto,
  UpdateInternalDocumentIndexDto,
} from './documents.dto';

type ConflictCode = 'claim_mismatch' | 'document_edited' | 'document_deleted';
const conflict = (code: ConflictCode, message: string) => new ConflictException({ message, code });

const BACKOFF_BASE_SECONDS = 30;
const BACKOFF_CAP_SECONDS = 3600;

/**
 * Cola de jobs de documentos (KAN-318, modelo pull): el agente reclama trabajo cross-tenant con `FOR UPDATE SKIP LOCKED` y
 * reporta resultados por tenant. Los jobs son filas de `documents` con estado; no hay llamadas App API -> agente.
 * Los 409 llevan como `detail` un token estable (`claim_mismatch`, `document_edited`, `document_deleted`) que el agente evalua.
 */
@Injectable()
export class DocumentsJobsService {
  private readonly logger = new Logger(DocumentsJobsService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly media: MediaService,
  ) {}

  /**
   * Reclama hasta `limit` jobs. Prioridad por documento: delete_index > classify > sync_metadata. Ademas del contrato, un
   * documento `classified`/`needs_review` sin indexar cuyo claim vencio (el agente murio entre clasificar e indexar) se
   * reentrega como `classify` para no quedar sin indexar.
   */
  async claim(dto: ClaimDocumentJobsDto): Promise<DocumentJobListDto> {
    const limit = dto.limit ?? 3;
    const types: JobType[] = dto.job_types?.length ? dto.job_types : [...JOB_TYPES];
    const { jobLeaseSeconds: lease, jobMaxAttempts: max } = this.config.documents;
    // un solo UPDATE ... FROM (SELECT ... FOR UPDATE SKIP LOCKED): seguro con varias instancias
    const raw: unknown = await this.ds.query(
      `WITH cand AS (
         SELECT d2.media_asset_id,
           CASE
             WHEN 'delete_index' = ANY($1) AND d2.index_status = 'purge_pending' THEN 'delete_index'
             WHEN 'classify' = ANY($1) AND m.status = 'ready' AND (
                  (d2.classification_status = 'pending' AND (d2.job_next_attempt_at IS NULL OR d2.job_next_attempt_at <= now()))
               OR (d2.classification_status IN ('classified','needs_review','confirmed') AND d2.index_status = 'none' AND d2.job_claim_id IS NOT NULL AND d2.job_attempts <= $4)
             ) THEN 'classify'
             WHEN 'sync_metadata' = ANY($1) AND m.status = 'ready' AND d2.index_status = 'sync_pending' THEN 'sync_metadata'
           END AS job_type
         FROM documents d2 JOIN media_assets m ON m.id = d2.media_asset_id
         WHERE (d2.job_locked_until IS NULL OR d2.job_locked_until < now())
           AND (
             ('delete_index' = ANY($1) AND d2.index_status = 'purge_pending')
             OR ('classify' = ANY($1) AND m.status = 'ready' AND (
                  (d2.classification_status = 'pending' AND (d2.job_next_attempt_at IS NULL OR d2.job_next_attempt_at <= now()))
               OR (d2.classification_status IN ('classified','needs_review','confirmed') AND d2.index_status = 'none' AND d2.job_claim_id IS NOT NULL AND d2.job_attempts <= $4)))
             OR ('sync_metadata' = ANY($1) AND m.status = 'ready' AND d2.index_status = 'sync_pending')
           )
         ORDER BY d2.created_at LIMIT $2
         FOR UPDATE OF d2 SKIP LOCKED
       )
       UPDATE documents d SET job_claim_id = gen_random_uuid(), job_locked_until = now() + make_interval(secs => $3),
         job_claim_type = c.job_type, job_attempts = d.job_attempts + CASE WHEN c.job_type = 'classify' THEN 1 ELSE 0 END, updated_at = now()
       FROM cand c WHERE d.media_asset_id = c.media_asset_id
       RETURNING d.media_asset_id, c.job_type`,
      [types, limit, lease, max],
    );
    // el driver de pg devuelve `[filas, nFilas]` en UPDATE ... RETURNING
    const rows = (Array.isArray(raw) && Array.isArray(raw[0]) ? raw[0] : raw) as Array<{ media_asset_id: string; job_type: JobType }>;
    if (!rows.length) return { items: [] };

    const docs = await this.ds.getRepository(Document).createQueryBuilder('d').innerJoinAndSelect('d.mediaAsset', 'm')
      .where('d.mediaAssetId IN (:...ids)', { ids: rows.map((r) => r.media_asset_id) }).getMany();
    const byId = new Map(docs.map((d) => [d.mediaAssetId, d]));
    const items: DocumentJobDto[] = [];
    for (const r of rows) {
      const d = byId.get(r.media_asset_id);
      if (!d?.mediaAsset) continue;
      // reintentos agotados: failed definitivo en lugar de entregarlo
      if (r.job_type === 'classify' && d.classificationStatus === 'pending' && d.jobAttempts > max) {
        await this.ds.getRepository(Document).update({ mediaAssetId: d.mediaAssetId }, {
          classificationStatus: 'failed', errorCode: 'max_attempts', errorDetail: 'Se agotaron los intentos de clasificacion', jobClaimId: null, jobLockedUntil: null, jobClaimType: null,
        });
        this.logger.warn(JSON.stringify({ event: 'document_job', document_id: d.mediaAssetId, outcome: 'max_attempts' }));
        continue;
      }
      const a = d.mediaAsset;
      items.push({
        job_type: r.job_type, claim_id: d.jobClaimId!, lease_expires_at: d.jobLockedUntil!.toISOString(), attempt: r.job_type === 'classify' ? d.jobAttempts : 1,
        tenant_id: a.organizationId, document_id: a.id, restaurant_id: a.restaurantId, kind: a.kind as DocumentJobDto['kind'], content_type: a.contentType, size_bytes: a.sizeBytes,
        original_filename: a.originalFilename, checksum_sha256: a.checksumSha256, title: d.title, category: d.category, period_from: d.periodFrom, period_to: d.periodTo,
        classification_status: d.classificationStatus,
      });
    }
    this.logger.log(JSON.stringify({ event: 'document_jobs_claimed', worker_id: dto.worker_id ?? null, count: items.length }));
    return { items };
  }

  /** El documento debe pertenecer al tenant de la ruta (404 si no, igual que si no existe). */
  private async find(tenantId: string, documentId: string): Promise<Document & { mediaAsset: MediaAsset }> {
    const d = await this.ds.getRepository(Document).createQueryBuilder('d').innerJoinAndSelect('d.mediaAsset', 'm')
      .where('d.mediaAssetId = :documentId', { documentId }).andWhere('m.organizationId = :tenantId', { tenantId }).andWhere('m.kind IN (:...kinds)', { kinds: DOCUMENT_KINDS }).getOne();
    if (!d?.mediaAsset) throw new NotFoundException('Documento no encontrado');
    return d as Document & { mediaAsset: MediaAsset };
  }

  private toInternal(d: Document & { mediaAsset: MediaAsset }): InternalDocumentDto {
    const a = d.mediaAsset;
    return {
      media_asset_id: a.id, tenant_id: a.organizationId, restaurant_id: a.restaurantId, title: d.title, category: d.category, doc_type: d.docType, period_from: d.periodFrom,
      period_to: d.periodTo, vendor: d.vendor, amount: d.amount, currency: d.currency, classification_status: d.classificationStatus,
      classification_confidence: d.classificationConfidence === null ? null : Number(d.classificationConfidence), extracted_meta: d.extractedMeta, created_by: a.createdBy,
      created_at: a.createdAt.toISOString(),
    };
  }

  /** Lectura para el agente: solo documentos `ready` del tenant. Con `exclude_sensitive` tambien se ocultan los sin categoria (podrian ser sensibles). */
  async getDocument(tenantId: string, documentId: string, q: GetInternalDocumentQueryDto): Promise<InternalDocumentDto> {
    const d = await this.find(tenantId, documentId);
    const hidden = q.exclude_sensitive && (d.category === null || SENSITIVE_CATEGORIES.includes(d.category));
    if (d.mediaAsset.status !== 'ready' || hidden) throw new NotFoundException('Documento no encontrado');
    return this.toInternal(d);
  }

  async listDocuments(tenantId: string, q: ListInternalDocumentsQueryDto): Promise<InternalDocumentListDto> {
    if (!(await this.ds.getRepository(Organization).exists({ where: { id: tenantId } }))) throw new NotFoundException('Tenant no encontrado');
    const qb = this.ds.getRepository(Document).createQueryBuilder('d').innerJoinAndSelect('d.mediaAsset', 'm')
      .where('m.organizationId = :tenantId', { tenantId }).andWhere('m.kind IN (:...kinds)', { kinds: DOCUMENT_KINDS }).andWhere(`m.status = 'ready'`);
    if (q.exclude_sensitive) qb.andWhere('d.category IS NOT NULL AND d.category NOT IN (:...sensitive)', { sensitive: SENSITIVE_CATEGORIES });
    if (q.category) qb.andWhere('d.category = :category', { category: q.category });
    if (q.status) qb.andWhere('d.classificationStatus = :status', { status: q.status });
    if (q.restaurant_id) qb.andWhere('m.restaurantId = :rid', { rid: q.restaurant_id });
    if (q.period_from) qb.andWhere('COALESCE(d.periodTo, d.periodFrom) >= :pf', { pf: q.period_from });
    if (q.period_to) qb.andWhere('COALESCE(d.periodFrom, d.periodTo) <= :pt', { pt: q.period_to });
    const [rows, total] = await qb.orderBy('d.createdAt', 'DESC').addOrderBy('d.mediaAssetId', 'ASC').take(q.limit ?? 50).skip(q.offset ?? 0).getManyAndCount();
    return { items: rows.map((r) => this.toInternal(r as Document & { mediaAsset: MediaAsset })), total };
  }

  async getDownload(tenantId: string, documentId: string): Promise<InternalDocumentDownloadDto> {
    const { mediaAsset: a } = await this.find(tenantId, documentId);
    if (a.status === 'deleted') throw new NotFoundException('Documento no encontrado');
    if (a.status !== 'ready') throw new ConflictException('El documento aun no esta listo');
    const ttl = this.config.documents.internalPresignTtlSeconds;
    return { url: await this.media.presignDownload(a, ttl), expires_in: ttl, content_type: a.contentType, size_bytes: a.sizeBytes, checksum_sha256: a.checksumSha256, original_filename: a.originalFilename };
  }

  private release = { jobClaimId: null, jobLockedUntil: null, jobClaimType: null } as const;

  private assertClaim(d: Document, claimId: string): void {
    if (!d.jobClaimId || d.jobClaimId !== claimId || !d.jobLockedUntil || d.jobLockedUntil.getTime() <= Date.now()) throw conflict('claim_mismatch', 'El claim ya no es el vigente');
  }

  async updateClassification(tenantId: string, documentId: string, dto: UpdateInternalDocumentClassificationDto): Promise<void> {
    const d = await this.find(tenantId, documentId);
    const repo = this.ds.getRepository(Document);
    if (d.mediaAsset.status === 'deleted') throw conflict('document_deleted', 'El documento fue borrado');
    this.assertClaim(d, dto.claim_id);
    // los datos del usuario ganan: se libera el claim y el agente abandona
    if (d.classifiedBy === 'user' || d.classificationStatus === 'confirmed') {
      // Si aun estaba `pending` el documento sale de la cola (`needs_review`) y se CONSERVA el claim para que el agente
      // indexe y confirme con PATCH /index; sin esto el job se reentrega indefinidamente hasta `max_attempts`.
      await repo.update({ mediaAssetId: documentId }, d.classificationStatus === 'pending' ? { classificationStatus: 'needs_review' as const } : { ...this.release });
      throw conflict('document_edited', 'El usuario edito o confirmo el documento; sus datos prevalecen');
    }
    const from = dto.period_from !== undefined ? dto.period_from : d.periodFrom;
    const to = dto.period_to !== undefined ? dto.period_to : d.periodTo;
    if (from && to && to < from) throw new UnprocessableEntityException('period_to no puede ser anterior a period_from');

    if (dto.classification_status === 'failed') {
      if (!dto.error_code) throw new UnprocessableEntityException('error_code es obligatorio con classification_status=failed');
      const fail = { errorCode: dto.error_code, errorDetail: dto.error_detail ?? null, ...this.release };
      if (dto.retryable && dto.retry_after_seconds) {
        // aplazamiento (p. ej. tope diario): fecha fija y SIN consumir intento (se devuelve el que sumo el claim)
        await repo.update({ mediaAssetId: documentId }, {
          ...fail, classificationStatus: 'pending', jobNextAttemptAt: new Date(Date.now() + dto.retry_after_seconds * 1000), jobAttempts: Math.max(d.jobAttempts - 1, 0),
        });
      } else if (dto.retryable && d.jobAttempts < this.config.documents.jobMaxAttempts) {
        const seconds = Math.min(BACKOFF_BASE_SECONDS * 2 ** Math.max(d.jobAttempts - 1, 0), BACKOFF_CAP_SECONDS);
        await repo.update({ mediaAssetId: documentId }, { ...fail, classificationStatus: 'pending', jobNextAttemptAt: new Date(Date.now() + seconds * 1000) });
      } else {
        await repo.update({ mediaAssetId: documentId }, { ...fail, classificationStatus: 'failed', jobNextAttemptAt: null });
      }
      this.logger.log(JSON.stringify({ event: 'document_classification', document_id: documentId, outcome: 'failed', error_code: dto.error_code, retryable: !!dto.retryable, deferred: !!dto.retry_after_seconds }));
      return;
    }

    const patch: Record<string, unknown> = {
      classificationStatus: dto.classification_status, classifiedBy: 'ai', errorCode: null, errorDetail: null, jobNextAttemptAt: null,
    };
    const map: Array<[keyof UpdateInternalDocumentClassificationDto, string]> = [
      ['category', 'category'], ['doc_type', 'docType'], ['title', 'title'], ['period_from', 'periodFrom'], ['period_to', 'periodTo'], ['vendor', 'vendor'], ['amount', 'amount'],
      ['currency', 'currency'], ['classification_confidence', 'classificationConfidence'], ['extracted_meta', 'extractedMeta'],
    ];
    for (const [k, col] of map) if (dto[k] !== undefined) patch[col] = dto[k];
    // no libera el claim: el agente aun indexa y lo libera con PATCH /index
    await repo.update({ mediaAssetId: documentId }, patch);
    this.logger.log(JSON.stringify({ event: 'document_classification', document_id: documentId, outcome: dto.classification_status }));
  }

  async updateIndex(tenantId: string, documentId: string, dto: UpdateInternalDocumentIndexDto): Promise<void> {
    const d = await this.find(tenantId, documentId);
    const repo = this.ds.getRepository(Document);
    this.assertClaim(d, dto.claim_id);
    if (dto.index_status === 'failed') return this.indexFailed(d, dto);
    if (dto.index_status === 'purged') {
      await repo.update({ mediaAssetId: documentId }, { indexStatus: 'purged', chunkCount: 0, ...this.release });
      return;
    }
    if (dto.chunk_count === undefined) throw new UnprocessableEntityException('chunk_count es obligatorio con index_status=indexed');
    if (d.mediaAsset.status === 'deleted') throw conflict('document_deleted', 'El documento fue borrado');
    // el usuario edito mientras el agente clasificaba/indexaba: se conserva `sync_pending` y se reentrega como sync_metadata
    const stillDirty = d.jobClaimType === 'classify' && d.indexStatus === 'sync_pending';
    await repo.update({ mediaAssetId: documentId }, {
      indexStatus: stillDirty ? 'sync_pending' : 'indexed', chunkCount: dto.chunk_count, indexedAt: new Date(), ...this.release,
    });
  }

  /**
   * Fallo de indexado: NO toca la clasificacion ya guardada. Con `retryable` y mientras queden intentos el documento se
   * reentrega (como job `classify` con `classification_status` distinto de `pending`: el worker solo reindexa, sin LLM) tras un
   * backoff (se vence el lease); si no, se libera el claim y queda `error_code=indexing_failed`.
   */
  private async indexFailed(d: Document, dto: UpdateInternalDocumentIndexDto): Promise<void> {
    const repo = this.ds.getRepository(Document);
    const base = { errorCode: dto.error_code ?? 'indexing_failed', errorDetail: dto.error_detail ?? null } as const;
    const redeliverable = d.indexStatus === 'none' && d.jobClaimType === 'classify';
    if (dto.retryable && dto.retry_after_seconds && redeliverable) {
      // aplazamiento sin consumir intento (el claim sumo uno): se reentrega al vencer el lease
      await repo.update({ mediaAssetId: d.mediaAssetId }, { ...base, jobLockedUntil: new Date(Date.now() + dto.retry_after_seconds * 1000), jobAttempts: Math.max(d.jobAttempts - 1, 0) });
    } else if (dto.retryable && d.jobAttempts < this.config.documents.jobMaxAttempts && redeliverable) {
      const seconds = Math.min(BACKOFF_BASE_SECONDS * 2 ** Math.max(d.jobAttempts - 1, 0), BACKOFF_CAP_SECONDS);
      await repo.update({ mediaAssetId: d.mediaAssetId }, { ...base, jobLockedUntil: new Date(Date.now() + seconds * 1000) });
    } else {
      await repo.update({ mediaAssetId: d.mediaAssetId }, { ...base, ...this.release });
    }
    this.logger.log(JSON.stringify({ event: 'document_index', document_id: d.mediaAssetId, outcome: 'failed', retryable: !!dto.retryable }));
  }
}
