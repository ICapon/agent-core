import { Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { MetaAsset, MetaCommentReply, MetaConnection, MetaPost, Restaurant } from '../../database/entities';
import { MediaService } from '../../media/media.service';
import { CredentialsCipher } from '../credentials-cipher';
import type { ApplyMetaCommentReplyResultDto, ApplyMetaPostResultDto, MarketingImageListDto, MetaCommentListDto, MetaPublishingStatusDto } from './meta-publishing.dto';
import { META_GRAPH_CLIENT, MetaApiError, type MetaGraphClient } from './meta-graph-client';

export const POST_SCOPE = 'pages_manage_posts';
export const READ_SCOPE = 'pages_read_engagement';
export const REPLY_SCOPE = 'pages_manage_engagement';
const NOT_CONNECTED = 'El restaurante no esta conectado a Meta. Conectalo en Integraciones.';
const NO_SCOPE = `Falta el permiso ${POST_SCOPE}: agregalo en la configuracion de Facebook Login for Business y vuelve a conectar Meta.`;
const NO_REPLY_SCOPE = `Falta el permiso ${REPLY_SCOPE}: agregalo en la configuracion de Facebook Login for Business y vuelve a conectar Meta.`;
const NO_PAGE = 'No hay una Pagina de Facebook seleccionada en Integraciones.';

/** Meta sends `2026-12-11T10:00:00+0000`; clients get strict ISO 8601. */
function isoOrNull(raw: string | null): string | null {
  const d = raw ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

type Ready = { conn: MetaConnection; page: MetaAsset } | { reason: string };

/**
 * Publishing to a restaurant's Facebook Page (KAN-257). Only ever called for a proposal a person already approved
 * (agent -> /internal); it never decides what to post. Tokens stay here: the agent gets back status, post id and link.
 */
@Injectable()
export class MetaPublishingService {
  private readonly log = new Logger(MetaPublishingService.name);

  constructor(
    @InjectRepository(Restaurant) private readonly restaurants: Repository<Restaurant>,
    @InjectRepository(MetaConnection) private readonly connections: Repository<MetaConnection>,
    @InjectRepository(MetaAsset) private readonly assets: Repository<MetaAsset>,
    @InjectRepository(MetaPost) private readonly posts: Repository<MetaPost>,
    @InjectRepository(MetaCommentReply) private readonly replies: Repository<MetaCommentReply>,
    @Inject(META_GRAPH_CLIENT) private readonly graph: MetaGraphClient,
    private readonly cipher: CredentialsCipher,
    private readonly audit: AuditService,
    private readonly media: MediaService,
  ) {}

  private async restaurantOf(tenantId: string, restaurantId: string): Promise<Restaurant> {
    const r = await this.restaurants.findOneBy({ id: restaurantId, organizationId: tenantId });
    if (!r) throw new NotFoundException('Restaurante no encontrado');
    return r;
  }

  private async ready(restaurantId: string, scope: string = POST_SCOPE): Promise<Ready> {
    const conn = await this.connections.findOneBy({ restaurantId });
    if (!conn || conn.status !== 'connected') return { reason: NOT_CONNECTED };
    if (!conn.grantedScopes.includes(scope)) return { reason: scope === REPLY_SCOPE ? NO_REPLY_SCOPE : NO_SCOPE };
    const page = await this.assets.findOneBy({ connectionId: conn.id, kind: 'page', selected: true });
    if (!page?.tokenEncrypted) return { reason: NO_PAGE };
    return { conn, page };
  }

  /** Comments of a post on the selected Page (read-only, nothing stored). Never returns tokens. */
  async listComments(tenantId: string, restaurantId: string, postId: string, limit: number): Promise<MetaCommentListDto> {
    await this.restaurantOf(tenantId, restaurantId);
    const none = (status: MetaCommentListDto['status'], detail: string): MetaCommentListDto => ({ status, detail, comments: [] });
    const conn = await this.connections.findOneBy({ restaurantId });
    if (!conn || conn.status !== 'connected') return none('unsupported', NOT_CONNECTED);
    if (!conn.grantedScopes.includes(READ_SCOPE)) return none('unsupported', `Falta el permiso ${READ_SCOPE}: agregalo en la configuracion de Facebook Login for Business y vuelve a conectar Meta.`);
    const page = await this.assets.findOneBy({ connectionId: conn.id, kind: 'page', selected: true });
    if (!page?.tokenEncrypted) return none('unsupported', NO_PAGE);
    if (!postId.startsWith(`${page.externalId}_`)) throw new NotFoundException('La publicacion no pertenece a la Pagina del restaurante'); // Facebook post ids are `<page>_<post>`
    const pageToken = this.cipher.decrypt(page.tokenEncrypted, conn.id);
    try {
      const rows = await this.graph.listPostComments(postId, pageToken, limit);
      return {
        status: 'ok', detail: null,
        comments: rows.map((c) => ({ id: c.id, message: c.message, created_time: isoOrNull(c.createdTime), author_name: c.author?.name ?? null, like_count: c.likeCount, reply_count: c.replyCount, permalink_url: c.permalinkUrl })),
      };
    } catch (e) {
      const auth = e instanceof MetaApiError && e.isAuthError;
      this.log.warn(`Meta comments read failed for restaurant ${restaurantId}: ${e instanceof MetaApiError ? `status ${e.status} code ${e.code ?? '-'} ${e.detail ?? ''}` : (e as Error).name}`);
      if (auth) await this.connections.update(conn.id, { status: 'error', lastError: 'La autorizacion de Meta vencio o fue revocada. Vuelve a conectar.' });
      return none('error', auth ? 'Meta rechazo el acceso: la autorizacion vencio o fue revocada. Vuelve a conectar Meta.' : 'Meta no devolvio los comentarios.');
    }
  }

  async status(tenantId: string, restaurantId: string): Promise<MetaPublishingStatusDto> {
    await this.restaurantOf(tenantId, restaurantId);
    const r = await this.ready(restaurantId);
    const rr = await this.ready(restaurantId, REPLY_SCOPE);
    return {
      can_publish: !('reason' in r), page_name: 'reason' in r ? null : r.page.name, reason: 'reason' in r ? r.reason : null,
      can_reply: !('reason' in rr), reply_reason: 'reason' in rr ? rr.reason : null,
    };
  }

  async listImages(tenantId: string, restaurantId: string): Promise<MarketingImageListDto> {
    await this.restaurantOf(tenantId, restaurantId);
    const rows = await this.media.listPublishable(tenantId, restaurantId);
    return { images: rows.map((a) => ({ id: a.id, filename: a.originalFilename, width: a.width, height: a.height, content_type: a.contentType, created_at: a.createdAt.toISOString() })) };
  }

  async publishPost(tenantId: string, restaurantId: string, input: { proposalId: string; message: string; mediaAssetId?: string }): Promise<ApplyMetaPostResultDto> {
    const restaurant = await this.restaurantOf(tenantId, restaurantId);
    const result = (status: ApplyMetaPostResultDto['status'], detail: string | null, post?: MetaPost | null, permalink: string | null = null): ApplyMetaPostResultDto => ({
      status, detail, external_post_id: post?.externalPostId ?? null, permalink_url: permalink,
    });

    const existing = await this.posts.findOneBy({ proposalId: input.proposalId });
    if (existing && existing.restaurantId !== restaurantId) throw new NotFoundException('Restaurante no encontrado'); // proposal id of another restaurant
    const r = await this.ready(restaurantId);
    if ('reason' in r) return result('unsupported', r.reason);
    const { conn, page } = r;
    const pageToken = this.cipher.decrypt(page.tokenEncrypted as Buffer, conn.id);
    const mediaAssetId = input.mediaAssetId ?? existing?.mediaAssetId ?? null;
    if (existing && existing.mediaAssetId !== mediaAssetId && existing.status !== 'failed') return result('error', 'Esta propuesta ya se intento con otra imagen.', existing);

    // Read the image BEFORE claiming the row, so a missing/oversized image never consumes the proposal (nothing attempted -> unsupported).
    let photo: { bytes: Buffer; contentType: string; filename: string } | null = null;
    if (mediaAssetId && existing?.status !== 'published') {
      try {
        photo = await this.media.readForPublishing(tenantId, mediaAssetId, restaurantId);
      } catch (e) {
        if (e instanceof UnprocessableEntityException) return result('unsupported', e.message);
        throw e;
      }
    }

    if (existing?.status === 'published') return this.verify(existing, pageToken, result); // retry of an applied proposal: never post twice
    if (existing?.status === 'pending') {
      return result('error', 'Un intento anterior quedo sin confirmar. Revisa la Pagina de Facebook antes de reintentar para no duplicar el post.', existing);
    }

    let post: MetaPost;
    if (existing) {
      post = existing; // previous attempt failed: retry on the same row
      await this.posts.update(post.id, { status: 'pending', lastError: null, pageId: page.externalId, message: input.message, mediaAssetId });
    } else {
      try {
        post = await this.posts.save(this.posts.create({
          organizationId: tenantId, restaurantId, proposalId: input.proposalId, pageId: page.externalId, message: input.message, mediaAssetId, status: 'pending', externalPostId: null, lastError: null,
        }));
      } catch {
        return result('error', 'Ya hay una publicacion en curso para esta propuesta.'); // lost the unique-proposal race
      }
    }

    let id: string;
    try {
      ({ id } = photo
        ? await this.graph.publishPagePhoto(page.externalId, pageToken, photo, input.message)
        : await this.graph.publishPagePost(page.externalId, pageToken, input.message));
    } catch (e) {
      const auth = e instanceof MetaApiError && e.isAuthError;
      const unknown = e instanceof MetaApiError && e.status === 0; // no response: the post may or may not exist
      const detail = auth
        ? 'Meta rechazo el acceso: la autorizacion vencio o fue revocada. Vuelve a conectar Meta.'
        : unknown ? 'Meta no respondio y no se sabe si el post se publico. Revisa la Pagina antes de reintentar.' : 'Meta no acepto la publicacion.';
      this.log.warn(`Meta publish failed for restaurant ${restaurantId}: ${e instanceof MetaApiError ? `status ${e.status} code ${e.code ?? '-'} ${e.detail ?? ''}` : (e as Error).name}`);
      await this.posts.update(post.id, { status: unknown ? 'pending' : 'failed', lastError: detail });
      if (auth) await this.connections.update(conn.id, { status: 'error', lastError: 'La autorizacion de Meta vencio o fue revocada. Vuelve a conectar.' });
      return result('error', detail, post);
    }

    await this.posts.update(post.id, { status: 'published', externalPostId: id, lastError: null });
    post.externalPostId = id;
    post.status = 'published';
    try {
      await this.audit.record({
        organizationId: restaurant.organizationId, actorKind: 'agent', action: 'meta.post_published', entityType: 'restaurant', entityId: restaurantId,
        payload: { proposal_id: input.proposalId, page_id: page.externalId, post_id: id, ...(mediaAssetId ? { media_asset_id: mediaAssetId } : {}) },
      });
    } catch (e) {
      this.log.error(`audit meta.post_published: ${(e as Error).message}`); // best effort, like the other applied-change audits
    }
    return this.verify(post, pageToken, result);
  }

  /**
   * Replies, as the Page, to a comment. Only for a proposal a person already approved. Idempotent by `proposalId`: a retry of
   * an applied proposal answers from the stored row and never replies twice; an attempt whose outcome is unknown stays `pending`.
   */
  async replyToComment(tenantId: string, restaurantId: string, input: { proposalId: string; commentId: string; message: string }): Promise<ApplyMetaCommentReplyResultDto> {
    const restaurant = await this.restaurantOf(tenantId, restaurantId);
    const result = (status: ApplyMetaCommentReplyResultDto['status'], detail: string | null, row?: MetaCommentReply | null): ApplyMetaCommentReplyResultDto => ({
      status, detail, external_comment_id: row?.externalCommentId ?? null,
    });

    const existing = await this.replies.findOneBy({ proposalId: input.proposalId });
    if (existing && existing.restaurantId !== restaurantId) throw new NotFoundException('Restaurante no encontrado'); // proposal id of another restaurant
    if (existing?.status === 'sent') return result('applied', null, existing); // retry of an applied proposal: never reply twice
    if (existing?.status === 'pending') {
      return result('error', 'Un intento anterior quedo sin confirmar. Revisa el comentario en Facebook antes de reintentar para no duplicar la respuesta.', existing);
    }
    const r = await this.ready(restaurantId, REPLY_SCOPE);
    if ('reason' in r) return result('unsupported', r.reason);
    const { conn, page } = r;
    const pageToken = this.cipher.decrypt(page.tokenEncrypted as Buffer, conn.id);

    let row: MetaCommentReply;
    if (existing) {
      row = existing; // previous attempt failed: retry on the same row
      await this.replies.update(row.id, { status: 'pending', lastError: null, pageId: page.externalId, commentId: input.commentId, message: input.message });
    } else {
      try {
        row = await this.replies.save(this.replies.create({
          organizationId: tenantId, restaurantId, proposalId: input.proposalId, pageId: page.externalId, commentId: input.commentId, message: input.message, status: 'pending', externalCommentId: null, lastError: null,
        }));
      } catch {
        return result('error', 'Ya hay una respuesta en curso para esta propuesta.'); // lost the unique-proposal race
      }
    }

    let id: string;
    try {
      ({ id } = await this.graph.replyToComment(input.commentId, pageToken, input.message));
    } catch (e) {
      const auth = e instanceof MetaApiError && e.isAuthError;
      const unknown = e instanceof MetaApiError && e.status === 0; // no response: the reply may or may not exist
      const detail = auth
        ? 'Meta rechazo el acceso: la autorizacion vencio o fue revocada. Vuelve a conectar Meta.'
        : unknown ? 'Meta no respondio y no se sabe si la respuesta se publico. Revisa el comentario en Facebook antes de reintentar.' : 'Meta no acepto la respuesta.';
      this.log.warn(`Meta comment reply failed for restaurant ${restaurantId}: ${e instanceof MetaApiError ? `status ${e.status} code ${e.code ?? '-'} ${e.detail ?? ''}` : (e as Error).name}`);
      await this.replies.update(row.id, { status: unknown ? 'pending' : 'failed', lastError: detail });
      if (auth) await this.connections.update(conn.id, { status: 'error', lastError: 'La autorizacion de Meta vencio o fue revocada. Vuelve a conectar.' });
      return result('error', detail, row);
    }

    await this.replies.update(row.id, { status: 'sent', externalCommentId: id, lastError: null });
    row.externalCommentId = id;
    try {
      await this.audit.record({
        organizationId: restaurant.organizationId, actorKind: 'agent', action: 'meta.comment_replied', entityType: 'restaurant', entityId: restaurantId,
        payload: { proposal_id: input.proposalId, page_id: page.externalId, comment_id: input.commentId, reply_id: id },
      });
    } catch (e) {
      this.log.error(`audit meta.comment_replied: ${(e as Error).message}`); // best effort, like the other applied-change audits
    }
    return result('applied', null, row);
  }

  /** `applied` only when Meta returns the post when read back. */
  private async verify(
    post: MetaPost, pageToken: string,
    result: (s: ApplyMetaPostResultDto['status'], d: string | null, p?: MetaPost | null, link?: string | null) => ApplyMetaPostResultDto,
  ): Promise<ApplyMetaPostResultDto> {
    try {
      const info = await this.graph.getPost(post.externalPostId as string, pageToken);
      return result('applied', null, post, info.permalinkUrl);
    } catch {
      return result('error', 'Meta acepto la publicacion pero no se pudo verificar. Revisa la Pagina de Facebook.', post);
    }
  }
}
