import {
  normalizeRedisTtlMs,
  RedisLuaExecutor,
  type RedisLuaClientLike,
} from "../../shared/redis-lua.client";
import type {
  LockAcquireResult,
  LockStore,
} from "../interfaces/lock-store.interface";
import type { LocksStorageRegisterOptions } from "../interfaces/locks-storage-register-options.interface";
import type { LocksStorage } from "../storage/locks.storage";

/**
 * Atomic Redis Lua script acquiring a lock and incrementing its monotonic fencing token.
 *
 * - `KEYS[1]`: lock key (`<prefix>:lock:<key>`)
 * - `KEYS[2]`: fencing counter key (`<prefix>:fence:<key>`)
 * - `ARGV[1]`: unique owner token
 * - `ARGV[2]`: lease TTL in milliseconds (64-bit integer)
 *
 * Returns the new positive integer fencing token on acquisition, or `0` if the key
 * is already held by any live lock (including the same owner).
 */
export const LUA_REDIS_LOCK_ACQUIRE = `
if redis.call("SET", KEYS[1], ARGV[1], "NX", "PX", ARGV[2]) then
  return redis.call("INCR", KEYS[2])
end
return 0
`.trim();

/**
 * Atomic Redis Lua script extending a lock's TTL (`PEXPIRE`) only when its stored
 * owner matches the caller's token. Never revives expired locks or extends another node's lock.
 *
 * - `KEYS[1]`: lock key (`<prefix>:lock:<key>`)
 * - `ARGV[1]`: owner token
 * - `ARGV[2]`: new lease TTL in milliseconds
 *
 * Returns `1` if renewed, `0` otherwise.
 */
export const LUA_REDIS_LOCK_RENEW = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
return 0
`.trim();

/**
 * Atomic Redis Lua script deleting a lock only when its stored owner matches the
 * caller's token. Never deletes another node's lock and never resets the fencing counter.
 *
 * - `KEYS[1]`: lock key (`<prefix>:lock:<key>`)
 * - `ARGV[1]`: owner token
 *
 * Returns `1` if released, `0` otherwise.
 */
export const LUA_REDIS_LOCK_RELEASE = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`.trim();

/**
 * Structural Redis client contract compatible with Bun's native `Bun.RedisClient`,
 * `ioredis`, wrappers, and Lua-evaluating test doubles with zero external deps.
 */
export interface RedisLockClientLike extends RedisLuaClientLike {}

export interface RedisLockStoreOptions {
  /**
   * Key prefix namespace applied to lock keys (`<prefix>:lock:<key>`) and fencing
   * counters (`<prefix>:fence:<key>`). Pass `""` to omit the namespace prefix.
   * @default "bunest:locks"
   */
  readonly prefix?: string;
}

const STORE_NAME = "RedisLockStore";
const DEFAULT_PREFIX = "bunest:locks";

/**
 * Production distributed `LockStore` backed by Redis (`Bun.RedisClient` or any
 * structural `RedisLockClientLike`) using atomic Lua scripts for acquisition with
 * monotonic fencing tokens, owner-checked renewal, and owner-checked release.
 *
 * Makes `@OnOneInstance`, `@WithoutOverlapping`, `@WithLock`, `@LeaderElection`,
 * and `Locks.acquire()` / `Locks.withLock()` multi-node safe out of the box.
 */
export class RedisLockStore implements LockStore {
  private readonly prefix: string;
  private readonly lua: RedisLuaExecutor;

  constructor(
    redis: Bun.RedisClient | RedisLockClientLike | string,
    options: RedisLockStoreOptions = {},
  ) {
    this.lua = new RedisLuaExecutor(redis, {
      storeName: STORE_NAME,
      clientTypeName: "RedisLockClientLike",
    });
    this.prefix = options.prefix ?? DEFAULT_PREFIX;
  }

  /**
   * Convenience helper registering this store into `LocksStorage`.
   */
  registerInto(
    storage: LocksStorage,
    options?: LocksStorageRegisterOptions,
  ): void {
    storage.registerSource(this, options);
  }

  async acquire(
    key: string,
    owner: string,
    ttl: number,
  ): Promise<LockAcquireResult> {
    const ttlMs = normalizeRedisTtlMs(STORE_NAME, ttl, "acquire");
    const result = await this.lua.runLua(
      LUA_REDIS_LOCK_ACQUIRE,
      [this.lockKey(key), this.fenceKey(key)],
      [owner, String(ttlMs)],
    );
    const fencingToken = Number(result);
    if (Number.isSafeInteger(fencingToken) && fencingToken >= 1) {
      return { acquired: true, fencingToken };
    }
    return { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const ttlMs = normalizeRedisTtlMs(STORE_NAME, ttl, "renew");
    const result = await this.lua.runLua(
      LUA_REDIS_LOCK_RENEW,
      [this.lockKey(key)],
      [owner, String(ttlMs)],
    );
    return Number(result) === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const result = await this.lua.runLua(
      LUA_REDIS_LOCK_RELEASE,
      [this.lockKey(key)],
      [owner],
    );
    return Number(result) === 1;
  }

  /**
   * Closes the underlying `Bun.RedisClient` if this store created it from a URL
   * string. No-op for externally provided clients or repeated calls.
   */
  close(): Promise<void> {
    return this.lua.close();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  private lockKey(key: string): string {
    return this.prefix.length > 0 ? `${this.prefix}:lock:${key}` : `lock:${key}`;
  }

  private fenceKey(key: string): string {
    return this.prefix.length > 0
      ? `${this.prefix}:fence:${key}`
      : `fence:${key}`;
  }
}
