import type { SourceCache } from '../domain/source.js';

export interface MemoryCacheOptions {
  defaultTtlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

interface CacheEntry {
  value: unknown;
  insertedAt: number;
  expiresAt: number;
}

export class MemoryCache implements SourceCache {
  readonly #defaultTtlMs: number;
  readonly #maxEntries: number;
  readonly #now: () => number;
  readonly #entries = new Map<string, CacheEntry>();

  constructor(options: MemoryCacheOptions = {}) {
    this.#defaultTtlMs = options.defaultTtlMs ?? 5_000;
    this.#maxEntries = options.maxEntries ?? 500;
    this.#now = options.now ?? Date.now;
  }

  get<T>(key: string): T | undefined {
    const entry = this.#entries.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs = this.#defaultTtlMs): void {
    const now = this.#now();
    this.#entries.delete(key);
    this.#entries.set(key, {
      value,
      insertedAt: now,
      expiresAt: ttlMs > 0 ? now + ttlMs : Number.POSITIVE_INFINITY,
    });
    this.#evict();
  }

  delete(key: string): boolean {
    return this.#entries.delete(key);
  }

  clear(): void {
    this.#entries.clear();
  }

  get size(): number {
    this.#prune();
    return this.#entries.size;
  }

  #evict(): void {
    this.#prune();
    if (this.#maxEntries <= 0) {
      return;
    }
    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next().value as string | undefined;
      if (!oldest) {
        break;
      }
      this.#entries.delete(oldest);
    }
  }

  #prune(): void {
    const now = this.#now();
    for (const [key, entry] of this.#entries) {
      if (entry.expiresAt <= now) {
        this.#entries.delete(key);
      }
    }
  }
}
