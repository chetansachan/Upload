import { Readable, Transform } from 'node:stream';
import { pipeline as pipelineCallback } from 'node:stream';
import { promisify } from 'node:util';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '../shared/errors';
import { contentDispositionHeader } from '../shared/filenames';
import type { ListedObject, StorageDriver, UploadSink } from './types';
import type { StorageKey } from './keys';
import type { AppConfig } from '../config/env';

const pipeline = promisify(pipelineCallback);

function toNodeReadable(body: unknown): Readable {
  if (body instanceof Readable) return body;
  if (body && typeof (body as { pipe?: unknown }).pipe === 'function') return body as Readable;
  if (body && typeof (body as ReadableStream).getReader === 'function') {
    return Readable.fromWeb(body as ReadableStream);
  }
  throw new AppError('STORAGE_BODY_UNSUPPORTED', 502, 'Storage returned an unsupported body type');
}

function clientConfig(config: AppConfig, endpoint: string): S3ClientConfig {
  const credentials =
    config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY
      ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
      : undefined;
  return {
    region: config.S3_REGION,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    ...(endpoint ? { endpoint } : {}),
    ...(credentials ? { credentials } : {}),
  };
}

export class S3StorageDriver implements StorageDriver {
  readonly kind = 's3' as const;
  private readonly client: S3Client;
  private readonly publicClient: S3Client;
  private readonly bucket: string;

  constructor(private readonly config: AppConfig) {
    this.bucket = config.S3_BUCKET;
    this.client = new S3Client(clientConfig(config, config.S3_ENDPOINT));
    // Presigned URLs are signed against the host the browser will use.
    this.publicClient = new S3Client(clientConfig(config, config.S3_PUBLIC_ENDPOINT || config.S3_ENDPOINT));
  }

  createUpload(key: StorageKey, options?: { contentType?: string; checksumSha256?: string }): UploadSink {
    let sizeBytes = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        sizeBytes += chunk.length;
        callback(null, chunk);
      },
    });

    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: counter,
        ...(options?.contentType ? { ContentType: options.contentType } : {}),
        ...(options?.checksumSha256 ? { ChecksumSHA256: options.checksumSha256 } : {}),
      },
      queueSize: 4,
      partSize: 8 * 1024 * 1024,
      leavePartsOnError: false,
    });

    return {
      writable: counter,
      complete: upload.done().then(() => ({ sizeBytes })),
      abort: async () => {
        counter.destroy();
        await upload.abort().catch(() => undefined);
      },
    };
  }

  async putStream(key: StorageKey, source: Readable, options?: { contentType?: string }): Promise<{ sizeBytes: number }> {
    const upload = this.createUpload(key, options);
    try {
      await pipeline(source as unknown as NodeJS.ReadableStream, upload.writable);
      return await upload.complete;
    } catch (error) {
      await upload.abort();
      throw error;
    }
  }

  async getStream(key: StorageKey, options?: { start?: number; end?: number }) {
    const range =
      options?.start !== undefined || options?.end !== undefined
        ? `bytes=${options.start ?? 0}-${options.end ?? ''}`
        : undefined;
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(range ? { Range: range } : {}),
      }),
    );
    const total = Number(result.ContentLength ?? 0);
    return { stream: toNodeReadable(result.Body), sizeBytes: total };
  }

  async delete(key: StorageKey): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async exists(key: StorageKey): Promise<boolean> {
    try {
      await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: 'bytes=0-0' }));
      return true;
    } catch {
      return false;
    }
  }

  async size(key: StorageKey): Promise<number> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: 'bytes=0-0' }),
    );
    return Number(result.ContentLength ?? 0);
  }

  async presignGet(
    key: StorageKey,
    options: { expiresIn: number; filename?: string; contentType?: string; disposition?: 'attachment' | 'inline' },
  ): Promise<string | null> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(options.filename
        ? { ResponseContentDisposition: contentDispositionHeader(options.filename, options.disposition ?? 'attachment') }
        : {}),
      ...(options.contentType ? { ResponseContentType: options.contentType } : {}),
    });
    return getSignedUrl(this.publicClient, command, { expiresIn: options.expiresIn });
  }

  async ready(): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch {
      return false;
    }
  }

  async *list(prefix: string): AsyncIterable<ListedObject> {
    let token: string | undefined;
    do {
      const result = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }),
      );
      for (const item of result.Contents ?? []) {
        if (!item.Key) continue;
        yield {
          key: item.Key,
          sizeBytes: Number(item.Size ?? 0),
          lastModified: item.LastModified ?? new Date(0),
        };
      }
      token = result.IsTruncated ? result.NextContinuationToken : undefined;
    } while (token);
  }
}
