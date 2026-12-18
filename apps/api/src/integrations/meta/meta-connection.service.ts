import {
  BadGatewayException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, In, Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { MetaAsset, MetaConnection, MetaOauthState, Restaurant, type MetaAssetKind } from '../../database/entities';
import { OrganizationsService } from '../../organizations/organizations.service';
import { CredentialsCipher } from '../credentials-cipher';
import type { MetaAssetDto, MetaConnectionDto } from './meta-connection.dto';
import { META_GRAPH_CLIENT, MetaApiError, MetaNotConfiguredError, type MetaGraphClient } from './meta-graph-client';

const STATE_TTL_MS = 10 * 60 * 1000;
const META_DOWN = 'Meta no respondio. Intenta de nuevo.';
const NOT_FOUND = 'Restaurante no encontrado';

export type MetaCallbackResult = { restaurantId: string | null; ok: boolean };

const hashState = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Restaurant-level Meta connection (KAN-284/285): start the Facebook Login for Business flow, handle its callback,
 * pick which assets Agent Core uses and disconnect. Tokens are encrypted with the connection id as AAD and never leave this
 * service: no DTO, log line or audit payload carries one.
 */
@Injectable()
export class MetaConnectionService {
  private readonly log = new Logger(MetaConnectionService.name);

  constructor(
    @InjectRepository(Restaurant) private readonly restaurants: Repository<Restaurant>,
    @InjectRepository(MetaConnection) private readonly connections: Repository<MetaConnection>,
    @InjectRepository(MetaAsset) private readonly assets: Repository<MetaAsset>,
    @InjectRepository(MetaOauthState) private readonly states: Repository<MetaOauthState>,
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(META_GRAPH_CLIENT) private readonly graph: MetaGraphClient,
    private readonly orgs: OrganizationsService,
    private readonly cipher: CredentialsCipher,
    private readonly audit: AuditService,
  ) {}

  /** Restaurant checked against the user's membership: uniform 404 when it does not exist or they are not a member; 403 on `write` without owner/admin. */
  private async loadRestaurant(userId: string, restaurantId: string, write: boolean): Promise<Restaurant> {
    const restaurant = await this.restaurants.findOneBy({ id: restaurantId });
    if (!restaurant) throw new NotFoundException(NOT_FOUND);
    try {
      await this.orgs.requireMembership(userId, restaurant.organizationId, write);
    } catch (e) {
      if (e instanceof NotFoundException) throw new NotFoundException(NOT_FOUND);
      throw e;
    }
    return restaurant;
  }

  private metaFailure(err: unknown): never {
    if (err instanceof MetaNotConfiguredError) throw new ServiceUnavailableException('La integracion con Meta no esta disponible');
    if (err instanceof MetaApiError) throw new BadGatewayException(META_DOWN);
    throw err;
  }

  private toAssetDto(a: MetaAsset): MetaAssetDto {
    return { id: a.id, kind: a.kind, external_id: a.externalId, name: a.name, selected: a.selected, metadata: a.metadata };
  }

  async get(userId: string, restaurantId: string): Promise<MetaConnectionDto> {
    await this.loadRestaurant(userId, restaurantId, false);
    const configured = this.config.meta.enabled && Boolean(this.config.meta.appId && this.config.meta.configId && this.config.meta.redirectUri);
    const conn = await this.connections.findOneBy({ restaurantId });
    if (!conn) return { status: 'disconnected', configured, connected_at: null, granted_scopes: [], last_error: null, assets: [] };
    const assets = await this.assets.find({ where: { connectionId: conn.id }, order: { kind: 'ASC', name: 'ASC' } });
    return {
      status: conn.status,
      configured,
      connected_at: conn.connectedAt?.toISOString() ?? null,
      granted_scopes: conn.grantedScopes,
      last_error: conn.lastError,
      assets: assets.map((a) => this.toAssetDto(a)),
    };
  }

  async start(userId: string, restaurantId: string, sessionId: string): Promise<{ authorize_url: string }> {
    const restaurant = await this.loadRestaurant(userId, restaurantId, true);
    const existing = await this.connections.findOneBy({ restaurantId });
    if (existing?.status === 'connected') throw new ConflictException('El restaurante ya esta conectado a Meta. Desconectalo para volver a conectar.');
    const state = randomBytes(32).toString('base64url');
    let url: string;
    try {
      url = this.graph.buildAuthorizeUrl(state);
    } catch (e) {
      this.metaFailure(e);
    }
    await this.states.save(
      this.states.create({ stateHash: hashState(state), userId, restaurantId, organizationId: restaurant.organizationId, sessionId, expiresAt: new Date(Date.now() + STATE_TTL_MS), usedAt: null }),
    );
    return { authorize_url: url };
  }

  /**
   * Meta's redirect. The `state` is consumed atomically BEFORE anything else (single use even if the rest fails), must belong
   * to the signed-in user and be unexpired. Never leaks Meta's error details to the browser.
   */
  async callback(userId: string, q: { code?: string; state?: string; error?: string }): Promise<MetaCallbackResult> {
    if (!q.state) return { restaurantId: null, ok: false };
    const [rows] = (await this.states.query(
      `UPDATE meta_oauth_states SET used_at = now()
        WHERE state_hash = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now()
        RETURNING restaurant_id`,
      [hashState(q.state), userId],
    )) as [Array<{ restaurant_id: string }>, number];
    const consumed = rows[0];
    if (!consumed) return { restaurantId: null, ok: false };
    let restaurant: Restaurant;
    try {
      restaurant = await this.loadRestaurant(userId, consumed.restaurant_id, true);
    } catch {
      return { restaurantId: null, ok: false };
    }
    const fail = async (message: string): Promise<MetaCallbackResult> => {
      await this.recordFailure(restaurant, message);
      return { restaurantId: restaurant.id, ok: false };
    };
    if (q.error || !q.code) return fail('La autorizacion en Meta fue cancelada o rechazada.');
    let step = 'exchangeCode';
    try {
      const token = await this.graph.exchangeCode(q.code);
      step = 'getMe/inspectToken';
      const [me, info] = await Promise.all([this.graph.getMe(token.accessToken), this.graph.inspectToken(token.accessToken)]);
      if (!info.isValid) return await fail('Meta no considero valida la autorizacion.');
      step = 'listPages/listAdAccounts';
      const [pages, adAccounts] = await Promise.all([this.graph.listPages(token.accessToken, info.targets), this.graph.listAdAccounts(token.accessToken, info.targets)]);
      step = 'saveConnection';
      await this.saveConnection(userId, restaurant, { token, metaUserId: me.id, info, pages, adAccounts });
      return { restaurantId: restaurant.id, ok: true };
    } catch (e) {
      this.log.warn(
        `Meta callback failed at ${step} for restaurant ${restaurant.id}: ${
          e instanceof MetaApiError ? `status ${e.status} code ${e.code ?? '-'} ${e.detail ?? ''}` : `${(e as Error).name}: ${(e as Error).message}`
        }`,
      );
      return await fail('No se pudo completar la conexion con Meta. Intenta de nuevo.');
    }
  }

  private async recordFailure(restaurant: Restaurant, message: string): Promise<void> {
    try {
      const existing = await this.connections.findOneBy({ restaurantId: restaurant.id });
      if (existing?.status === 'connected') return; // a failed re-attempt must not mark a working connection as broken
      await this.connections.upsert(
        { organizationId: restaurant.organizationId, restaurantId: restaurant.id, status: 'error', lastError: message },
        ['restaurantId'],
      );
    } catch (e) {
      this.log.error(`recordFailure: ${(e as Error).message}`);
    }
  }

  private async saveConnection(
    userId: string,
    restaurant: Restaurant,
    d: {
      token: { accessToken: string; expiresInSeconds: number | null };
      metaUserId: string;
      info: { scopes: string[]; expiresAt: Date | null };
      pages: Array<{ id: string; name: string; accessToken: string; instagram: { id: string; username: string | null } | null }>;
      adAccounts: Array<{ id: string; name: string; currency: string | null; status: number | null }>;
    },
  ): Promise<void> {
    await this.ds.transaction(async (m) => {
      const conns = m.getRepository(MetaConnection);
      const assetRepo = m.getRepository(MetaAsset);
      let conn = await conns.findOneBy({ restaurantId: restaurant.id });
      conn ??= await conns.save(conns.create({ organizationId: restaurant.organizationId, restaurantId: restaurant.id, grantedScopes: [] }));
      const previouslySelected = new Set(
        (await assetRepo.find({ where: { connectionId: conn.id, selected: true } })).map((a) => `${a.kind}:${a.externalId}`),
      );
      await assetRepo.delete({ connectionId: conn.id });

      const rows: Array<Partial<MetaAsset> & { kind: MetaAssetKind; externalId: string; name: string }> = [];
      for (const p of d.pages) {
        rows.push({ kind: 'page', externalId: p.id, name: p.name, tokenEncrypted: this.cipher.encrypt(p.accessToken, conn.id), metadata: {} });
        if (p.instagram) {
          rows.push({ kind: 'instagram_account', externalId: p.instagram.id, name: p.instagram.username ?? p.instagram.id, metadata: { username: p.instagram.username, page_id: p.id } });
        }
      }
      for (const a of d.adAccounts) rows.push({ kind: 'ad_account', externalId: a.id, name: a.name, metadata: { currency: a.currency, account_status: a.status } });

      // Keep what the user had chosen; when nothing was chosen and a kind has exactly one candidate, preselect it.
      const countByKind = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.kind]: (acc[r.kind] ?? 0) + 1 }), {});
      const selected = rows.map((r) => previouslySelected.has(`${r.kind}:${r.externalId}`) || (previouslySelected.size === 0 && countByKind[r.kind] === 1));
      if (rows.length) await assetRepo.save(rows.map((r, i) => assetRepo.create({ ...r, connectionId: conn.id, selected: selected[i] })));

      Object.assign(conn, {
        status: 'connected', metaUserId: d.metaUserId,
        credentialsEncrypted: this.cipher.encrypt(JSON.stringify({ accessToken: d.token.accessToken }), conn.id),
        tokenKind: d.token.expiresInSeconds === null ? 'system_user' : 'long_lived_user',
        tokenExpiresAt: d.info.expiresAt, grantedScopes: d.info.scopes,
        connectedBy: userId, connectedAt: new Date(), lastValidatedAt: new Date(), lastError: null,
      });
      await conns.save(conn);
      await this.audit.record({
        organizationId: restaurant.organizationId, actorKind: 'user', actorUserId: userId, action: 'meta.connection_connected',
        entityType: 'meta_connection', entityId: conn.id,
        payload: { restaurant_id: restaurant.id, scopes: d.info.scopes, token_kind: conn.tokenKind, assets: rows.map((r) => ({ kind: r.kind, external_id: r.externalId })) },
      });
    });
  }

  /** Choose which assets Agent Core uses: at most one per kind, all of them from THIS connection. An empty list deselects everything. */
  async selectAssets(userId: string, restaurantId: string, assetIds: string[]): Promise<MetaConnectionDto> {
    const restaurant = await this.loadRestaurant(userId, restaurantId, true);
    const conn = await this.connections.findOneBy({ restaurantId });
    if (!conn || conn.status !== 'connected') throw new ConflictException('El restaurante no esta conectado a Meta');
    const unique = [...new Set(assetIds)];
    const chosen = unique.length ? await this.assets.findBy(unique.map((id) => ({ id, connectionId: conn.id }))) : [];
    if (chosen.length !== unique.length) throw new UnprocessableEntityException('Algun activo no pertenece a la conexion de este restaurante');
    const kinds = chosen.map((a) => a.kind);
    if (new Set(kinds).size !== kinds.length) throw new UnprocessableEntityException('Solo se puede seleccionar un activo de cada tipo');
    await this.ds.transaction(async (m) => {
      await m.getRepository(MetaAsset).update({ connectionId: conn.id }, { selected: false });
      if (unique.length) await m.getRepository(MetaAsset).update({ id: In(unique) }, { selected: true });
    });
    await this.audit.record({
      organizationId: restaurant.organizationId, actorKind: 'user', actorUserId: userId, action: 'meta.assets_selected',
      entityType: 'meta_connection', entityId: conn.id,
      payload: { restaurant_id: restaurant.id, assets: chosen.map((a) => ({ kind: a.kind, external_id: a.externalId })) },
    });
    return this.get(userId, restaurantId);
  }

  /**
   * Local disconnect: tokens and assets are wiped and the row is marked `disconnected`. It deliberately does NOT call
   * Meta's revoke-permissions endpoint: that revokes the app for the whole Meta user and would break their other restaurants.
   */
  async disconnect(userId: string, restaurantId: string): Promise<void> {
    const restaurant = await this.loadRestaurant(userId, restaurantId, true);
    const conn = await this.connections.findOneBy({ restaurantId });
    if (!conn || conn.status === 'disconnected') return;
    await this.wipe(conn);
    await this.audit.record({
      organizationId: restaurant.organizationId, actorKind: 'user', actorUserId: userId, action: 'meta.connection_disconnected',
      entityType: 'meta_connection', entityId: conn.id, payload: { restaurant_id: restaurant.id },
    });
  }

  /** Marks the connection `disconnected` and removes every credential and asset. Used by disconnect and by Meta's Deauthorize. */
  async wipe(conn: MetaConnection): Promise<void> {
    await this.ds.transaction(async (m) => {
      await m.getRepository(MetaAsset).delete({ connectionId: conn.id });
      await m.getRepository(MetaConnection).update(conn.id, {
        status: 'disconnected', credentialsEncrypted: null, tokenKind: null, tokenExpiresAt: null, grantedScopes: [], lastError: null, lastValidatedAt: null,
      });
    });
  }
}
