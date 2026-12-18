import type { MediaKind } from '../database/entities';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE = /^[a-z0-9-]+$/;
const EXT = /^[a-z0-9]{1,5}$/;

export interface MediaKeyParts {
  env: string;
  organizationId: string;
  kind: MediaKind;
  assetId: string;
  /** `original` (default), `thumb`, `w1080`... */
  variant?: string;
  ext: string;
}

/**
 * Deterministic S3 key: `{env}/{organization_id}/{kind}/{asset_id}/{variant}.{ext}`.
 * Pure: rebuilt from ids only, never from the user's file name or the date. URL-safe (`[a-z0-9-/.]`).
 */
export function buildMediaKey(p: MediaKeyParts): string {
  const env = p.env.toLowerCase();
  const variant = p.variant ?? 'original';
  if (!SAFE.test(env)) throw new Error(`env no valido para una key: ${p.env}`);
  if (!UUID.test(p.organizationId) || !UUID.test(p.assetId)) throw new Error('organizationId y assetId deben ser UUID en minusculas');
  if (!/^[a-z0-9_]+$/.test(p.kind)) throw new Error(`kind no valido: ${p.kind}`);
  if (!/^[a-z0-9]+$/.test(variant)) throw new Error(`variante no valida: ${variant}`);
  if (!EXT.test(p.ext)) throw new Error(`extension no valida: ${p.ext}`);
  return `${env}/${p.organizationId}/${p.kind}/${p.assetId}/${variant}.${p.ext}`;
}
