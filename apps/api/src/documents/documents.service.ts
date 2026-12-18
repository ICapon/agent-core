import {
  ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, OnModuleInit, UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Brackets, DataSource, EntityManager, SelectQueryBuilder } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { DOCUMENT_KINDS, Document, isDocumentKind, MediaAsset, MediaUsage, Membership, Restaurant, SENSITIVE_CATEGORIES } from '../database/entities';
import type { MediaUrlDto } from '../media/media.dto';
import { MediaService } from '../media/media.service';
import { ConfirmDocumentDto, DocumentDto, DocumentListDto, DocumentQuotaDto, ListDocumentsQueryDto, UpdateDocumentDto } from './documents.dto';
import {
  canAccessDocuments, canAssignCategory, canDeleteDocument, canEditDocument, canViewDocument, seesAllDocuments,
} from './documents.permissions';

type Audit = 'upload' | 'update' | 'confirm' | 'reclassify' | 'download' | 'delete';

/** Escapa `%`, `_` y `\` para un ILIKE literal. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, '\\$&');

/** Documentos (KAN-318): lectura, correccion, confirmacion y borrado. Todo acotado a la organizacion y al rol (D5). */
@Injectable()
export class DocumentsService implements OnModuleInit {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly media: MediaService,
  ) {}

  /** Cada asset de kind documento que queda `ready` crea su fila `documents` (`pending`) en la misma transaccion. */
  onModuleInit(): void {
    this.media.registerReadyHook(async (asset: MediaAsset, em: EntityManager) => {
      if (!isDocumentKind(asset.kind)) return;
      await em.getRepository(Document).createQueryBuilder().insert().values({ mediaAssetId: asset.id }).orIgnore().execute();
      this.audit('upload', asset.id, asset.createdBy);
    });
  }

  /** Log estructurado de auditoria: sin contenido del documento. */
  private audit(action: Audit, documentId: string, userId: string | null): void {
    this.logger.log(JSON.stringify({ event: 'document_audit', action, document_id: documentId, user_id: userId }));
  }

  /** 404 si no es miembro (no revela el cliente), 403 si el rol no accede a documentos. */
  private async member(userId: string, orgId: string): Promise<Membership> {
    const m = await this.ds.getRepository(Membership).findOne({ where: { userId, organizationId: orgId } });
    if (!m) throw new NotFoundException('Cliente no encontrado');
    if (!canAccessDocuments(m.role)) throw new ForbiddenException('Tu rol no tiene acceso a los documentos de este cliente');
    return m;
  }

  private base(orgId: string): SelectQueryBuilder<Document> {
    return this.ds.getRepository(Document).createQueryBuilder('d').innerJoinAndSelect('d.mediaAsset', 'm')
      .where('m.organizationId = :orgId', { orgId }).andWhere('m.kind IN (:...docKinds)', { docKinds: DOCUMENT_KINDS });
  }

  /** Carga un documento visible para el usuario; lo que no puede ver (o esta borrado, salvo `allowDeleted`) se comporta como inexistente. */
  private async load(m: Membership, orgId: string, id: string, allowDeleted = false): Promise<Document & { mediaAsset: MediaAsset }> {
    const d = await this.base(orgId).andWhere('d.mediaAssetId = :id', { id }).andWhere('m.status IN (:...st)', { st: allowDeleted ? ['ready', 'deleted'] : ['ready'] }).getOne();
    if (!d?.mediaAsset || !canViewDocument(m.role, m.userId, { category: d.category, createdBy: d.mediaAsset.createdBy })) throw new NotFoundException('Documento no encontrado');
    return d as Document & { mediaAsset: MediaAsset };
  }

  private async toDto(d: Document & { mediaAsset: MediaAsset }, usage?: number): Promise<DocumentDto> {
    const a = d.mediaAsset;
    const usageCount = usage ?? (await this.media.usageCounts([a.id])).get(a.id) ?? 0;
    return {
      media_asset_id: a.id, organization_id: a.organizationId, restaurant_id: a.restaurantId, kind: a.kind as DocumentDto['kind'], title: d.title, category: d.category,
      doc_type: d.docType, period_from: d.periodFrom, period_to: d.periodTo, vendor: d.vendor, amount: d.amount, currency: d.currency, extracted_meta: d.extractedMeta,
      classification_status: d.classificationStatus, classification_confidence: d.classificationConfidence === null ? null : Number(d.classificationConfidence),
      classified_by: d.classifiedBy, confirmed_by: d.confirmedBy, confirmed_at: d.confirmedAt?.toISOString() ?? null, error_code: d.errorCode, index_status: d.indexStatus,
      usage_count: usageCount, media: await this.media.toDto(a, usageCount), created_at: d.createdAt.toISOString(), updated_at: d.updatedAt.toISOString(),
    };
  }

  private async reload(orgId: string, id: string): Promise<DocumentDto> {
    const d = await this.base(orgId).andWhere('d.mediaAssetId = :id', { id }).getOneOrFail();
    return this.toDto(d as Document & { mediaAsset: MediaAsset });
  }

  async list(userId: string, orgId: string, q: ListDocumentsQueryDto): Promise<DocumentListDto> {
    const m = await this.member(userId, orgId);
    const qb = this.base(orgId).andWhere(`m.status = 'ready'`);
    if (!seesAllDocuments(m.role)) {
      qb.andWhere(new Brackets((w) => {
        w.where('(d.category IS NOT NULL AND d.category NOT IN (:...sensitive))', { sensitive: SENSITIVE_CATEGORIES })
          .orWhere('(d.category IS NULL AND m.createdBy = :uid)', { uid: userId });
      }));
    }
    if (q.category) qb.andWhere('d.category = :category', { category: q.category });
    if (q.classification_status) qb.andWhere('d.classificationStatus = :cs', { cs: q.classification_status });
    if (q.restaurant_id) qb.andWhere('m.restaurantId = :rid', { rid: q.restaurant_id });
    if (q.kind) qb.andWhere('m.kind = :kind', { kind: q.kind });
    // solapamiento del periodo del documento con [period_from, period_to]; sin periodo no coincide
    if (q.period_from) qb.andWhere('COALESCE(d.periodTo, d.periodFrom) >= :pf', { pf: q.period_from });
    if (q.period_to) qb.andWhere('COALESCE(d.periodFrom, d.periodTo) <= :pt', { pt: q.period_to });
    if (q.q) {
      qb.andWhere(new Brackets((w) => {
        w.where(`d.title ILIKE :like ESCAPE '\\'`).orWhere(`d.vendor ILIKE :like ESCAPE '\\'`).orWhere(`m.originalFilename ILIKE :like ESCAPE '\\'`);
      }), { like: `%${likeEscape(q.q)}%` });
    }
    const [rows, total] = await qb.orderBy('d.createdAt', 'DESC').addOrderBy('d.mediaAssetId', 'ASC').take(q.limit ?? 50).skip(q.offset ?? 0).getManyAndCount();
    const counts = await this.media.usageCounts(rows.map((r) => r.mediaAssetId));
    return { items: await Promise.all(rows.map((r) => this.toDto(r as Document & { mediaAsset: MediaAsset }, counts.get(r.mediaAssetId) ?? 0))), total };
  }

  async get(userId: string, orgId: string, id: string): Promise<DocumentDto> {
    const m = await this.member(userId, orgId);
    const dto = await this.toDto(await this.load(m, orgId, id));
    const usages = await this.ds.getRepository(MediaUsage).find({ where: { mediaAssetId: id }, order: { createdAt: 'ASC' } });
    return { ...dto, usages: usages.map((u) => ({ owner_type: u.ownerType, owner_id: u.ownerId })) };
  }

  /** Uso de la organizacion frente a las cuotas de documentos (cualquier rol que acceda a documentos; son solo agregados). */
  async getQuota(userId: string, orgId: string): Promise<DocumentQuotaDto> {
    await this.member(userId, orgId);
    return this.media.documentQuotaUsage(orgId);
  }

  async getUrl(userId: string, orgId: string, id: string): Promise<MediaUrlDto> {
    const m = await this.member(userId, orgId);
    const d = await this.load(m, orgId, id);
    this.audit('download', id, userId);
    const ttl = this.config.media.presignTtlSeconds;
    return { url: await this.media.presignDownload(d.mediaAsset, ttl), expires_in: ttl };
  }

  /** Aplica las ediciones del usuario; devuelve `true` si hubo algun cambio de contenido. Valida permisos, periodo y restaurante. */
  private async applyEdits(m: Membership, orgId: string, d: Document & { mediaAsset: MediaAsset }, dto: UpdateDocumentDto, em: EntityManager): Promise<boolean> {
    const patch: Record<string, unknown> = {};
    const map: Array<[keyof UpdateDocumentDto, string]> = [
      ['title', 'title'], ['category', 'category'], ['doc_type', 'docType'], ['period_from', 'periodFrom'], ['period_to', 'periodTo'],
      ['vendor', 'vendor'], ['amount', 'amount'], ['currency', 'currency'],
    ];
    for (const [k, col] of map) if (dto[k] !== undefined) patch[col] = dto[k];
    if (dto.category !== undefined && !canAssignCategory(m.role, dto.category)) throw new ForbiddenException('Solo owner o admin pueden asignar esta categoria');
    const from = (patch.periodFrom !== undefined ? patch.periodFrom : d.periodFrom) as string | null;
    const to = (patch.periodTo !== undefined ? patch.periodTo : d.periodTo) as string | null;
    if (from && to && to < from) throw new UnprocessableEntityException('period_to no puede ser anterior a period_from');
    const hasRestaurant = dto.restaurant_id !== undefined;
    if (dto.restaurant_id) {
      const r = await em.getRepository(Restaurant).findOne({ where: { id: dto.restaurant_id, organizationId: orgId } });
      if (!r) throw new UnprocessableEntityException('El restaurante no pertenece al cliente');
    }
    if (Object.keys(patch).length) await em.getRepository(Document).update({ mediaAssetId: d.mediaAssetId }, patch);
    if (hasRestaurant) await em.getRepository(MediaAsset).update({ id: d.mediaAssetId }, { restaurantId: dto.restaurant_id ?? null });
    return Object.keys(patch).length > 0 || hasRestaurant;
  }

  /** Marca el cambio como del usuario; si ya estaba indexado, sincroniza los metadatos de los chunks (sin re-embeddings). */
  private async markUserEdit(d: Document, em: EntityManager, extra: Record<string, unknown> = {}): Promise<void> {
    await em.getRepository(Document).update({ mediaAssetId: d.mediaAssetId }, {
      classifiedBy: 'user', ...(d.indexStatus === 'indexed' ? { indexStatus: 'sync_pending' as const } : {}), ...extra,
    });
  }

  private async editable(userId: string, orgId: string, id: string) {
    const m = await this.member(userId, orgId);
    const d = await this.load(m, orgId, id, true);
    if (d.mediaAsset.status === 'deleted') throw new ConflictException('El documento fue borrado');
    if (!canEditDocument(m.role, userId, { category: d.category, createdBy: d.mediaAsset.createdBy })) throw new ForbiddenException('Tu rol no puede editar este documento');
    return { m, d };
  }

  async update(userId: string, orgId: string, id: string, dto: UpdateDocumentDto): Promise<DocumentDto> {
    const { m, d } = await this.editable(userId, orgId, id);
    await this.ds.transaction(async (em) => {
      const changed = await this.applyEdits(m, orgId, d, dto, em);
      if (!changed) return;
      // `failed` + categoria dada pasa a `needs_review` (el usuario ya corrigio lo que la IA no pudo)
      const recovers = d.classificationStatus === 'failed' && !!dto.category;
      await this.markUserEdit(d, em, recovers ? { classificationStatus: 'needs_review' as const, errorCode: null, errorDetail: null } : {});
    });
    this.audit('update', id, userId);
    return this.reload(orgId, id);
  }

  async confirm(userId: string, orgId: string, id: string, dto: ConfirmDocumentDto): Promise<DocumentDto> {
    const { m, d } = await this.editable(userId, orgId, id);
    if (d.classificationStatus === 'pending') throw new ConflictException('Aun se esta clasificando');
    if (d.classificationStatus === 'failed' && !dto.category) throw new UnprocessableEntityException('Un documento fallido requiere `category` para confirmarse');
    const category = dto.category !== undefined ? dto.category : d.category;
    if (!category) throw new UnprocessableEntityException('Indica la categoria del documento para confirmarlo');
    await this.ds.transaction(async (em) => {
      const changed = await this.applyEdits(m, orgId, d, dto, em);
      if (changed) await this.markUserEdit(d, em);
      if (d.classificationStatus === 'confirmed') return; // idempotente: conserva quien y cuando confirmo
      await em.getRepository(Document).update({ mediaAssetId: id }, { classificationStatus: 'confirmed', confirmedBy: userId, confirmedAt: new Date(), errorCode: null, errorDetail: null });
    });
    this.audit('confirm', id, userId);
    return this.reload(orgId, id);
  }

  async reclassify(userId: string, orgId: string, id: string): Promise<DocumentDto> {
    const { d } = await this.editable(userId, orgId, id);
    if (d.classificationStatus === 'pending') throw new ConflictException('El documento ya esta en cola de clasificacion');
    // conserva los metadatos actuales como pistas; suelta cualquier claim vigente (su PATCH recibira claim_mismatch)
    await this.ds.getRepository(Document).update({ mediaAssetId: id }, {
      classificationStatus: 'pending', jobAttempts: 0, jobNextAttemptAt: null, errorCode: null, errorDetail: null, confirmedBy: null, confirmedAt: null, classifiedBy: null,
      jobClaimId: null, jobLockedUntil: null, jobClaimType: null,
    });
    this.audit('reclassify', id, userId);
    return this.reload(orgId, id);
  }

  /** Soft delete del asset y cola del borrado de chunks (`purge_pending`); el documento deja de ser buscable de inmediato. */
  async remove(userId: string, orgId: string, id: string): Promise<void> {
    const m = await this.member(userId, orgId);
    const d = await this.load(m, orgId, id);
    if (!canDeleteDocument(m.role, userId, { category: d.category, createdBy: d.mediaAsset.createdBy })) throw new ForbiddenException('Tu rol no puede borrar este documento');
    const uses = (await this.media.usageCounts([id])).get(id) ?? 0;
    if (uses > 0) throw new ConflictException(`El documento esta en uso (${uses} referencia${uses === 1 ? '' : 's'}); quitalo de ahi antes de borrarlo`);
    await this.ds.transaction(async (em) => {
      await em.getRepository(MediaAsset).update({ id }, { status: 'deleted', deletedAt: new Date() });
      await em.getRepository(Document).update({ mediaAssetId: id }, {
        ...(d.indexStatus === 'purged' ? {} : { indexStatus: 'purge_pending' as const }), jobClaimId: null, jobLockedUntil: null, jobClaimType: null,
      });
    });
    this.audit('delete', id, userId);
  }
}
