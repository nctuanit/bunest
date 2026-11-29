import {
  Inject,
  Injectable,
  Optional,
  type OnApplicationShutdown,
  type OnModuleDestroy,
} from "@bunest/core";
import type {
  ThrottlerStorage,
  ThrottlerStorageOptions,
  ThrottlerStorageRecord,
} from "./throttler.interface";

export const DEFAULT_SWEEP_INTERVAL = 60_000;

export const MEMORY_THROTTLER_SWEEP_MS = Symbol.for(
  "bunest:security:memory_throttler_sweep_ms",
);

const COMPACTION_HEAD_THRESHOLD = 256;

interface BucketEntry {
  hits: number[];
  head: number;
  blockedUntil: number;
  expiresAt: number;
  isBlocked: boolean;
  throttlerName: string;
  totalHits: number;
  extraThrottlerHits?: Map<string, number>;
}

/**
 * In-memory sliding-window throttler storage with automatic TTL sweep
 * using an unref'd timer so tests and short-lived scripts never hang.
 */
@Injectable()
export class MemoryThrottlerStorage
  implements ThrottlerStorage, OnModuleDestroy, OnApplicationShutdown
{
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly timeOrigin = Date.now() - performance.now();
  private sweepTimer?: ReturnType<typeof setInterval>;
  private destroyed = false;
  protected readonly sweepIntervalMs: number;

  constructor(
    @Optional()
    @Inject(MEMORY_THROTTLER_SWEEP_MS)
    sweepIntervalMs = DEFAULT_SWEEP_INTERVAL,
  ) {
    this.sweepIntervalMs = sweepIntervalMs;
    queueMicrotask(() => {
      if (this.destroyed || this.sweepTimer !== undefined) {
        return;
      }
      if (this.sweepIntervalMs > 0) {
        this.sweepTimer = setInterval(
          () => this.sweepExpired(),
          this.sweepIntervalMs,
        );
        if (
          typeof this.sweepTimer === "object" &&
          this.sweepTimer !== null &&
          "unref" in this.sweepTimer &&
          typeof this.sweepTimer.unref === "function"
        ) {
          this.sweepTimer.unref();
        }
      }
    });
  }

  private now(): number {
    return this.timeOrigin + performance.now();
  }

  get storage(): Map<string, ThrottlerStorageOptions> {
    const view = new Map<string, ThrottlerStorageOptions>();
    for (const [key, bucket] of this.buckets.entries()) {
      const totalHits =
        bucket.extraThrottlerHits !== undefined
          ? new Map(bucket.extraThrottlerHits)
          : new Map<string, number>([[bucket.throttlerName, bucket.totalHits]]);
      view.set(key, {
        totalHits,
        expiresAt: bucket.expiresAt,
        isBlocked: bucket.isBlocked,
        blockExpiresAt: bucket.blockedUntil,
      });
    }
    return view;
  }

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration = 0,
    throttlerName = "default",
  ): ThrottlerStorageRecord {
    const now = this.now();
    const windowMs = Math.max(1, ttl);
    let bucket = this.buckets.get(key);

    if (!bucket) {
      bucket = {
        hits: [],
        head: 0,
        blockedUntil: 0,
        expiresAt: now + windowMs,
        isBlocked: false,
        throttlerName,
        totalHits: 0,
      };
      this.buckets.set(key, bucket);
    }

    if (bucket.head > bucket.hits.length) {
      bucket.head = 0;
    }

    // Check active block window first
    if (bucket.blockedUntil > now) {
      const totalHits = bucket.hits.length - bucket.head + 1;
      this.recordBucketStats(bucket, throttlerName, totalHits, true);
      return {
        totalHits,
        timeToExpire: Math.ceil(Math.max(1, bucket.expiresAt - now) / 1000),
        isBlocked: true,
        timeToBlockExpire: Math.ceil(
          Math.max(1, bucket.blockedUntil - now) / 1000,
        ),
      };
    }

    // Once a block window has elapsed, clear pre-block hits so the next request
    // starts a fresh window instead of immediately re-blocking.
    if (bucket.blockedUntil > 0 && bucket.blockedUntil <= now) {
      bucket.blockedUntil = 0;
      bucket.hits.length = 0;
      bucket.head = 0;
    }

    // Prune timestamps outside the sliding window [now - windowMs, now]
    const cutoff = now - windowMs;
    const hits = bucket.hits;
    const len = hits.length;
    let head = bucket.head;
    if (head < len && (hits[head] ?? 0) <= cutoff) {
      if ((hits[len - 1] ?? 0) <= cutoff) {
        hits.length = 0;
        head = 0;
        bucket.head = 0;
      } else {
        let low = head + 1;
        let high = len - 1;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if ((hits[mid] ?? 0) <= cutoff) {
            low = mid + 1;
          } else {
            high = mid;
          }
        }
        head = low;
        if (head >= COMPACTION_HEAD_THRESHOLD && head * 2 >= len) {
          bucket.hits = hits.slice(head);
          head = 0;
        }
        bucket.head = head;
      }
    }

    const activeHits = bucket.hits.length - bucket.head;

    // If already at or over limit, do NOT pollute sliding window with rejected hit timestamps
    if (activeHits >= limit) {
      const oldestHit = bucket.hits[bucket.head] ?? now;
      const timeToExpireMs = Math.min(
        windowMs,
        Math.max(1, oldestHit + windowMs - now),
      );
      const timeToExpire = Math.ceil(timeToExpireMs / 1000);
      let timeToBlockExpire = timeToExpire;

      if (blockDuration > 0) {
        bucket.blockedUntil = now + blockDuration;
        bucket.expiresAt = Math.max(bucket.expiresAt, bucket.blockedUntil);
        timeToBlockExpire = Math.ceil(blockDuration / 1000);
      }

      const totalHits = activeHits + 1;
      this.recordBucketStats(bucket, throttlerName, totalHits, true);
      return {
        totalHits,
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire,
      };
    }

    bucket.hits.push(now);
    const totalHits = bucket.hits.length - bucket.head;
    const oldestHit = bucket.hits[bucket.head] ?? now;
    const timeToExpireMs = Math.min(
      windowMs,
      Math.max(1, oldestHit + windowMs - now),
    );
    const timeToExpire = Math.ceil(timeToExpireMs / 1000);
    bucket.expiresAt = Math.max(now + windowMs, bucket.blockedUntil);

    this.recordBucketStats(bucket, throttlerName, totalHits, false);
    return {
      totalHits,
      timeToExpire,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  clear(): void {
    this.buckets.clear();
  }

  sweepExpired(now = this.now()): void {
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.expiresAt <= now && bucket.blockedUntil <= now) {
        this.buckets.delete(key);
      }
    }
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.sweepTimer !== undefined) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = undefined;
    }
    this.buckets.clear();
  }

  onApplicationShutdown(): void {
    this.onModuleDestroy();
  }

  private recordBucketStats(
    bucket: BucketEntry,
    throttlerName: string,
    totalHits: number,
    isBlocked: boolean,
  ): void {
    bucket.isBlocked = isBlocked;
    if (bucket.extraThrottlerHits !== undefined) {
      bucket.extraThrottlerHits.set(throttlerName, totalHits);
      return;
    }
    if (bucket.throttlerName === throttlerName || bucket.throttlerName === "") {
      bucket.throttlerName = throttlerName;
      bucket.totalHits = totalHits;
      return;
    }
    bucket.extraThrottlerHits = new Map<string, number>([
      [bucket.throttlerName, bucket.totalHits],
      [throttlerName, totalHits],
    ]);
  }
}

export { MemoryThrottlerStorage as ThrottlerStorageService };
