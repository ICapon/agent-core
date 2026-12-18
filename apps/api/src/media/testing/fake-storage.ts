import type { ObjectHead, PresignedPost, PresignPostInput, PutObjectInput, StoragePort } from '../storage.port';

/** In-memory StoragePort for unit and e2e tests (no AWS). */
export class FakeStorage implements StoragePort {
  readonly bucket = 'test-bucket';
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  failPut = false;

  async put(i: PutObjectInput): Promise<void> {
    if (this.failPut) throw new Error('boom');
    this.objects.set(i.key, { body: i.body, contentType: i.contentType });
  }
  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
  async presignGet(key: string, ttl: number, downloadName?: string): Promise<string> {
    return `https://fake.s3.local/${this.bucket}/${key}?expires=${ttl}${downloadName ? `&download=${encodeURIComponent(downloadName)}` : ''}`;
  }
  /** Last presign request, so tests can assert the conditions and then simulate the browser upload with `objects.set`. */
  lastPost?: PresignPostInput;
  async presignPost(i: PresignPostInput): Promise<PresignedPost> {
    this.lastPost = i;
    return { url: `https://fake.s3.local/${this.bucket}`, fields: { key: i.key, 'Content-Type': i.contentType, Policy: 'fake', 'X-Amz-Signature': 'fake' } };
  }
  async head(key: string): Promise<ObjectHead | null> {
    const o = this.objects.get(key);
    return o ? { sizeBytes: o.body.length, contentType: o.contentType } : null;
  }
  failDeletePrefix = false;
  async listPrefixes(prefix: string): Promise<string[]> {
    const out = new Set<string>();
    for (const k of this.objects.keys()) if (k.startsWith(prefix)) out.add(prefix + k.slice(prefix.length).split('/')[0] + '/');
    return [...out];
  }
  async deletePrefix(prefix: string): Promise<number> {
    if (this.failDeletePrefix) throw new Error('s3 down');
    let n = 0;
    for (const k of [...this.objects.keys()]) if (k.startsWith(prefix)) { this.objects.delete(k); n++; }
    return n;
  }
  async get(key: string): Promise<Buffer> {
    return this.objects.get(key)!.body;
  }
  async getRange(key: string, bytes: number): Promise<Buffer> {
    return this.objects.get(key)!.body.subarray(0, bytes);
  }
  async getRangeAt(key: string, start: number, endInclusive: number): Promise<Buffer> {
    return this.objects.get(key)!.body.subarray(start, endInclusive + 1);
  }
  async getStream(key: string): Promise<AsyncIterable<Uint8Array>> {
    const body = this.objects.get(key)!.body;
    return (async function* () { for (let i = 0; i < body.length; i += 65536) yield body.subarray(i, i + 65536); })();
  }
}
