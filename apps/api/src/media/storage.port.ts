/** Object storage port (put/delete/presign). Lets the service be tested without AWS (see FakeStorage in the specs). */
export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
  /** hex sha256, stored as S3 metadata for later integrity checks. */
  checksumSha256?: string;
}

export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
}

export interface PresignPostInput {
  key: string;
  /** Exact Content-Type the upload must carry. */
  contentType: string;
  /** Allowed object size range (bytes), enforced by S3 via `content-length-range`. */
  minBytes: number;
  maxBytes: number;
  ttlSeconds: number;
}

export interface ObjectHead {
  sizeBytes: number;
  contentType: string | undefined;
}

export interface StoragePort {
  readonly bucket: string;
  put(input: PutObjectInput): Promise<void>;
  delete(key: string): Promise<void>;
  /** `downloadName` => `Content-Disposition: attachment; filename=...` en la respuesta de S3. */
  presignGet(key: string, ttlSeconds: number, downloadName?: string): Promise<string>;
  presignPost(input: PresignPostInput): Promise<PresignedPost>;
  /** null when the object does not exist. */
  head(key: string): Promise<ObjectHead | null>;
  /** Immediate "sub-folders" under `prefix` (S3 common prefixes, delimiter `/`), each ending in `/`. */
  listPrefixes(prefix: string): Promise<string[]>;
  /** Deletes every object whose key starts with `prefix`; returns how many. */
  deletePrefix(prefix: string): Promise<number>;
  /** Whole object (callers bound the size first with `head`). */
  get(key: string): Promise<Buffer>;
  /** First `bytes` bytes of the object (ranged GET). */
  getRange(key: string, bytes: number): Promise<Buffer>;
  /** Bytes [start, endInclusive] del objeto (ranged GET); los zip leen su directorio central al final del archivo. */
  getRangeAt(key: string, start: number, endInclusive: number): Promise<Buffer>;
  /** Objeto completo como stream (sha256 de documentos grandes sin cargarlos a memoria). */
  getStream(key: string): Promise<AsyncIterable<Uint8Array>>;
}

export const STORAGE_PORT = Symbol('STORAGE_PORT');
