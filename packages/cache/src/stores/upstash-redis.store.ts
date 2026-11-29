import type { JsonValue } from "@bunest/core/common";
import type {
  CacheMsetTuple,
  CacheStore,
  CacheTtlOrOptions,
} from "../interfaces/cache.interface";

export interface UpstashRedisCacheStoreOptions {
  /** Upstash Redis REST endpoint (e.g. `https://us1-example.upstash.io`). */
  readonly url: string;
  /** Upstash Redis REST bearer token. */
  readonly token: string;
  /** Optional key namespace prefix (e.g. `"bunest:"`). */
  readonly keyPrefix?: string;
  /** Default TTL in milliseconds (`0` = no expiration). */
  readonly defaultTtlMs?: number;
  readonly fetchImpl?: typeof fetch;
}

interface UpstashCommandResult<T = JsonValue> {
  readonly result?: T;
  readonly error?: string;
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
 * Zero-dependency HTTP-based `CacheStore` for Upstash Redis REST API, working
 * across Cloudflare Workers, Vercel Functions, AWS Lambda, Deno Deploy, and Bun
 * without persistent TCP connections (ADR-021).
 */
export class UpstashRedisCacheStore implements CacheStore {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly keyPrefix: string;
  private readonly defaultTtlMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: UpstashRedisCacheStoreOptions) {
    this.baseUrl = options.url.replace(/\/+$/, "");
    this.token = options.token;
    this.keyPrefix = options.keyPrefix ?? "";
    this.defaultTtlMs = Math.max(0, options.defaultTtlMs ?? 0);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private formatKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  private async execCommand<T = JsonValue>(
    command: readonly (string | number)[],
  ): Promise<T> {
    const res = await this.fetchImpl(this.baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`Upstash Redis HTTP ${res.status}: ${text}`);
    }
    const body = (await res.json()) as UpstashCommandResult<T>;
    if (body.error) {
      throw new Error(`Upstash Redis error: ${body.error}`);
    }
    return body.result as T;
  }

  private async execPipeline(
    commands: ReadonlyArray<readonly (string | number)[]>,
  ): Promise<UpstashCommandResult[]> {
    const res = await this.fetchImpl(`${this.baseUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`Upstash Redis pipeline HTTP ${res.status}: ${text}`);
    }
    return (await res.json()) as UpstashCommandResult[];
  }

  private decodeValue<T>(raw: string | null | undefined): T | undefined {
    if (raw === null || raw === undefined) return undefined;
    try {
      return JSON.parse(raw) as T;
    } catch {
      const fallback: string | T = raw;
      return fallback as T;
    }
  }

  async get<T = unknown>(key: string): Promise<T | undefined> {
    const raw = await this.execCommand<string | null>([
      "GET",
      this.formatKey(key),
    ]);
    return this.decodeValue<T>(raw);
  }

  async set<T>(
    key: string,
    value: T,
    ttlMsOrOptions?: CacheTtlOrOptions,
  ): Promise<void> {
    const ttlMs = extractTtlMs(ttlMsOrOptions, this.defaultTtlMs);
    const serialized = JSON.stringify(value);
    const cmd: (string | number)[] = ["SET", this.formatKey(key), serialized];
    if (ttlMs > 0) {
      cmd.push("PX", Math.max(1, Math.ceil(ttlMs)));
    }
    await this.execCommand(cmd);
  }

  async del(key: string): Promise<boolean> {
    const count = await this.execCommand<number>(["DEL", this.formatKey(key)]);
    return Number(count) > 0;
  }

  async has(key: string): Promise<boolean> {
    const count = await this.execCommand<number>([
      "EXISTS",
      this.formatKey(key),
    ]);
    return Number(count) > 0;
  }

  async ttl(key: string): Promise<number | null> {
    const ms = await this.execCommand<number>(["PTTL", this.formatKey(key)]);
    return ms >= 0 ? ms : null;
  }

  async mget<T = unknown>(
    keys: readonly string[],
  ): Promise<Array<T | undefined>> {
    if (keys.length === 0) return [];
    const results = await this.execCommand<Array<string | null>>([
      "MGET",
      ...keys.map((k) => this.formatKey(k)),
    ]);
    return (results ?? []).map((raw) => this.decodeValue<T>(raw));
  }

  async mset<T>(entries: ReadonlyArray<CacheMsetTuple<T>>): Promise<void> {
    if (entries.length === 0) return;
    const cmds = entries.map(([k, v, ttlOpt]) => {
      const ttlMs = extractTtlMs(ttlOpt, this.defaultTtlMs);
      const cmd: (string | number)[] = [
        "SET",
        this.formatKey(k),
        JSON.stringify(v),
      ];
      if (ttlMs > 0) {
        cmd.push("PX", Math.max(1, Math.ceil(ttlMs)));
      }
      return cmd;
    });
    const results = await this.execPipeline(cmds);
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      throw new Error(`Upstash Redis pipeline error: ${failed.error}`);
    }
  }

  async mdel(keys: readonly string[]): Promise<number> {
    if (keys.length === 0) return 0;
    const deleted = await this.execCommand<number>([
      "DEL",
      ...keys.map((k) => this.formatKey(k)),
    ]);
    return Number(deleted ?? 0);
  }

  async keys(prefix = ""): Promise<string[]> {
    const match = `${this.keyPrefix}${prefix}*`;
    const found: string[] = [];
    let cursor = "0";
    while (true) {
      const res = await this.execCommand<[string, string[]]>([
        "SCAN",
        cursor,
        "MATCH",
        match,
        "COUNT",
        200,
      ]);
      const nextCursor = String(res?.[0] ?? "0");
      const batch = Array.isArray(res?.[1]) ? res[1] : [];
      for (const k of batch) {
        found.push(
          this.keyPrefix && k.startsWith(this.keyPrefix)
            ? k.slice(this.keyPrefix.length)
            : k,
        );
      }
      if (nextCursor === "0") break;
      cursor = nextCursor;
    }
    return found;
  }

  async deleteByPrefix(prefix: string): Promise<number> {
    const matching = await this.keys(prefix);
    return this.mdel(matching);
  }

  async reset(): Promise<void> {
    if (this.keyPrefix) {
      await this.deleteByPrefix("");
      return;
    }
    await this.execCommand(["FLUSHDB"]);
  }
}
