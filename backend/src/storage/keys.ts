import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { isUuid } from '../shared/ids';

declare const brand: unique symbol;

export type StorageKey = string & { readonly [brand]: 'StorageKey' };

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function mint(key: string): StorageKey {
  const segments = key.split('/');
  if (segments.length === 0) throw new Error('Empty storage key');
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || segment === '.' || segment === '..') {
      throw new Error(`Unsafe storage key segment: ${JSON.stringify(segment)}`);
    }
  }
  if (key.length > 512) throw new Error('Storage key too long');
  return key as StorageKey;
}

function requireUuid(value: string, label: string): string {
  if (!isUuid(value)) throw new Error(`Invalid ${label}: ${value}`);
  return value;
}

/**
 * The ONLY place storage keys are minted. A user-supplied string can never
 * reach the storage layer because StorageKey is branded.
 */
export const keys = {
  original(ownerId: string, fileId: string): StorageKey {
    return mint(`uploads/${requireUuid(ownerId, 'ownerId')}/${requireUuid(fileId, 'fileId')}/original`);
  },
  artifact(fileId: string, kind: string, variant: string, ext: string): StorageKey {
    const safeKind = kind.replace(/[^a-z0-9_-]/gi, '');
    const safeVariant = variant.replace(/[^a-z0-9_-]/gi, '');
    const safeExt = ext.replace(/[^a-z0-9]/gi, '');
    if (!safeKind || !safeVariant || !safeExt) throw new Error('Invalid artifact key parts');
    return mint(`artifacts/${requireUuid(fileId, 'fileId')}/${safeKind}_${safeVariant}.${safeExt}`);
  },
  temp(fileId: string): StorageKey {
    return mint(`tmp/${requireUuid(fileId, 'fileId')}/${randomUUID()}`);
  },
};

export function isStorageKey(value: unknown): value is StorageKey {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return false;
  return value.split('/').every((segment) => SEGMENT.test(segment) && segment !== '.' && segment !== '..');
}

export function storageKeyOf(value: string): StorageKey {
  if (!isStorageKey(value)) throw new Error(`Invalid storage key: ${value}`);
  return value;
}

export type { Readable };
