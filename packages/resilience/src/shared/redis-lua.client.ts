/**
 * Structural Redis client contract compatible with Bun's native `Bun.RedisClient`,
 * `ioredis`, wrappers, and Lua-evaluating test doubles with zero external deps.
 */
export interface RedisLuaClientLike {
  eval?(
    script: string,
    numKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
  evalsha?(
    sha1: string,
    numKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
  scriptLoad?(script: string): Promise<string>;
  send?(command: string, args: string[]): Promise<unknown>;
  close?(): Promise<void> | void;
  quit?(): Promise<unknown>;
}

export interface RedisLuaExecutorConfig {
  readonly storeName: string;
  readonly clientTypeName: string;
}

export function isBunRedisClient(client: unknown): client is Bun.RedisClient {
  return (
    typeof Bun !== "undefined" &&
    typeof Bun.RedisClient === "function" &&
    client instanceof Bun.RedisClient
  );
}

export function normalizeRedisTtlMs(
  storeName: string,
  ttl: number,
  method: string,
): number {
  if (!Number.isFinite(ttl) || ttl <= 0) {
    throw new RangeError(
      `${storeName}.${method}(): ttl must be a positive finite number of milliseconds, got ${String(ttl)}`,
    );
  }
  return Math.max(1, Math.trunc(ttl));
}

/**
 * Shared Redis Lua script executor with SHA caching, automatic `NOSCRIPT`
 * recovery, and owned `Bun.RedisClient` lifecycle management.
 */
export class RedisLuaExecutor {
  private readonly nativeRedis?: Bun.RedisClient;
  private readonly client?: RedisLuaClientLike;
  private readonly ownsClient: boolean;
  private readonly scriptShas = new Map<string, string>();
  private readonly storeName: string;
  private closed = false;

  constructor(
    redis: Bun.RedisClient | RedisLuaClientLike | string,
    config: RedisLuaExecutorConfig,
  ) {
    this.storeName = config.storeName;
    if (typeof redis === "string") {
      if (redis.length === 0) {
        throw new TypeError(
          `${config.storeName}: Redis connection URL must be a non-empty string.`,
        );
      }
      this.nativeRedis = new Bun.RedisClient(redis);
      this.ownsClient = true;
    } else if (isBunRedisClient(redis)) {
      this.nativeRedis = redis;
      this.ownsClient = false;
    } else if (
      redis !== null &&
      typeof redis === "object" &&
      (typeof redis.eval === "function" ||
        typeof redis.send === "function" ||
        (typeof redis.evalsha === "function" &&
          typeof redis.scriptLoad === "function"))
    ) {
      this.client = redis;
      this.ownsClient = false;
    } else {
      throw new TypeError(
        `${config.storeName}: expected a Redis URL string, Bun.RedisClient, or ${config.clientTypeName} supporting eval(), evalsha()+scriptLoad(), or send("EVAL", ...).`,
      );
    }
  }

  async runLua(
    script: string,
    keys: readonly string[],
    args: ReadonlyArray<string | number>,
  ): Promise<unknown> {
    if (this.nativeRedis) {
      return await this.nativeRedis.send("EVAL", [
        script,
        String(keys.length),
        ...keys,
        ...args.map(String),
      ]);
    }

    const client = this.client!;
    if (
      typeof client.evalsha === "function" &&
      typeof client.scriptLoad === "function"
    ) {
      let sha = this.scriptShas.get(script);
      if (!sha) {
        sha = await client.scriptLoad(script);
        this.scriptShas.set(script, sha);
      }
      try {
        return await client.evalsha(sha, keys.length, ...keys, ...args);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes("NOSCRIPT")) {
          throw err;
        }
        this.scriptShas.delete(script);
        if (typeof client.eval === "function") {
          return await client.eval(script, keys.length, ...keys, ...args);
        }
        const reloaded = await client.scriptLoad(script);
        this.scriptShas.set(script, reloaded);
        return await client.evalsha(reloaded, keys.length, ...keys, ...args);
      }
    }

    if (typeof client.eval === "function") {
      return await client.eval(script, keys.length, ...keys, ...args);
    }

    if (typeof client.send === "function") {
      return await client.send("EVAL", [
        script,
        String(keys.length),
        ...keys,
        ...args.map(String),
      ]);
    }

    throw new TypeError(
      `${this.storeName}: client does not support eval(), evalsha()+scriptLoad(), or send("EVAL", ...).`,
    );
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    if (this.ownsClient && this.nativeRedis) {
      this.nativeRedis.close();
    }
  }
}
