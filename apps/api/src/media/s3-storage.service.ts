import { DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ServiceUnavailableException } from '@nestjs/common';
import type { AppConfig } from '../config/configuration';
import type { ObjectHead, PresignedPost, PresignPostInput, PutObjectInput, StoragePort } from './storage.port';

/** Nombre seguro para el `filename=` clasico del header (sin comillas, backslash ni no-ASCII). */
const asciiName = (n: string) => n.replace(/[^\x20-\x7e]|["\\]/g, '_');

/** S3 / MinIO implementation. Credentials come from the standard AWS provider chain (IAM role or AWS_* variables). */
export class S3StorageService implements StoragePort {
  readonly bucket: string;
  private readonly client: S3Client;

  constructor(cfg: AppConfig['media']) {
    this.bucket = cfg.bucket;
    this.client = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      forcePathStyle: cfg.forcePathStyle,
    });
  }

  async put(i: PutObjectInput): Promise<void> {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket, Key: i.key, Body: i.body, ContentType: i.contentType, ContentLength: i.body.length,
      ...(i.checksumSha256 ? { Metadata: { sha256: i.checksumSha256 } } : {}),
    }));
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  presignGet(key: string, ttlSeconds: number, downloadName?: string): Promise<string> {
    const disposition = downloadName ? { ResponseContentDisposition: `attachment; filename="${asciiName(downloadName)}"; filename*=UTF-8''${encodeURIComponent(downloadName)}` } : {};
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key, ...disposition }), { expiresIn: ttlSeconds });
  }

  async presignPost(i: PresignPostInput): Promise<PresignedPost> {
    const { url, fields } = await createPresignedPost(this.client, {
      Bucket: this.bucket,
      Key: i.key,
      Expires: i.ttlSeconds,
      Fields: { 'Content-Type': i.contentType },
      Conditions: [['content-length-range', i.minBytes, i.maxBytes], ['eq', '$Content-Type', i.contentType], ['eq', '$key', i.key]],
    });
    return { url, fields };
  }

  async head(key: string): Promise<ObjectHead | null> {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { sizeBytes: r.ContentLength ?? 0, contentType: r.ContentType };
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.name === 'NotFound' || e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async listPrefixes(prefix: string): Promise<string[]> {
    const out: string[] = [];
    let token: string | undefined;
    do {
      const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, Delimiter: '/', ContinuationToken: token }));
      for (const p of r.CommonPrefixes ?? []) if (p.Prefix) out.push(p.Prefix);
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return out;
  }

  async deletePrefix(prefix: string): Promise<number> {
    let deleted = 0;
    let token: string | undefined;
    do {
      const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      const keys = (r.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
      if (keys.length) {
        await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys, Quiet: true } }));
        deleted += keys.length;
      }
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return deleted;
  }

  async get(key: string): Promise<Buffer> {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async getRange(key: string, bytes: number): Promise<Buffer> {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async getRangeAt(key: string, start: number, endInclusive: number): Promise<Buffer> {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=${start}-${endInclusive}` }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async getStream(key: string): Promise<AsyncIterable<Uint8Array>> {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return r.Body as unknown as AsyncIterable<Uint8Array>;
  }
}

/** Used when `S3_BUCKET` is empty: the module is registered but every storage call answers 503. */
export class DisabledStorage implements StoragePort {
  readonly bucket = '';
  private fail(): never {
    throw new ServiceUnavailableException('El almacenamiento de imagenes no esta configurado (S3_BUCKET)');
  }
  put(): Promise<void> { return this.fail(); }
  delete(): Promise<void> { return this.fail(); }
  presignGet(): Promise<string> { return this.fail(); }
  presignPost(): Promise<PresignedPost> { return this.fail(); }
  head(): Promise<ObjectHead | null> { return this.fail(); }
  listPrefixes(): Promise<string[]> { return this.fail(); }
  deletePrefix(): Promise<number> { return this.fail(); }
  get(): Promise<Buffer> { return this.fail(); }
  getRange(): Promise<Buffer> { return this.fail(); }
  getRangeAt(): Promise<Buffer> { return this.fail(); }
  getStream(): Promise<AsyncIterable<Uint8Array>> { return this.fail(); }
}
