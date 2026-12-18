import {
  ConflictException, HttpException, Logger, ForbiddenException, Inject, Injectable, NotFoundException, PayloadTooLargeException, UnprocessableEntityException, UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { DOCUMENT_KINDS, isDocumentKind, MediaAsset, type MediaKind, type MediaVariant, MediaUsage, Membership, Organization, Restaurant } from '../database/entities';
import { EXT_BY_MIME, familyOfMime, FileRejectedError, inspectBytesFor, inspectFile, MACRO_MIME_RE, MIME_XLS, MIME_XLSX, resolveDeclaredMime, type InspectResult } from './file-inspector';
import { inspectImage, type ImageInfo } from './image-inspector';
import { processImage, type ProcessedImage, UnreadableImageError } from './image-processor';
import { buildMediaKey } from './media-key.builder';
import { CreateMediaUploadDto, ListMediaQueryDto, MediaDto, MediaListDto, MediaUploadDto, MediaUrlDto, UploadMediaDto } from './media.dto';
import { canManageMedia, visibleKinds } from './media.permissions';
import { STORAGE_PORT, type StoragePort } from './storage.port';

export interface UploadedFile { buffer: Buffer; originalname: string; size: number }

/** Keeps only a printable base name (no path, no control chars), max 200 chars. multer hands the name as latin1: re-decode as utf8. */
function cleanFilename(raw: string): string | null {
  const name = Buffer.from(raw, 'latin1').toString('utf8').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return clean || null;
}

type ReadyPatch = Pick<MediaAsset, 'status' | 'sizeBytes' | 'checksumSha256' | 'width' | 'height' | 'variants' | 'uploadedAt'> & { contentType?: string };

/** Excel antiguo y moderno se confunden a menudo (muchos sistemas exportan un .xlsx con extension .xls): se acepta el cruce y se guarda el tipo REAL detectado. */
const isExcelCross = (declared: string, detected: string): boolean => declared !== detected && [MIME_XLS, MIME_XLSX].includes(declared) && [MIME_XLS, MIME_XLSX].includes(detected);

/** Dos documentos con el mismo sha256 en la organizacion (409). */
class DuplicateDocumentError extends Error {
  constructor(readonly existingId: string) {
    super('duplicate document');
  }
}

export const QUOTA_NAMES = ['max_documents', 'max_bytes', 'max_uploads_per_day'] as const;
export type QuotaName = (typeof QUOTA_NAMES)[number];

/** Cuota por organizacion excedida (KAN-324): 429 para el ritmo diario, 413 para capacidad. El filtro conserva `code`, `quota`, `limit` y `used`. */
export class QuotaExceededException extends HttpException {
  constructor(readonly quota: QuotaName, readonly limit: number, readonly used: number) {
    const messages: Record<QuotaName, string> = {
      max_documents: `Alcanzaste el maximo de ${limit} documentos del cliente; borra alguno antes de subir otro`,
      max_bytes: `Alcanzaste el almacenamiento maximo de documentos del cliente (${limit} bytes); borra alguno antes de subir otro`,
      max_uploads_per_day: `Alcanzaste el maximo de ${limit} subidas de documentos en 24 horas; intenta mas tarde`,
    };
    super({ message: messages[quota], code: 'quota_exceeded', quota, limit, used }, quota === 'max_uploads_per_day' ? 429 : 413);
  }
}

export interface DocumentQuotaUsage {
  documents: { used: number; limit: number };
  bytes: { used: number; limit: number };
  uploads_today: { used: number; limit: number };
}

/** Image library (KAN-240): validation, S3 upload and reads. Every query is scoped to the organization. */
@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
  ) {}

  /** Ganchos que corren en la misma transaccion que marca un asset `ready` (p. ej. crear la fila `documents`). */
  private readonly readyHooks: Array<(asset: MediaAsset, em: EntityManager) => Promise<void>> = [];

  registerReadyHook(hook: (asset: MediaAsset, em: EntityManager) => Promise<void>): void {
    this.readyHooks.push(hook);
  }

  private get cfg() {
    return this.config.media;
  }

  /** MIME admitidos por kind: los de documento aceptan ademas las imagenes (tickets fotografiados). */
  private allowedMime(kind: MediaKind): string[] {
    return isDocumentKind(kind) ? [...new Set([...this.config.documents.allowedMime, ...this.cfg.allowedMime])] : this.cfg.allowedMime;
  }

  /** Tamano maximo segun la familia del archivo. */
  private maxBytesFor(mime: string): number {
    return familyOfMime(mime) === 'image' ? this.cfg.maxBytes : this.config.documents.maxBytes;
  }

  /** Log estructurado de documentos: solo ids, kind, tamano y resultado; nunca contenido, nombre de archivo ni datos de usuario. */
  private logDocument(stage: string, row: Pick<MediaAsset, 'id' | 'organizationId' | 'kind' | 'sizeBytes'>, extra: Record<string, unknown> = {}): void {
    if (!isDocumentKind(row.kind)) return;
    this.logger.log(JSON.stringify({ event: 'document_upload', stage, organization_id: row.organizationId, document_id: row.id, kind: row.kind, size_bytes: row.sizeBytes, ...extra }));
  }

  /** Uso actual de la organizacion frente a las cuotas de documentos (documentos y bytes vivos: `ready` o `pending`; subidas: ultimas 24 h). */
  async documentQuotaUsage(orgId: string, em: EntityManager = this.ds.manager): Promise<DocumentQuotaUsage> {
    const [row] = (await em.query(
      `SELECT count(*) FILTER (WHERE status IN ('ready','pending')) AS docs,
              COALESCE(sum(size_bytes) FILTER (WHERE status IN ('ready','pending')), 0) AS bytes,
              count(*) FILTER (WHERE created_at >= now() - interval '24 hours') AS uploads
         FROM media_assets WHERE organization_id = $1 AND kind = ANY($2)`,
      [orgId, [...DOCUMENT_KINDS]],
    )) as Array<{ docs: string; bytes: string; uploads: string }>;
    const q = this.config.documents.quota;
    return {
      documents: { used: Number(row.docs), limit: q.maxDocuments },
      bytes: { used: Number(row.bytes), limit: q.maxBytes },
      uploads_today: { used: Number(row.uploads), limit: q.maxUploadsPerDay },
    };
  }

  /** Lanza `QuotaExceededException` si una subida de `sizeBytes` excede alguna cuota. Comprobacion blanda (sin bloqueo): puede rebasarse por una carrera de subidas simultaneas. */
  private async assertDocumentQuota(orgId: string, sizeBytes: number): Promise<void> {
    const u = await this.documentQuotaUsage(orgId);
    const hit: QuotaName | null = u.uploads_today.used >= u.uploads_today.limit ? 'max_uploads_per_day'
      : u.documents.used >= u.documents.limit ? 'max_documents'
      : u.bytes.used + sizeBytes > u.bytes.limit ? 'max_bytes' : null;
    if (!hit) return;
    const { used, limit } = hit === 'max_uploads_per_day' ? u.uploads_today : hit === 'max_documents' ? u.documents : u.bytes;
    this.logger.warn(JSON.stringify({ event: 'document_quota_exceeded', organization_id: orgId, quota: hit, limit, used }));
    throw new QuotaExceededException(hit, limit, used);
  }

  /** 404 when not a member (does not reveal the client), 403 when the role cannot touch this kind. */
  private async member(userId: string, orgId: string, kind?: MediaKind): Promise<Membership> {
    const m = await this.ds.getRepository(Membership).findOne({ where: { userId, organizationId: orgId } });
    if (!m) throw new NotFoundException('Cliente no encontrado');
    const allowed = kind ? canManageMedia(m.role, kind) : visibleKinds(m.role) === null || visibleKinds(m.role)!.length > 0;
    if (!allowed) throw new ForbiddenException(kind ? 'Tu rol no puede gestionar este tipo de imagen' : 'Tu rol no tiene acceso a las imagenes de este cliente');
    return m;
  }

  async upload(userId: string, orgId: string, file: UploadedFile | undefined, dto: UploadMediaDto): Promise<MediaDto> {
    await this.member(userId, orgId, dto.kind);
    if (isDocumentKind(dto.kind)) throw new UnprocessableEntityException('Usa la subida presignada para documentos');
    if (!file || !file.buffer?.length) throw new UnprocessableEntityException('Falta el archivo (campo multipart `file`)');
    if (file.size > this.cfg.maxBytes) throw new PayloadTooLargeException(`La imagen supera el maximo de ${this.cfg.maxBytes} bytes`);
    const info = inspectImage(file.buffer);
    if (!info || !this.cfg.allowedMime.includes(info.mime)) {
      throw new UnsupportedMediaTypeException(`Formato no permitido; se aceptan: ${this.cfg.allowedMime.join(', ')}`);
    }
    await this.assertRestaurant(orgId, dto.restaurant_id);

    const processed = await this.normalize(file.buffer, info);
    const id = randomUUID();
    const stored = await this.store(orgId, dto.kind, id, info, processed);
    const now = new Date();
    try {
      await this.ds.getRepository(MediaAsset).save({
        id, organizationId: orgId, restaurantId: dto.restaurant_id ?? null, kind: dto.kind, status: 'ready' as const,
        bucket: this.storage.bucket, objectKey: stored.key, contentType: info.mime, sizeBytes: processed.original.buffer.length, checksumSha256: stored.checksum,
        width: processed.original.width, height: processed.original.height, originalFilename: cleanFilename(file.originalname),
        visibility: dto.kind === 'finance_receipt' ? ('private' as const) : (dto.visibility ?? 'private'),
        variants: stored.variants, meta: {}, createdBy: userId, uploadedAt: now, deletedAt: null,
      });
      return await this.toDto(await this.ds.getRepository(MediaAsset).findOneByOrFail({ id }));
    } catch (err) {
      await Promise.all(stored.keys.map((k) => this.storage.delete(k).catch(() => undefined))); // do not leave orphan objects behind
      throw err;
    }
  }

  /** Re-encodes without metadata (EXIF/GPS) and builds the variants; unreadable images are rejected with 415. */
  private async normalize(buffer: Buffer, info: ImageInfo): Promise<ProcessedImage> {
    try {
      return await processImage(buffer, info.mime);
    } catch (err) {
      if (err instanceof UnreadableImageError) throw new UnsupportedMediaTypeException('La imagen esta danada o no se puede leer');
      throw err;
    }
  }

  /** Uploads the normalized original and its variants; on any failure deletes what was already written. */
  private async store(orgId: string, kind: MediaKind, id: string, info: ImageInfo, p: ProcessedImage) {
    const key = buildMediaKey({ env: this.cfg.keyPrefix, organizationId: orgId, kind, assetId: id, ext: info.ext });
    const checksum = createHash('sha256').update(p.original.buffer).digest('hex');
    const keys: string[] = [];
    const variants: Record<string, MediaVariant> = {};
    try {
      await this.storage.put({ key, body: p.original.buffer, contentType: info.mime, checksumSha256: checksum });
      keys.push(key);
      for (const v of p.variants) {
        const vKey = buildMediaKey({ env: this.cfg.keyPrefix, organizationId: orgId, kind, assetId: id, variant: v.name, ext: v.ext });
        await this.storage.put({ key: vKey, body: v.buffer, contentType: v.mime });
        keys.push(vKey);
        variants[v.name] = { key: vKey, w: v.width, h: v.height };
      }
    } catch (err) {
      await Promise.all(keys.map((k) => this.storage.delete(k).catch(() => undefined)));
      throw err;
    }
    return { key, keys, checksum, variants };
  }

  private async assertRestaurant(orgId: string, restaurantId?: string): Promise<void> {
    if (!restaurantId) return;
    const r = await this.ds.getRepository(Restaurant).findOne({ where: { id: restaurantId, organizationId: orgId } });
    if (!r) throw new UnprocessableEntityException('El restaurante no pertenece al cliente');
  }

  /** Direct upload, step 1: creates a `pending` asset and a presigned POST bound to the exact key, type and size. */
  async createUpload(userId: string, orgId: string, dto: CreateMediaUploadDto): Promise<MediaUploadDto> {
    await this.member(userId, orgId, dto.kind);
    const allowed = this.allowedMime(dto.kind);
    // `application/vnd.ms-excel` es ambiguo (Windows lo manda para .csv): se desambigua por extension; el contenido se verifica al completar
    const mime = resolveDeclaredMime(dto.content_type.toLowerCase(), dto.filename) ?? '';
    const ext = EXT_BY_MIME[mime];
    if (MACRO_MIME_RE.test(mime) || !ext || !allowed.includes(mime)) throw new UnsupportedMediaTypeException(`Formato no permitido; se aceptan: ${allowed.join(', ')}`);
    const max = this.maxBytesFor(mime);
    if (dto.size_bytes > max) throw new PayloadTooLargeException(`El archivo supera el maximo de ${max} bytes`);
    if (isDocumentKind(dto.kind) && dto.visibility === 'public') throw new UnprocessableEntityException('Los documentos siempre son privados');
    await this.assertRestaurant(orgId, dto.restaurant_id);
    if (isDocumentKind(dto.kind)) await this.assertDocumentQuota(orgId, dto.size_bytes);

    const id = randomUUID();
    const key = buildMediaKey({ env: this.cfg.keyPrefix, organizationId: orgId, kind: dto.kind, assetId: id, ext });
    const post = await this.storage.presignPost({ key, contentType: mime, minBytes: dto.size_bytes, maxBytes: dto.size_bytes, ttlSeconds: this.cfg.presignTtlSeconds });
    await this.ds.getRepository(MediaAsset).save({
      id, organizationId: orgId, restaurantId: dto.restaurant_id ?? null, kind: dto.kind, status: 'pending' as const, bucket: this.storage.bucket, objectKey: key,
      contentType: mime, sizeBytes: dto.size_bytes, checksumSha256: null, width: null, height: null, originalFilename: cleanFilename(dto.filename),
      visibility: dto.kind === 'finance_receipt' || isDocumentKind(dto.kind) ? ('private' as const) : (dto.visibility ?? 'private'), variants: {}, meta: {}, createdBy: userId, uploadedAt: null, deletedAt: null,
    });
    this.logDocument('created', { id, organizationId: orgId, kind: dto.kind, sizeBytes: dto.size_bytes }, { content_type: mime });
    return { asset_id: id, url: post.url, fields: post.fields, expires_in: this.cfg.presignTtlSeconds };
  }

  /** Direct upload, step 2: checks the object that landed in S3 (size, magic bytes, dimensions) and marks the asset `ready` or `failed`. */
  async completeUpload(userId: string, orgId: string, id: string): Promise<MediaDto> {
    const repo = this.ds.getRepository(MediaAsset);
    const row = await repo.findOne({ where: { id, organizationId: orgId } });
    const m = await this.member(userId, orgId);
    if (!row || !canManageMedia(m.role, row.kind)) throw new NotFoundException('Imagen no encontrada');
    if (row.status === 'ready') return this.toDto(row); // idempotent
    if (row.status !== 'pending') throw new ConflictException('La subida expiro o fallo; crea una nueva');

    const head = await this.storage.head(row.objectKey);
    if (!head) throw new ConflictException('El archivo aun no se ha subido a S3');
    const fail = async (err: Error): Promise<never> => {
      await repo.update({ id }, { status: 'failed' });
      await this.storage.delete(row.objectKey).catch(() => undefined);
      this.logDocument('rejected', row, { reason: err instanceof FileRejectedError ? err.code : err instanceof HttpException ? err.getStatus() : err.name });
      throw err;
    };
    if (head.sizeBytes > this.maxBytesFor(row.contentType) || head.sizeBytes !== row.sizeBytes) {
      return fail(new UnprocessableEntityException('El tamano del archivo subido no coincide con el declarado'));
    }
    const storage = this.storage;
    let info: InspectResult;
    try {
      info = await inspectFile(row.kind, {
        head: await storage.getRange(row.objectKey, inspectBytesFor(row.kind)),
        sizeBytes: head.sizeBytes,
        declaredMime: row.contentType,
        readRange: (start, end) => storage.getRangeAt(row.objectKey, start, end),
      }, { maxUncompressedBytes: this.config.documents.maxUncompressedBytes, maxZipEntries: this.config.documents.maxZipEntries });
    } catch (err) {
      if (err instanceof FileRejectedError) return fail(this.rejection(err, row.kind));
      throw err;
    }
    const mimeOk = info.mime === row.contentType || (isDocumentKind(row.kind) && isExcelCross(row.contentType, info.mime));
    if (!mimeOk || !this.allowedMime(row.kind).includes(info.mime)) {
      return fail(new UnsupportedMediaTypeException('El contenido no coincide con el tipo declarado o no es un formato permitido'));
    }

    let patch: ReadyPatch;
    if (info.family === 'document') {
      // bytes tal cual: solo sha256 del objeto completo (stream, sin cargarlo a memoria)
      patch = { status: 'ready', sizeBytes: head.sizeBytes, checksumSha256: await this.sha256Stream(row.objectKey), width: null, height: null, variants: {}, uploadedAt: new Date(), contentType: info.mime };
    } else {
      // normalize the real object: strip EXIF/GPS (overwrites the original in place); variants only for image kinds
      const imageInfo: ImageInfo = { mime: info.mime as ImageInfo['mime'], ext: info.ext as ImageInfo['ext'], width: info.width!, height: info.height! };
      let processed: ProcessedImage;
      try {
        processed = await this.normalize(await this.storage.get(row.objectKey), imageInfo);
      } catch (err) {
        return fail(err as Error);
      }
      if (isDocumentKind(row.kind)) processed = { ...processed, variants: [] };
      const stored = await this.store(orgId, row.kind, row.id, imageInfo, processed);
      patch = {
        status: 'ready', sizeBytes: processed.original.buffer.length, checksumSha256: stored.checksum, width: processed.original.width, height: processed.original.height,
        variants: stored.variants, uploadedAt: new Date(),
      };
    }
    try {
      await this.markReady(row, patch);
    } catch (err) {
      if (err instanceof DuplicateDocumentError) return fail(new ConflictException(`Este documento ya fue subido (id: ${err.existingId})`));
      throw err;
    }
    this.logDocument('ready', { ...row, sizeBytes: patch.sizeBytes }, { family: info.family, warnings: info.warnings });
    return this.toDto(await repo.findOneByOrFail({ id }));
  }

  /** Marca `ready` en una transaccion: dedupe por sha256 (solo documentos) y ganchos (fila `documents`). */
  private async markReady(row: MediaAsset, patch: ReadyPatch): Promise<void> {
    await this.ds.transaction(async (em) => {
      if (isDocumentKind(row.kind)) {
        await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`doc-dedupe:${row.organizationId}:${patch.checksumSha256}`]);
        const dup = await em.getRepository(MediaAsset).createQueryBuilder('m')
          .where('m.organizationId = :org', { org: row.organizationId }).andWhere('m.checksumSha256 = :sum', { sum: patch.checksumSha256 })
          .andWhere('m.kind IN (:...kinds)', { kinds: DOCUMENT_KINDS }).andWhere(`m.status = 'ready'`).andWhere('m.id <> :id', { id: row.id }).getOne();
        if (dup) throw new DuplicateDocumentError(dup.id);
      }
      await em.getRepository(MediaAsset).update({ id: row.id }, patch);
      const ready = await em.getRepository(MediaAsset).findOneByOrFail({ id: row.id });
      for (const hook of this.readyHooks) await hook(ready, em);
    });
  }

  private async sha256Stream(key: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of await this.storage.getStream(key)) hash.update(chunk);
    return hash.digest('hex');
  }

  /** Traduce el rechazo del inspector a HTTP: unsupported_format/macro_enabled/executable -> 415, el resto -> 422. */
  private rejection(err: FileRejectedError, kind: MediaKind): Error {
    if (err.code === 'unsupported_format' && !isDocumentKind(kind)) return new UnsupportedMediaTypeException('El contenido no coincide con el tipo declarado o no es una imagen permitida');
    return ['unsupported_format', 'macro_enabled', 'executable'].includes(err.code) ? new UnsupportedMediaTypeException(err.message) : new UnprocessableEntityException(err.message);
  }

  /** Cleanup job: `pending` assets older than `pendingExpiryMinutes` become `failed` and their (possibly partial) object is deleted. */
  async expirePending(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - this.cfg.pendingExpiryMinutes * 60_000);
    const repo = this.ds.getRepository(MediaAsset);
    const stale = await repo.createQueryBuilder('m').where(`m.status = 'pending'`).andWhere('m.createdAt < :cutoff', { cutoff }).limit(200).getMany();
    for (const a of stale) {
      await this.storage.delete(a.objectKey).catch(() => undefined);
      await repo.update({ id: a.id, status: 'pending' }, { status: 'failed' });
    }
    return stale.length;
  }

  async list(userId: string, orgId: string, q: ListMediaQueryDto): Promise<MediaListDto> {
    const m = await this.member(userId, orgId);
    const allowedKinds = visibleKinds(m.role);
    if (q.kind && allowedKinds && !allowedKinds.includes(q.kind)) return { items: [], total: 0 };
    const qb = this.ds.getRepository(MediaAsset).createQueryBuilder('m')
      .where('m.organizationId = :orgId', { orgId })
      .andWhere(`m.status = 'ready'`)
      .andWhere('m.kind NOT IN (:...documentKinds)', { documentKinds: DOCUMENT_KINDS }); // los documentos solo salen por /documents
    if (q.kind) qb.andWhere('m.kind = :kind', { kind: q.kind });
    else if (allowedKinds) qb.andWhere('m.kind IN (:...allowedKinds)', { allowedKinds });
    if (q.restaurant_id) qb.andWhere('m.restaurantId = :rid', { rid: q.restaurant_id });
    const [rows, total] = await qb.orderBy('m.createdAt', 'DESC').addOrderBy('m.id', 'ASC').take(q.limit ?? 50).skip(q.offset ?? 0).getManyAndCount();
    const counts = await this.usageCounts(rows.map((r) => r.id));
    return { items: await Promise.all(rows.map((r) => this.toDto(r, counts.get(r.id) ?? 0))), total };
  }

  private async find(userId: string, orgId: string, id: string): Promise<MediaAsset> {
    const m = await this.member(userId, orgId);
    const row = await this.ds.getRepository(MediaAsset).findOne({ where: { id, organizationId: orgId, status: In(['ready']) } });
    // a kind the role cannot see looks the same as a missing one
    if (!row || isDocumentKind(row.kind) || !(visibleKinds(m.role) === null || visibleKinds(m.role)!.includes(row.kind))) throw new NotFoundException('Imagen no encontrada');
    return row;
  }

  async usageCounts(ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.ds.getRepository(MediaUsage).createQueryBuilder('u').select('u.mediaAssetId', 'id').addSelect('count(*)', 'n')
      .where('u.mediaAssetId IN (:...ids)', { ids }).groupBy('u.mediaAssetId').getRawMany<{ id: string; n: string }>();
    return new Map(rows.map((r) => [r.id, Number(r.n)]));
  }

  async get(userId: string, orgId: string, id: string): Promise<MediaDto> {
    const row = await this.find(userId, orgId, id);
    return this.toDto(row, (await this.usageCounts([row.id])).get(row.id) ?? 0);
  }

  async getUrl(userId: string, orgId: string, id: string): Promise<MediaUrlDto> {
    return this.resolveUrl(await this.find(userId, orgId, id));
  }

  /** Soft delete: the row stays (`deleted`) and a purge job removes the object later. */
  async remove(userId: string, orgId: string, id: string): Promise<void> {
    const row = await this.find(userId, orgId, id);
    await this.member(userId, orgId, row.kind);
    const uses = (await this.usageCounts([row.id])).get(row.id) ?? 0;
    if (uses > 0) throw new ConflictException(`La imagen esta en uso (${uses} referencia${uses === 1 ? '' : 's'}); quitala de ahi antes de borrarla`);
    await this.ds.getRepository(MediaAsset).update({ id: row.id }, { status: 'deleted', deletedAt: new Date() });
  }

  async resolveUrl(a: MediaAsset, key = a.objectKey): Promise<MediaUrlDto> {
    if (a.visibility === 'public' && this.cfg.publicBaseUrl) return { url: `${this.cfg.publicBaseUrl}/${key}`, expires_in: null };
    return { url: await this.storage.presignGet(key, this.cfg.presignTtlSeconds), expires_in: this.cfg.presignTtlSeconds };
  }

  /** URL presignada de descarga (`Content-Disposition: attachment` con el nombre original saneado) con un TTL dado. */
  async presignDownload(a: MediaAsset, ttlSeconds: number): Promise<string> {
    const ext = a.objectKey.split('.').pop() ?? 'bin';
    return this.storage.presignGet(a.objectKey, ttlSeconds, a.originalFilename ?? `document.${ext}`);
  }

  async toDto(a: MediaAsset, usageCount = 0): Promise<MediaDto> {
    const { url } = await this.resolveUrl(a);
    const variants: MediaDto['variants'] = {};
    for (const [name, v] of Object.entries(a.variants ?? {})) variants[name] = { ...v, url: (await this.resolveUrl(a, v.key)).url };
    return {
      id: a.id, organization_id: a.organizationId, restaurant_id: a.restaurantId, kind: a.kind, status: a.status, content_type: a.contentType,
      size_bytes: a.sizeBytes, checksum_sha256: a.checksumSha256, width: a.width, height: a.height, original_filename: a.originalFilename,
      visibility: a.visibility, variants, usage_count: usageCount, url, created_at: a.createdAt.toISOString(), uploaded_at: a.uploadedAt?.toISOString() ?? null,
    };
  }

  // ---- marketing publishing (Meta, KAN-257) -------------------------------------------------

  /** Image formats Facebook accepts for a photo post. WebP is not in the list: the originals are kept as uploaded, so only these pass. */
  static readonly PUBLISHABLE_MIME: readonly string[] = ['image/jpeg', 'image/png'];
  /** Facebook rejects photos over ~10 MB; stay under it. */
  static readonly PUBLISHABLE_MAX_BYTES = 8 * 1024 * 1024;

  /** Library images the agent may offer for a post: `marketing_post` kind, `ready`, JPG/PNG, org-wide or of this restaurant. */
  async listPublishable(orgId: string, restaurantId: string, limit = 30): Promise<MediaAsset[]> {
    return this.ds.getRepository(MediaAsset).createQueryBuilder('m')
      .where('m.organizationId = :orgId', { orgId })
      .andWhere(`m.status = 'ready'`)
      .andWhere(`m.kind = 'marketing_post'`)
      .andWhere('m.contentType IN (:...mimes)', { mimes: MediaService.PUBLISHABLE_MIME })
      .andWhere('(m.restaurantId IS NULL OR m.restaurantId = :rid)', { rid: restaurantId })
      .orderBy('m.createdAt', 'DESC').take(limit).getMany();
  }

  /**
   * Original bytes of a publishable image, for the Meta photo upload. 422 when it does not exist, belongs to another
   * organization/restaurant, is not `marketing_post`, is not JPG/PNG or is too big. Bytes never leave the API.
   */
  async readForPublishing(orgId: string, assetId: string, restaurantId: string): Promise<{ bytes: Buffer; contentType: string; filename: string; sizeBytes: number }> {
    const a = await this.ds.getRepository(MediaAsset).findOne({ where: { id: assetId, organizationId: orgId, status: 'ready', kind: 'marketing_post' } });
    if (!a || (a.restaurantId && a.restaurantId !== restaurantId)) throw new UnprocessableEntityException('La imagen no existe o no esta disponible para este restaurante');
    if (!MediaService.PUBLISHABLE_MIME.includes(a.contentType)) throw new UnprocessableEntityException('Facebook solo acepta imagenes JPG o PNG');
    if (a.sizeBytes > MediaService.PUBLISHABLE_MAX_BYTES) throw new UnprocessableEntityException('La imagen pesa mas de 8 MB');
    const bytes = await this.storage.get(a.objectKey);
    return { bytes, contentType: a.contentType, filename: a.originalFilename ?? `${a.id}.${a.contentType === 'image/png' ? 'png' : 'jpg'}`, sizeBytes: a.sizeBytes };
  }

  // ---- usages (called by the modules that reference an image) ---------------------------------

  /** Registers that `ownerType:ownerId` uses the image. Idempotent. The asset must be `ready` and belong to the organization. */
  /** 422 unless the image is `ready`, belongs to the organization and (when given) has the expected kind. Writes nothing. */
  async assertAttachable(orgId: string, assetId: string, opts: { kind?: MediaKind | readonly MediaKind[]; em?: EntityManager } = {}): Promise<void> {
    const asset = await (opts.em ?? this.ds.manager).getRepository(MediaAsset).findOne({ where: { id: assetId, organizationId: orgId, status: 'ready' } });
    if (!asset) throw new UnprocessableEntityException('La imagen no existe o no pertenece al cliente');
    const kinds = opts.kind === undefined ? null : Array.isArray(opts.kind) ? (opts.kind as readonly MediaKind[]) : [opts.kind as MediaKind];
    if (kinds && !kinds.includes(asset.kind)) throw new UnprocessableEntityException(`La imagen debe ser de tipo ${kinds.join(' o ')}`);
  }

  async attachUsage(orgId: string, assetId: string, ownerType: string, ownerId: string, opts: { kind?: MediaKind | readonly MediaKind[]; em?: EntityManager } = {}): Promise<void> {
    await this.assertAttachable(orgId, assetId, opts);
    const em = opts.em ?? this.ds.manager;
    await em.getRepository(MediaUsage).createQueryBuilder().insert().values({ mediaAssetId: assetId, ownerType, ownerId }).orIgnore().execute();
  }

  async detachUsage(assetId: string, ownerType: string, ownerId: string, em: EntityManager = this.ds.manager): Promise<void> {
    await em.getRepository(MediaUsage).delete({ mediaAssetId: assetId, ownerType, ownerId });
  }

  // ---- purge ----------------------------------------------------------------------------------

  /** Deletes every S3 object of an organization (`{env}/{org}/`). Called before the tenant is deleted; never throws (the reconciler retries). */
  async purgeOrganization(orgId: string): Promise<void> {
    if (!this.storage.bucket) return; // storage disabled (no S3_BUCKET)
    try {
      await this.storage.deletePrefix(`${this.cfg.keyPrefix}/${orgId}/`);
    } catch (err) {
      this.logger.warn(`No se pudo purgar el prefijo de ${orgId} en S3; lo reintentara el reconciliador: ${String(err)}`);
    }
  }

  /**
   * Hard-deletes `deleted` assets older than their retention (`MEDIA_DELETED_RETENTION_DAYS` for images,
   * `DOCUMENTS_DELETED_RETENTION_DAYS` for documents): object first, then the row. Documents whose chunks the agent has not
   * yet confirmed deleting (`index_status='purge_pending'`) are skipped.
   */
  async purgeDeleted(now = new Date()): Promise<number> {
    const day = 86_400_000;
    const repo = this.ds.getRepository(MediaAsset);
    const base = () => repo.createQueryBuilder('m').where(`m.status = 'deleted'`).andWhere('m.deletedAt < :cutoff').limit(200);
    const images = await base().andWhere('m.kind NOT IN (:...docs)', { docs: DOCUMENT_KINDS })
      .setParameter('cutoff', new Date(now.getTime() - this.cfg.deletedRetentionDays * day)).getMany();
    const docs = await base().andWhere('m.kind IN (:...docs)', { docs: DOCUMENT_KINDS })
      .andWhere(`NOT EXISTS (SELECT 1 FROM documents d WHERE d.media_asset_id = m.id AND d.index_status = 'purge_pending')`)
      .setParameter('cutoff', new Date(now.getTime() - this.config.documents.deletedRetentionDays * day)).getMany();
    let n = 0;
    for (const a of [...images, ...docs]) {
      try {
        for (const key of [a.objectKey, ...Object.values(a.variants ?? {}).map((v) => v.key)]) await this.storage.delete(key);
        await repo.delete({ id: a.id });
        n++;
        if (isDocumentKind(a.kind)) this.logger.log(JSON.stringify({ event: 'document_purged', organization_id: a.organizationId, document_id: a.id, kind: a.kind }));
      } catch (err) {
        this.logger.warn(`Purga de ${a.id} fallo: ${String(err)}`);
      }
    }
    if (n) this.logger.log(JSON.stringify({ event: 'media_purge', purged: n }));
    return n;
  }

  /** Purges S3 prefixes of organizations that no longer exist (tenant deleted while S3 was unreachable). Returns purged organizations. */
  async reconcileOrphans(): Promise<number> {
    const root = `${this.cfg.keyPrefix}/`;
    const found = (await this.storage.listPrefixes(root)).map((p) => p.slice(root.length, -1)).filter((id) => /^[0-9a-f-]{36}$/.test(id));
    if (!found.length) return 0;
    const alive = new Set((await this.ds.getRepository(Organization).find({ where: { id: In(found) }, select: { id: true } })).map((o) => o.id));
    let n = 0;
    for (const id of found.filter((i) => !alive.has(i))) {
      await this.storage.deletePrefix(`${root}${id}/`);
      n++;
    }
    return n;
  }
}
