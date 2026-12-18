/** Contract with Meta's Graph API (KAN-283). The HTTP implementation and the test fake satisfy the same interface. */
export const META_GRAPH_CLIENT = Symbol('META_GRAPH_CLIENT');

/** A user access token from the code exchange. Lives in memory during the flow, then encrypted; never logged. */
export interface MetaUserToken {
  accessToken: string;
  /** Seconds until it expires; `null` when it does not expire (Business Integration System User token). */
  expiresInSeconds: number | null;
}

export interface MetaTokenInfo {
  isValid: boolean;
  scopes: string[];
  /** `null` = never expires. */
  expiresAt: Date | null;
  /** Meta's user id the token belongs to. */
  userId: string | null;
  /** Assets the user granted, by permission (`granular_scopes[].target_ids`): the only way to enumerate them with a system-user token. */
  targets: Record<string, string[]>;
}

export interface MetaPage {
  id: string;
  name: string;
  /** Page access token. Secret. */
  accessToken: string;
  /** Instagram business account linked to the Page, when there is one. */
  instagram: { id: string; username: string | null } | null;
}

export interface MetaAdAccount {
  /** `act_<id>`. */
  id: string;
  name: string;
  currency: string | null;
  /** Meta's numeric `account_status` (1 = active). */
  status: number | null;
}

export interface MetaPostInfo {
  id: string;
  message: string | null;
  permalinkUrl: string | null;
}

export interface MetaComment {
  id: string;
  message: string;
  createdTime: string | null;
  /** Commenter, when Meta exposes it (it can be absent for privacy settings). */
  author: { id: string; name: string | null } | null;
  likeCount: number;
  replyCount: number;
  permalinkUrl: string | null;
}

export interface MetaGraphClient {
  /** URL of the Facebook Login for Business dialog. Throws `MetaNotConfiguredError` when app id / config id / redirect URI are missing. */
  buildAuthorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<MetaUserToken>;
  getMe(token: string): Promise<{ id: string; name: string | null }>;
  /** Validates a token and reads its scopes with the app token (`/debug_token`). */
  inspectToken(token: string): Promise<MetaTokenInfo>;
  /** `targets` = `MetaTokenInfo.targets`, the fallback when `/me/accounts` is unsupported (system-user tokens). */
  listPages(token: string, targets?: Record<string, string[]>): Promise<MetaPage[]>;
  listAdAccounts(token: string, targets?: Record<string, string[]>): Promise<MetaAdAccount[]>;
  /** Text post on a Page (`POST /{page_id}/feed`) with the Page token. Returns Meta's post id. */
  publishPagePost(pageId: string, pageToken: string, message: string): Promise<{ id: string }>;
  /** Photo post (`POST /{page_id}/photos`, multipart): the bytes are uploaded, so no public URL is needed. Returns the feed post id. */
  publishPagePhoto(pageId: string, pageToken: string, photo: { bytes: Buffer; contentType: string; filename: string }, caption: string): Promise<{ id: string }>;
  /** Reads a post back (to verify it exists after publishing). */
  getPost(postId: string, pageToken: string): Promise<MetaPostInfo>;
  /** Top-level comments of a Page post (`GET /{post_id}/comments`), newest first, at most `limit` (single page). Needs `pages_read_engagement`. */
  listPostComments(postId: string, pageToken: string, limit: number): Promise<MetaComment[]>;
  /** Public reply, as the Page, to a comment (`POST /{comment_id}/comments`) with the Page token. Needs `pages_manage_engagement`. Returns the new comment's id. */
  replyToComment(commentId: string, pageToken: string, message: string): Promise<{ id: string }>;
}

/** Failure talking to Meta. `status` is Meta's HTTP status (0 = no response); the message never carries tokens or Meta's body. */
export class MetaApiError extends Error {
  /** `detail` is Meta's own message, for server logs only: token-like strings are scrubbed and it is not enumerable (never serialized). */
  readonly detail!: string | null;
  constructor(readonly status: number, message: string, readonly code: number | null = null, detail: string | null = null) {
    super(message);
    this.name = 'MetaApiError';
    Object.defineProperty(this, 'detail', { value: detail?.replace(/[A-Za-z0-9_|-]{20,}/g, '[redacted]') ?? null, enumerable: false });
  }
  /** Meta signals an invalid/expired/revoked token with code 190 (and 102 for a dead session). */
  get isAuthError(): boolean {
    return this.code === 190 || this.code === 102 || this.status === 401;
  }
}

export class MetaNotConfiguredError extends Error {
  constructor() {
    super('La integracion con Meta no esta configurada');
    this.name = 'MetaNotConfiguredError';
  }
}
