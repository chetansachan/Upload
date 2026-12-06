import type { AppConfig } from '../config/env';
import { BlobStorageDriver } from './blob.driver';
import { LocalStorageDriver } from './local.driver';
import { S3StorageDriver } from './s3.driver';
import type { StorageDriver } from './types';

export function createStorageDriver(config: AppConfig): StorageDriver {
  if (config.STORAGE_DRIVER === 's3') return new S3StorageDriver(config);
  if (config.STORAGE_DRIVER === 'blob') return new BlobStorageDriver();
  return new LocalStorageDriver(config.STORAGE_LOCAL_DIR);
}

export type { StorageDriver, UploadSink, StoredObject } from './types';
export { keys, isStorageKey, storageKeyOf, type StorageKey } from './keys';
