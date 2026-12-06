export interface SignedUrlEntry {
  url: string;
  expiresAt: number;
}

export class SignedUrlCache {
  private readonly entries = new Map<string, SignedUrlEntry>();
  private readonly safetyMs: number;

  constructor(safetyMs = 30_000) {
    this.safetyMs = safetyMs;
  }

  get(key: string, now = Date.now()): SignedUrlEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt - this.safetyMs <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  set(key: string, entry: SignedUrlEntry): void {
    this.entries.set(key, entry);
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

export const signedUrlCache = new SignedUrlCache();
