import type { Readable } from 'node:stream';
import type { StorageKey } from './keys';

export interface StoredObject {
  /** Total size of the object in bytes. */
  sizeBytes: number;
  stream: Readable;
}

export interface UploadSink {
  /** Writable sink the pipeline writes to. */
  writable: NodeJS.WritableStream;
  /** Resolves once the object is fully persisted. */
  complete: Promise<{ sizeBytes: number }>;
  /** Aborts the upload and removes any partial object. Never throws. */
  abort: () => Promise<void>;
}

export interface PutOptions {
  contentType?: string;
  checksumSha256?: string;
}

export interface GetOptions {
  /** Inclusive start byte. */
  start?: number;
  /** Inclusive end byte. */
  end?: number;
}

export interface PresignOptions {
  expiresIn: number;
  filename?: string;
  contentType?: string;
  disposition?: 'attachment' | 'inline';
}

export interface ListedObject {
  key: string;
  sizeBytes: number;
  lastModified: Date;
}

export interface StorageDriver {
  readonly kind: 'local' | 's3' | 'blob';
  createUpload(key: StorageKey, options?: PutOptions): UploadSink;
  putStream(key: StorageKey, source: Readable, options?: PutOptions): Promise<{ sizeBytes: number }>;
  getStream(key: StorageKey, options?: GetOptions): Promise<StoredObject>;
  delete(key: StorageKey): Promise<void>;
  exists(key: StorageKey): Promise<boolean>;
  size(key: StorageKey): Promise<number>;
  /** Returns null when the driver cannot issue presigned URLs (local dev). */
  presignGet(key: StorageKey, options: PresignOptions): Promise<string | null>;
  list(prefix: string): AsyncIterable<ListedObject>;
  ready(): Promise<boolean>;
}
