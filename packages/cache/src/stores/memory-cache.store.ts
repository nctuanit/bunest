import type {
  CacheMsetTuple,
  CacheStore,
  CacheTtlOrOptions,
} from "../interfaces/cache.interface";

/**
 * Maximum number of oldest entries inspected for expiry on capacity eviction
 * so `set()` stays strictly O(1) even when `maxItems` is very large.
 */
const EVICT_EXPIRED_PROBE_LIMIT = 4;

export interface MemoryCacheStoreOptions {
  /**
   * Maximum number of entries before least-recently-used eviction triggers.
   * @default 1000
   */
  maxItems?: number;
  /**
   * Default TTL in milliseconds when not specified per key (0 = no expiration).
   * @default 0
   */
  defaultTtlMs?: number;
  /**
   * Alias for `defaultTtlMs`.
   */
  ttl?: number;
  /**
   * Periodic unref'd expiry cleanup interval in milliseconds (0 disables background sweep).
   * @default 60_000
   */
  cleanupIntervalMs?: number;
  /**
   * Custom clock function for deterministic testing.
   * @default Date.now
   */
  now?: () => number;
}

interface CacheEntry {
  value: unknown;
  expiresAt?: number;
  tags?: ReadonlySet<string>;
}

/**
 * In-memory O(1) LRU cache store with per-key & default TTL expiration,
 * lazy + periodic unref'd cleanup, prefix deletion, and tag invalidation.
 */
export class MemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly tagIndex = new Map<string, Set<string>>();
  private readonly maxItems: number;
  private readonly defaultTtlMs: number;
  private readonly now: () => number;
  private expiringCount = 0;
  private minExpiresAt = Infinity;
  private cleanupTimer?: ReturnType<typeof setInterval>;

  constructor(options: MemoryCacheStoreOptions = {}) {
    const maxItems = options.maxItems ?? 1000;
    if (!Number.isInteger(maxItems) || maxItems <= 0) {
      throw new RangeError(
        `MemoryCacheStore maxItems must be a positive integer, received ${String(maxItems)}.`,
      );
    }

    this.maxItems = maxItems;
    this.defaultTtlMs = options.defaultTtlMs ?? options.ttl ?? 0;
    this.now = options.now ?? Date.now;

    const cleanupIntervalMs = options.cleanupIntervalMs ?? 60_000;
    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => {
        this.pruneExpired();
      }, cleanupIntervalMs);
      this.cleanupTimer.unref?.();
    }
  }

  get size(): number {
    this.pruneExpired();
    return this.entries.size;
  }

  get<T = unknown>(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }

    if (entry.expiresAt !== undefined && this.now() >= entry.expiresAt) {
      this.deleteEntry(key, entry);
      return undefined;
    }

    // Refresh recency for O(1) LRU
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value as T;
  }

  ttl(key: string): number | null {
    const entry = this.entries.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt === undefined) {
      return null;
    }
    const now = this.now();
    if (now >= entry.expiresAt) {
      this.deleteEntry(key, entry);
      return null;
    }
    return entry.expiresAt - now;
  }

  set<T>(
    key: string,
    value: T,
    ttlMsOrOptions?: CacheTtlOrOptions,
  ): void {
    let effectiveTtl: number;
    let rawTags: readonly string[] | undefined;

    if (ttlMsOrOptions === undefined) {
      effectiveTtl = this.defaultTtlMs;
    } else if (typeof ttlMsOrOptions === "number") {
      effectiveTtl = ttlMsOrOptions;
    } else {
      effectiveTtl =
        ttlMsOrOptions.ttlMs ?? ttlMsOrOptions.ttl ?? this.defaultTtlMs;
      rawTags = ttlMsOrOptions.tags;
    }

    const existing = this.entries.get(key);
    if (existing) {
      this.deleteEntry(key, existing);
    }

    if (effectiveTtl < 0) {
      return;
    }

    let now: number | undefined;
    let expiresAt: number | undefined;
    if (effectiveTtl > 0) {
      now = this.now();
      expiresAt = now + effectiveTtl;
      this.expiringCount += 1;
      if (expiresAt < this.minExpiresAt) {
        this.minExpiresAt = expiresAt;
      }
    }

    let tags: ReadonlySet<string> | undefined;
    if (rawTags !== undefined && rawTags.length > 0) {
      const tagSet = new Set(rawTags);
      tags = tagSet;
      for (const tag of tagSet) {
        let bucket = this.tagIndex.get(tag);
        if (!bucket) {
          bucket = new Set<string>();
          this.tagIndex.set(tag, bucket);
        }
        bucket.add(key);
      }
    }

    const entry: CacheEntry =
      tags !== undefined
        ? { value, expiresAt, tags }
        : { value, expiresAt };

    this.entries.set(key, entry);

    // O(1) capacity enforcement: probe a bounded head window for expired entries
    // only when at least one entry may have expired, then evict LRU head.
    if (this.entries.size > this.maxItems) {
      if (this.expiringCount > 0) {
        const checkNow = now ?? this.now();
        if (checkNow >= this.minExpiresAt) {
          let inspected = 0;
          for (const [candidateKey, candidateEntry] of this.entries) {
            if (
              candidateEntry.expiresAt !== undefined &&
              checkNow >= candidateEntry.expiresAt
            ) {
              this.deleteEntry(candidateKey, candidateEntry);
              if (this.entries.size <= this.maxItems) {
                break;
              }
            }
            inspected += 1;
            if (inspected >= EVICT_EXPIRED_PROBE_LIMIT) {
              break;
            }
          }
        }
      }

      while (this.entries.size > this.maxItems) {
        const oldest = this.entries.entries().next();
        if (oldest.done) {
          break;
        }
        const [oldestKey, oldestEntry] = oldest.value;
        this.deleteEntry(oldestKey, oldestEntry);
      }
    }
  }

  del(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) {
      return false;
    }
    this.deleteEntry(key, entry);
    return true;
  }

  has(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) {
      return false;
    }
    if (entry.expiresAt !== undefined && this.now() >= entry.expiresAt) {
      this.deleteEntry(key, entry);
      return false;
    }
    return true;
  }

  reset(): void {
    this.entries.clear();
    this.tagIndex.clear();
    this.expiringCount = 0;
    this.minExpiresAt = Infinity;
  }

  keys(prefix?: string): string[] {
    this.pruneExpired();
    const out: string[] = [];
    for (const key of this.entries.keys()) {
      if (prefix === undefined || key.startsWith(prefix)) {
        out.push(key);
      }
    }
    return out;
  }

  mget<T = unknown>(keys: readonly string[]): Array<T | undefined> {
    return keys.map((key) => this.get<T>(key));
  }

  mset<T>(entries: ReadonlyArray<CacheMsetTuple<T>>): void {
    for (const [key, value, opts] of entries) {
      this.set(key, value, opts);
    }
  }

  mdel(keys: readonly string[]): number {
    let deleted = 0;
    for (const key of keys) {
      if (this.del(key)) {
        deleted += 1;
      }
    }
    return deleted;
  }

  deleteByPrefix(prefix: string): number {
    const matching = this.keys(prefix);
    return this.mdel(matching);
  }

  invalidateTag(tag: string): number {
    const keys = this.tagIndex.get(tag);
    if (!keys || keys.size === 0) {
      return 0;
    }
    const snapshot = [...keys];
    let deleted = 0;
    for (const key of snapshot) {
      if (this.del(key)) {
        deleted += 1;
      }
    }
    this.tagIndex.delete(tag);
    return deleted;
  }

  pruneExpired(): number {
    if (this.expiringCount === 0) {
      return 0;
    }
    const now = this.now();
    if (now < this.minExpiresAt) {
      return 0;
    }
    let pruned = 0;
    let nextMin = Infinity;
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt !== undefined) {
        if (now >= entry.expiresAt) {
          this.deleteEntry(key, entry);
          pruned += 1;
        } else if (entry.expiresAt < nextMin) {
          nextMin = entry.expiresAt;
        }
      }
    }
    this.minExpiresAt = nextMin;
    return pruned;
  }

  close(): void {
    if (this.cleanupTimer !== undefined) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  disconnect(): void {
    this.close();
  }

  private deleteEntry(key: string, entry: CacheEntry): void {
    this.entries.delete(key);
    if (entry.expiresAt !== undefined) {
      this.expiringCount -= 1;
      if (this.expiringCount === 0) {
        this.minExpiresAt = Infinity;
      }
    }
    if (entry.tags !== undefined) {
      for (const tag of entry.tags) {
        const bucket = this.tagIndex.get(tag);
        if (bucket) {
          bucket.delete(key);
          if (bucket.size === 0) {
            this.tagIndex.delete(tag);
          }
        }
      }
    }
  }
}
