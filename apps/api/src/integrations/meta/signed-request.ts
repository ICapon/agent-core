import { createHmac, timingSafeEqual } from 'node:crypto';

export class InvalidSignedRequestError extends Error {
  override name = 'InvalidSignedRequestError';
}

export interface SignedRequestPayload {
  /** App-scoped id of the Meta user who removed the app / asked for deletion. */
  user_id: string;
  algorithm: string;
  issued_at?: number;
}

/**
 * Parses and verifies a Meta `signed_request` (Deauthorize and Data Deletion callbacks): `<sig>.<payload>`, both
 * base64url; `sig` = HMAC-SHA256 of the payload string keyed with the app secret. Verification is constant-time.
 * NOTE (unverified against Meta's docs, see plan 5079042): payload shape `{ algorithm: 'HMAC-SHA256', user_id, issued_at }`.
 */
export function verifySignedRequest(signedRequest: string, appSecret: string): SignedRequestPayload {
  const parts = signedRequest.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new InvalidSignedRequestError('Malformed signed_request');
  const [sig, payload] = parts as [string, string];
  const expected = createHmac('sha256', appSecret).update(payload).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw new InvalidSignedRequestError('Invalid signature');
  let data: Partial<SignedRequestPayload>;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<SignedRequestPayload>;
  } catch {
    throw new InvalidSignedRequestError('Malformed payload');
  }
  if (String(data.algorithm ?? '').toUpperCase() !== 'HMAC-SHA256') throw new InvalidSignedRequestError('Unsupported algorithm');
  if (typeof data.user_id !== 'string' || !data.user_id || data.user_id.length > 64) throw new InvalidSignedRequestError('Missing user_id');
  return data as SignedRequestPayload;
}

/** Test/dev helper: builds a valid signed_request (what Meta would send). */
export function signRequest(payload: Record<string, unknown>, appSecret: string): string {
  const body = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', issued_at: Math.floor(Date.now() / 1000), ...payload })).toString('base64url');
  return `${createHmac('sha256', appSecret).update(body).digest().toString('base64url')}.${body}`;
}
