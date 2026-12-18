import type { AppConfig } from '../../config/configuration';
import {
  MetaApiError, MetaNotConfiguredError,
  type MetaAdAccount, type MetaComment, type MetaGraphClient, type MetaPage, type MetaPostInfo, type MetaTokenInfo, type MetaUserToken,
} from './meta-graph-client';

type Cfg = AppConfig['meta'];
type FetchFn = typeof fetch;

const TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 60_000; // photo bytes are slower than JSON calls
const PAGE_LIMIT = 100;
const MAX_PAGES = 10; // cursor pages followed per list: 1000 items is far beyond any real account

interface GraphError { error?: { message?: string; code?: number } }
interface Paged<T> { data?: T[]; paging?: { next?: string } }

/**
 * Graph API over HTTP, version pinned by config. Paths and fields follow Meta's public docs but are UNVERIFIED against
 * a live app (plan 5079042, section 14): validate each call against a real Development app and adjust here.
 * `baseUrls` lets tests point at a fake server.
 */
export class HttpMetaGraphClient implements MetaGraphClient {
  constructor(
    private readonly cfg: Cfg,
    private readonly fetchFn: FetchFn = (...a) => fetch(...a),
    private readonly baseUrls: { dialog: string; graph: string } = { dialog: 'https://www.facebook.com', graph: 'https://graph.facebook.com' },
  ) {}

  private assertConfigured(): void {
    if (!this.cfg.appId || !this.cfg.appSecret || !this.cfg.configId || !this.cfg.redirectUri) throw new MetaNotConfiguredError();
  }

  private url(path: string, params: Record<string, string>): string {
    return `${this.baseUrls.graph}/${this.cfg.graphVersion}${path}?${new URLSearchParams(params).toString()}`;
  }

  buildAuthorizeUrl(state: string): string {
    this.assertConfigured();
    const q = new URLSearchParams({
      client_id: this.cfg.appId,
      redirect_uri: this.cfg.redirectUri,
      state,
      config_id: this.cfg.configId,
      response_type: 'code',
      override_default_response_type: 'true', // [?] needed with config_id per Meta's FLfB guide
    });
    return `${this.baseUrls.dialog}/${this.cfg.graphVersion}/dialog/oauth?${q.toString()}`;
  }

  /** GET with timeout; any non-2xx becomes a sanitized `MetaApiError` (never the URL, which carries tokens, nor Meta's body). */
  private async get<T>(url: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new MetaApiError(0, 'Meta no respondio');
    }
    const json = (await res.json().catch(() => null)) as (T & GraphError) | null;
    if (!res.ok || !json) {
      const detail = typeof json?.error?.message === 'string' ? json.error.message.slice(0, 200) : null; // for logs only, never sent to clients
      throw new MetaApiError(res.status, `Meta respondio ${res.status}`, typeof json?.error?.code === 'number' ? json.error.code : null, detail);
    }
    return json;
  }

  /** POST form-encoded (the token travels in the body, not in the URL); same sanitized errors as `get`. */
  private async post<T>(path: string, params: Record<string, string>): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrls.graph}/${this.cfg.graphVersion}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new MetaApiError(0, 'Meta no respondio');
    }
    const json = (await res.json().catch(() => null)) as (T & GraphError) | null;
    if (!res.ok || !json) {
      const detail = typeof json?.error?.message === 'string' ? json.error.message.slice(0, 200) : null;
      throw new MetaApiError(res.status, `Meta respondio ${res.status}`, typeof json?.error?.code === 'number' ? json.error.code : null, detail);
    }
    return json;
  }

  async publishPagePost(pageId: string, pageToken: string, message: string): Promise<{ id: string }> {
    const json = await this.post<{ id?: unknown }>(`/${encodeURIComponent(pageId)}/feed`, { message, access_token: pageToken });
    if (typeof json.id !== 'string') throw new MetaApiError(502, 'Respuesta de publicacion invalida de Meta');
    return { id: json.id };
  }

  async publishPagePhoto(pageId: string, pageToken: string, photo: { bytes: Buffer; contentType: string; filename: string }, caption: string): Promise<{ id: string }> {
    const form = new FormData();
    form.set('source', new Blob([new Uint8Array(photo.bytes)], { type: photo.contentType }), photo.filename);
    form.set('caption', caption);
    form.set('published', 'true');
    form.set('access_token', pageToken);
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrls.graph}/${this.cfg.graphVersion}/${encodeURIComponent(pageId)}/photos`, { method: 'POST', body: form, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) });
    } catch {
      throw new MetaApiError(0, 'Meta no respondio');
    }
    const json = (await res.json().catch(() => null)) as ({ id?: unknown; post_id?: unknown } & GraphError) | null;
    if (!res.ok || !json) {
      const detail = typeof json?.error?.message === 'string' ? json.error.message.slice(0, 200) : null;
      throw new MetaApiError(res.status, `Meta respondio ${res.status}`, typeof json?.error?.code === 'number' ? json.error.code : null, detail);
    }
    const id = typeof json.post_id === 'string' ? json.post_id : json.id;
    if (typeof id !== 'string') throw new MetaApiError(502, 'Respuesta de publicacion invalida de Meta');
    return { id };
  }

  async replyToComment(commentId: string, pageToken: string, message: string): Promise<{ id: string }> {
    const json = await this.post<{ id?: unknown }>(`/${encodeURIComponent(commentId)}/comments`, { message, access_token: pageToken });
    if (typeof json.id !== 'string') throw new MetaApiError(502, 'Respuesta de comentario invalida de Meta');
    return { id: json.id };
  }

  async getPost(postId: string, pageToken: string): Promise<MetaPostInfo> {
    const json = await this.get<{ id?: unknown; message?: unknown; permalink_url?: unknown }>(
      this.url(`/${encodeURIComponent(postId)}`, { fields: 'id,message,permalink_url', access_token: pageToken }),
    );
    if (typeof json.id !== 'string') throw new MetaApiError(502, 'Respuesta de publicacion invalida de Meta');
    return { id: json.id, message: typeof json.message === 'string' ? json.message : null, permalinkUrl: typeof json.permalink_url === 'string' ? json.permalink_url : null };
  }

  async listPostComments(postId: string, pageToken: string, limit: number): Promise<MetaComment[]> {
    const json = await this.get<Paged<{ id?: unknown; message?: unknown; created_time?: unknown; from?: { id?: unknown; name?: unknown }; like_count?: unknown; comment_count?: unknown; permalink_url?: unknown }>>(
      this.url(`/${encodeURIComponent(postId)}/comments`, {
        fields: 'id,message,created_time,from{id,name},like_count,comment_count,permalink_url',
        filter: 'toplevel', order: 'reverse_chronological', limit: String(limit), access_token: pageToken,
      }),
    );
    return (json.data ?? []).flatMap((c) =>
      typeof c.id === 'string'
        ? [{
            id: c.id,
            message: typeof c.message === 'string' ? c.message : '',
            createdTime: typeof c.created_time === 'string' ? c.created_time : null,
            author: typeof c.from?.id === 'string' ? { id: c.from.id, name: typeof c.from.name === 'string' ? c.from.name : null } : null,
            likeCount: Number(c.like_count) || 0,
            replyCount: Number(c.comment_count) || 0,
            permalinkUrl: typeof c.permalink_url === 'string' ? c.permalink_url : null,
          }]
        : [],
    );
  }

  /** Follows `paging.next` (opaque URLs from Meta that already carry the token). */
  private async getAll<T>(first: string): Promise<T[]> {
    const out: T[] = [];
    let next: string | undefined = first;
    for (let i = 0; next && i < MAX_PAGES; i++) {
      const page: Paged<T> = await this.get<Paged<T>>(next);
      out.push(...(page.data ?? []));
      next = page.paging?.next;
    }
    return out;
  }

  async exchangeCode(code: string): Promise<MetaUserToken> {
    this.assertConfigured();
    const json = await this.get<{ access_token?: unknown; expires_in?: unknown }>(
      this.url('/oauth/access_token', { client_id: this.cfg.appId, client_secret: this.cfg.appSecret, redirect_uri: this.cfg.redirectUri, code }),
    );
    if (typeof json.access_token !== 'string') throw new MetaApiError(502, 'Respuesta de token invalida de Meta');
    const exp = Number(json.expires_in);
    return { accessToken: json.access_token, expiresInSeconds: exp > 0 ? exp : null };
  }

  async getMe(token: string): Promise<{ id: string; name: string | null }> {
    const json = await this.get<{ id?: unknown; name?: unknown }>(this.url('/me', { fields: 'id,name', access_token: token }));
    if (typeof json.id !== 'string') throw new MetaApiError(502, 'Respuesta de /me invalida de Meta');
    return { id: json.id, name: typeof json.name === 'string' ? json.name : null };
  }

  async inspectToken(token: string): Promise<MetaTokenInfo> {
    this.assertConfigured();
    const json = await this.get<{ data?: { is_valid?: boolean; scopes?: string[]; granular_scopes?: { scope?: string; target_ids?: unknown[] }[]; expires_at?: number; data_access_expires_at?: number; user_id?: string } }>(
      this.url('/debug_token', { input_token: token, access_token: `${this.cfg.appId}|${this.cfg.appSecret}` }),
    );
    const d = json.data ?? {};
    return {
      isValid: d.is_valid === true,
      scopes: Array.isArray(d.scopes) ? d.scopes.filter((s): s is string => typeof s === 'string') : [],
      expiresAt: d.expires_at && d.expires_at > 0 ? new Date(d.expires_at * 1000) : null, // 0 = never expires
      userId: typeof d.user_id === 'string' ? d.user_id : null,
      targets: Object.fromEntries(
        (d.granular_scopes ?? []).flatMap((g) =>
          typeof g.scope === 'string' ? [[g.scope, (g.target_ids ?? []).map(String)] as [string, string[]]] : [],
        ),
      ),
    };
  }

  /** Meta answers #100 "Unsupported get request" when the endpoint does not exist for that token type. */
  private static unsupported(e: unknown): boolean {
    return e instanceof MetaApiError && e.status === 400 && e.code === 100;
  }

  private static targetIds(targets: Record<string, string[]> | undefined, scopes: string[]): string[] {
    return [...new Set(scopes.flatMap((s) => targets?.[s] ?? []))];
  }

  private static mapPage(r: { id?: string; name?: string; access_token?: string; instagram_business_account?: { id?: string; username?: string } }): MetaPage[] {
    return typeof r.id === 'string' && typeof r.access_token === 'string'
      ? [{
          id: r.id,
          name: r.name ?? r.id,
          accessToken: r.access_token,
          instagram: r.instagram_business_account?.id ? { id: r.instagram_business_account.id, username: r.instagram_business_account.username ?? null } : null,
        }]
      : [];
  }

  async listPages(token: string, targets?: Record<string, string[]>): Promise<MetaPage[]> {
    type Row = Parameters<typeof HttpMetaGraphClient.mapPage>[0];
    const fields = 'id,name,access_token,instagram_business_account{id,username}';
    try {
      const rows = await this.getAll<Row>(this.url('/me/accounts', { fields, limit: String(PAGE_LIMIT), access_token: token }));
      return rows.flatMap((r) => HttpMetaGraphClient.mapPage(r));
    } catch (e) {
      if (!HttpMetaGraphClient.unsupported(e)) throw e;
    }
    // System-user token: read each Page the user granted (ids come from debug_token).
    const ids = HttpMetaGraphClient.targetIds(targets, ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'pages_manage_metadata']);
    const rows = await Promise.all(ids.map((id) => this.get<Row>(this.url(`/${encodeURIComponent(id)}`, { fields, access_token: token }))));
    return rows.flatMap((r) => HttpMetaGraphClient.mapPage(r));
  }

  async listAdAccounts(token: string, targets?: Record<string, string[]>): Promise<MetaAdAccount[]> {
    type Row = { id?: string; name?: string; currency?: string; account_status?: number };
    const map = (r: Row): MetaAdAccount[] =>
      typeof r.id === 'string' ? [{ id: r.id, name: r.name ?? r.id, currency: r.currency ?? null, status: typeof r.account_status === 'number' ? r.account_status : null }] : [];
    const fields = 'id,name,currency,account_status';
    try {
      const rows = await this.getAll<Row>(this.url('/me/adaccounts', { fields, limit: String(PAGE_LIMIT), access_token: token }));
      return rows.flatMap(map);
    } catch (e) {
      if (!HttpMetaGraphClient.unsupported(e)) throw e;
    }
    const ids = HttpMetaGraphClient.targetIds(targets, ['ads_management', 'ads_read']).map((id) => (id.startsWith('act_') ? id : `act_${id}`));
    const rows = await Promise.all(ids.map((id) => this.get<Row>(this.url(`/${encodeURIComponent(id)}`, { fields, access_token: token }))));
    return rows.flatMap(map);
  }
}
