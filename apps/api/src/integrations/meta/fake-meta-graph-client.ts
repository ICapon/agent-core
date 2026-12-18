import {
  MetaApiError,
  type MetaAdAccount, type MetaComment, type MetaGraphClient, type MetaPage, type MetaPostInfo, type MetaTokenInfo, type MetaUserToken,
} from './meta-graph-client';

/**
 * In-memory Meta for the API tests (KAN-283): no network, no credentials. Valid code: `code-ok`; any other -> 400.
 * `failNext` simulates Meta outages; mutate `pages` / `adAccounts` / `scopes` to shape what the user "authorized".
 */
export class FakeMetaGraphClient implements MetaGraphClient {
  readonly calls: string[] = [];
  me = { id: 'meta-user-1', name: 'Dueño de Prueba' };
  scopes = ['pages_show_list', 'pages_read_engagement', 'instagram_basic'];
  /** `null` = non-expiring token (system user). */
  tokenTtlSeconds: number | null = null;
  tokenValid = true;
  pages: MetaPage[] = [{ id: 'page-1', name: 'Taqueria El Sol', accessToken: 'page-token-1', instagram: { id: 'ig-1', username: 'taqueria_el_sol' } }];
  adAccounts: MetaAdAccount[] = [{ id: 'act_1001', name: 'Taqueria Ads', currency: 'MXN', status: 1 }];
  /** Error thrown by the next failing call instead of the default 503 (e.g. code 190 = revoked token, status 0 = no response). */
  failWith: MetaApiError | null = null;
  private failures = 0;
  private failOnly: string | null = null;

  failNext(n = 1, only?: string): void {
    this.failures = n;
    this.failOnly = only ?? null;
  }

  private call(name: string): void {
    this.calls.push(name);
    if (this.failures > 0 && (!this.failOnly || this.failOnly === name)) {
      this.failures -= 1;
      const err = this.failWith ?? new MetaApiError(503, 'Meta respondio 503');
      this.failWith = null;
      throw err;
    }
  }

  buildAuthorizeUrl(state: string): string {
    return `https://www.facebook.com/v27.0/dialog/oauth?client_id=fake-app&config_id=fake-config&state=${encodeURIComponent(state)}`;
  }

  exchangeCode(code: string): Promise<MetaUserToken> {
    this.call('exchangeCode');
    if (code !== 'code-ok') return Promise.reject(new MetaApiError(400, 'Meta respondio 400', 100));
    return Promise.resolve({ accessToken: 'user-token-1', expiresInSeconds: this.tokenTtlSeconds });
  }

  getMe(): Promise<{ id: string; name: string | null }> {
    this.call('getMe');
    return Promise.resolve(this.me);
  }

  inspectToken(): Promise<MetaTokenInfo> {
    this.call('inspectToken');
    return Promise.resolve({
      isValid: this.tokenValid,
      scopes: this.scopes,
      expiresAt: this.tokenTtlSeconds ? new Date(Date.now() + this.tokenTtlSeconds * 1000) : null,
      userId: this.me.id,
      targets: {},
    });
  }

  listPages(): Promise<MetaPage[]> {
    this.call('listPages');
    return Promise.resolve(this.pages);
  }

  /** Posts published through the fake, newest last: `{ pageId, token, message, id }`. */
  readonly published: Array<{ pageId: string; token: string; message: string; id: string }> = [];
  /** Photos uploaded through the fake: `{ pageId, token, caption, filename, contentType, size, id }`. */
  readonly photos: Array<{ pageId: string; token: string; caption: string; filename: string; contentType: string; size: number; id: string }> = [];

  publishPagePhoto(pageId: string, pageToken: string, photo: { bytes: Buffer; contentType: string; filename: string }, caption: string): Promise<{ id: string }> {
    this.call('publishPagePhoto');
    const id = `${pageId}_${this.published.length + 1}`;
    this.published.push({ pageId, token: pageToken, message: caption, id });
    this.photos.push({ pageId, token: pageToken, caption, filename: photo.filename, contentType: photo.contentType, size: photo.bytes.length, id });
    return Promise.resolve({ id });
  }

  /** When true `getPost` fails (simulates a post that cannot be verified). */
  postUnreadable = false;

  publishPagePost(pageId: string, pageToken: string, message: string): Promise<{ id: string }> {
    this.call('publishPagePost');
    const id = `${pageId}_${this.published.length + 1}`;
    this.published.push({ pageId, token: pageToken, message, id });
    return Promise.resolve({ id });
  }

  getPost(postId: string): Promise<MetaPostInfo> {
    this.call('getPost');
    const p = this.published.find((x) => x.id === postId);
    if (!p || this.postUnreadable) return Promise.reject(new MetaApiError(404, 'Meta respondio 404', 100));
    return Promise.resolve({ id: p.id, message: p.message, permalinkUrl: `https://www.facebook.com/${p.id}` });
  }

  /** Comments served by `listPostComments`, by post id. */
  readonly comments: Record<string, MetaComment[]> = {};
  /** `{ postId, token, limit }` of each `listPostComments` call. */
  readonly commentReads: Array<{ postId: string; token: string; limit: number }> = [];

  listPostComments(postId: string, pageToken: string, limit: number): Promise<MetaComment[]> {
    this.call('listPostComments');
    this.commentReads.push({ postId, token: pageToken, limit });
    return Promise.resolve((this.comments[postId] ?? []).slice(0, limit));
  }

  /** Replies sent through the fake, newest last: `{ commentId, token, message, id }`. */
  readonly replies: Array<{ commentId: string; token: string; message: string; id: string }> = [];

  replyToComment(commentId: string, pageToken: string, message: string): Promise<{ id: string }> {
    this.call('replyToComment');
    const id = `${commentId}_r${this.replies.length + 1}`;
    this.replies.push({ commentId, token: pageToken, message, id });
    return Promise.resolve({ id });
  }

  listAdAccounts(): Promise<MetaAdAccount[]> {
    this.call('listAdAccounts');
    return Promise.resolve(this.adAccounts);
  }
}
