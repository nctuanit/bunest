import { resolveServerlessBinding } from "@bunest/core";
import type { JsonObject, JsonValue } from "@bunest/core/common";
import type {
  CacheMsetTuple,
  CacheStore,
  CacheTtlOrOptions,
} from "../interfaces/cache.interface";

/** Structural subset of Cloudflare Workers `KVNamespace`. */
export interface CloudflareKvNamespaceLike {
  get(
    key: string,
    options?: { type?: "text" | "json" | "arrayBuffer" | "stream" } | "text" | "json",
  ): Promise<string | ArrayBuffer | ReadableStream | JsonValue | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number; metadata?: JsonObject },
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: {
    prefix?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{
    keys: Array<{ name: string; expiration?: number }>;
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface CloudflareKvCacheStoreOptions {
  /**
   * Direct `KVNamespace` object, dynamic Cloudflare env binding name (e.g. `"CACHE"`),
   * or resolver thunk `() => getServerlessEnv<Env>().CACHE`.
   */
  readonly binding:
    | CloudflareKvNamespaceLike
    | string
    | (() => CloudflareKvNamespaceLike);
  /** Optional key namespace prefix (e.g. `"app:"`). */
  readonly keyPrefix?: string;
  /** Default TTL in milliseconds (`0` = no expiration). Note: Cloudflare KV minimum TTL is 60s. */
  readonly defaultTtlMs?: number;
}

function extractTtlMs(
  ttlMsOrOptions: CacheTtlOrOptions | undefined,
  defaultTtlMs: number,
): number {
  if (ttlMsOrOptions === undefined) return defaultTtlMs;
  if (typeof ttlMsOrOptions === "number") return ttlMsOrOptions;
  return ttlMsOrOptions.ttlMs ?? ttlMsOrOptions.ttl ?? defaultTtlMs;
}

/**
 * Zero-dependency `CacheStore` backed by Cloudflare Workers KV (`KVNamespace`),
 * supporting dynamic per-request `env` binding resolution (`binding: "CACHE"`) (ADR-021).
 */
export class CloudflareKvCacheStore implements CacheStore {
  private readonly keyPrefix: string;
  private readonly defaultTtlMs: number;
  private readonly bindingSource: CloudflareKvCacheStoreOptions["binding"];

  constructor(options: CloudflareKvCacheStoreOptions) {
    this.bindingSource = options.binding;
    this.keyPrefix = options.keyPrefix ?? "";
    this.defaultTtlMs = Math.max(0, options.defaultTtlMs ?? 0);
  }

  private resolveKv(): CloudflareKvNamespaceLike {
    if (typeof this.bindingSource === "string") {
      return resolveServerlessBinding<CloudflareKvNamespaceLike>(
        this.bindingSource,
        "Cloudflare KVNamespace",
      );
    }
    if (typeof this.bindingSource === "function") {
      return this.bindingSource();
    }
    return this.bindingSource;
  }

  private formatKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async get<T = unknown>(key: string): Promise<T | undefined> {
    const kv = this.resolveKv();
    const raw = await kv.get(this.formatKey(key), "text");
    if (raw === null || raw === undefined) {
      return undefined;
    }
    if (typeof raw !== "string") {
      const value: typeof raw | T = raw;
      return value as T;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      const fallback: string | T = raw;
      return fallback as T;
    }
  }

  async set<T>(
    key: string,
    value: T,
    ttlMsOrOptions?: CacheTtlOrOptions,
  ): Promise<void> {
    const kv = this.resolveKv();
    const ttlMs = extractTtlMs(ttlMsOrOptions, this.defaultTtlMs);
    const serialized = JSON.stringify(value);
    const putOpts =
      ttlMs > 0
        ? { expirationTtl: Math.max(60, Math.ceil(ttlMs / 1000)) }
        : undefined;
    await kv.put(this.formatKey(key), serialized, putOpts);
  }

  async del(key: string): Promise<boolean> {
    const kv = this.resolveKv();
    const full = this.formatKey(key);
    const existed = (await kv.get(full, "text")) !== null;
    await kv.delete(full);
    return existed;
  }

  async has(key: string): Promise<boolean> {
    const kv = this.resolveKv();
    const raw = await kv.get(this.formatKey(key), "text");
    return raw !== null && raw !== undefined;
  }

  async keys(prefix = ""): Promise<string[]> {
    const kv = this.resolveKv();
    const fullPrefix = `${this.keyPrefix}${prefix}`;
    const out: string[] = [];
    let cursor: string | undefined;
    while (true) {
      const page = await kv.list({
        prefix: fullPrefix || undefined,
        cursor,
      });
      for (const k of page.keys) {
        out.push(
          this.keyPrefix && k.name.startsWith(this.keyPrefix)
            ? k.name.slice(this.keyPrefix.length)
            : k.name,
        );
      }
      if (page.list_complete || !page.cursor) {
        break;
      }
      cursor = page.cursor;
    }
    return out;
  }

  async mget<T = unknown>(
    keys: readonly string[],
  ): Promise<Array<T | undefined>> {
    return Promise.all(keys.map((k) => this.get<T>(k)));
  }

  async mset<T>(entries: ReadonlyArray<CacheMsetTuple<T>>): Promise<void> {
    await Promise.all(entries.map(([k, v, ttl]) => this.set(k, v, ttl)));
  }

  async mdel(keys: readonly string[]): Promise<number> {
    const results = await Promise.all(keys.map((k) => this.del(k)));
    return results.filter(Boolean).length;
  }

  async deleteByPrefix(prefix: string): Promise<number> {
    const matching = await this.keys(prefix);
    const kv = this.resolveKv();
    await Promise.all(matching.map((k) => kv.delete(this.formatKey(k))));
    return matching.length;
  }

  async reset(): Promise<void> {
    await this.deleteByPrefix("");
  }
}
