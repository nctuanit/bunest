import { afterEach, describe, expect, it } from "bun:test";
import { Injectable } from "@bunest/core";
import { Test } from "@bunest/testing";
import { waitUntil } from "../_helpers";
import {
  InjectQueue,
  JobTimeoutError,
  MemoryQueueDriver,
  OnQueueEvent,
  Process,
  Processor,
  Queue,
  QueueModule,
  RedisQueueDriver,
  calculateBackoffDelay,
  type Job,
  type RedisQueueClientLike,
} from "../../src/queues/index";

/**
 * Faithful in-memory mock implementing `RedisQueueClientLike` for testing `RedisQueueDriver`.
 */
class MockRedisQueueClient implements RedisQueueClientLike {
  private readonly hashes = new Map<string, Map<string, string>>();
  private readonly zsets = new Map<string, Map<string, number>>();
  private readonly sets = new Map<string, Set<string>>();
  private readonly lists = new Map<string, string[]>();
  private readonly strings = new Map<string, string>();
  public quitCalled = false;

  async hset(key: string, field: string, value: string): Promise<number> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map();
      this.hashes.set(key, map);
    }
    const isNew = !map.has(field);
    map.set(field, value);
    return isNew ? 1 : 0;
  }

  async hget(key: string, field: string): Promise<string | null> {
    return this.hashes.get(key)?.get(field) ?? null;
  }

  async hdel(key: string, ...fields: string[]): Promise<number> {
    const map = this.hashes.get(key);
    if (!map) return 0;
    let deleted = 0;
    for (const f of fields) {
      if (map.delete(f)) deleted++;
    }
    return deleted;
  }

  async zadd(key: string, score: number, member: string): Promise<number> {
    let zset = this.zsets.get(key);
    if (!zset) {
      zset = new Map();
      this.zsets.set(key, zset);
    }
    const isNew = !zset.has(member);
    zset.set(member, score);
    return isNew ? 1 : 0;
  }

  async zrange(key: string, start: number, stop: number): Promise<string[]> {
    const zset = this.zsets.get(key);
    if (!zset) return [];
    const sorted = [...zset.entries()].sort((a, b) => a[1] - b[1]);
    const end = stop < 0 ? sorted.length + stop + 1 : stop + 1;
    return sorted.slice(start, end).map(([member]) => member);
  }

  async zrangebyscore(
    key: string,
    min: number | string,
    max: number | string,
  ): Promise<string[]> {
    const zset = this.zsets.get(key);
    if (!zset) return [];
    const minVal = min === "-inf" ? -Infinity : Number(min);
    const maxVal = max === "+inf" ? Infinity : Number(max);
    return [...zset.entries()]
      .filter(([, score]) => score >= minVal && score <= maxVal)
      .sort((a, b) => a[1] - b[1])
      .map(([member]) => member);
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    const zset = this.zsets.get(key);
    if (!zset) return 0;
    let removed = 0;
    for (const m of members) {
      if (zset.delete(m)) removed++;
    }
    return removed;
  }

  async zcard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    let set = this.sets.get(key);
    if (!set) {
      set = new Set();
      this.sets.set(key, set);
    }
    let added = 0;
    for (const m of members) {
      if (!set.has(m)) {
        set.add(m);
        added++;
      }
    }
    return added;
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key);
    if (!set) return 0;
    let removed = 0;
    for (const m of members) {
      if (set.delete(m)) removed++;
    }
    return removed;
  }

  async scard(key: string): Promise<number> {
    return this.sets.get(key)?.size ?? 0;
  }

  async rpush(key: string, ...values: string[]): Promise<number> {
    let list = this.lists.get(key);
    if (!list) {
      list = [];
      this.lists.set(key, list);
    }
    list.push(...values);
    return list.length;
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const list = this.lists.get(key) ?? [];
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    return list.slice(start, end);
  }

  async lrem(key: string, count: number, value: string): Promise<number> {
    const list = this.lists.get(key);
    if (!list) return 0;
    let removed = 0;
    for (let i = 0; i < list.length;) {
      if (list[i] === value && (count === 0 || removed < Math.abs(count))) {
        list.splice(i, 1);
        removed++;
      } else {
        i++;
      }
    }
    return removed;
  }

  async llen(key: string): Promise<number> {
    return this.lists.get(key)?.length ?? 0;
  }

  async incr(key: string): Promise<number> {
    const next = Number(this.strings.get(key) ?? 0) + 1;
    this.strings.set(key, String(next));
    return next;
  }

  async get(key: string): Promise<string | null> {
    return this.strings.get(key) ?? null;
  }

  async quit(): Promise<void> {
    this.quitCalled = true;
  }
}

describe("Queue & MemoryQueueDriver", () => {
  const queues: Queue<any, any>[] = [];
  const track = <T, R>(q: Queue<T, R>): Queue<T, R> => {
    queues.push(q);
    return q;
  };

  afterEach(async () => {
    while (queues.length > 0) {
      await queues.pop()!.close();
    }
  });

  it("calculates fixed and exponential backoff delays with caps and jitter", () => {
    expect(calculateBackoffDelay({ type: "fixed", delayMs: 100 }, 1)).toBe(100);
    expect(calculateBackoffDelay({ type: "fixed", delayMs: 100 }, 4)).toBe(100);

    expect(calculateBackoffDelay({ type: "exponential", delayMs: 50 }, 1)).toBe(
      50,
    );
    expect(calculateBackoffDelay({ type: "exponential", delayMs: 50 }, 2)).toBe(
      100,
    );
    expect(
      calculateBackoffDelay(
        { type: "exponential", delayMs: 50, maxDelayMs: 120 },
        3,
      ),
    ).toBe(120);

    // Deterministic jitter bounds
    expect(
      calculateBackoffDelay(
        { type: "fixed", delayMs: 100, jitter: 0.2 },
        1,
        () => 0,
      ),
    ).toBe(80);
    expect(
      calculateBackoffDelay(
        { type: "fixed", delayMs: 100, jitter: 0.2 },
        1,
        () => 1,
      ),
    ).toBe(120);
  });

  it("processes jobs in priority order with FIFO tie-breaking", async () => {
    const q = track(
      new Queue<{ label: string }, string>({ name: "prio", concurrency: 1 }),
    );
    q.pause();

    await q.add("work", { label: "normal-1" }, { priority: 0 });
    await q.add("work", { label: "low" }, { priority: -5 });
    await q.add("work", { label: "high-1" }, { priority: 10 });
    await q.add("work", { label: "normal-2" }, { priority: 0 });
    await q.add("work", { label: "high-2" }, { priority: 10 });

    const order: string[] = [];
    q.process("work", (job) => {
      order.push(job.data.label);
      return job.data.label;
    });

    q.resume();
    await waitUntil(() => order.length === 5);

    expect(order).toEqual(["high-1", "high-2", "normal-1", "normal-2", "low"]);
  });

  it("schedules delayed jobs and executes them after delayMs", async () => {
    const q = track(new Queue<{ msg: string }, string>({ name: "delayed" }));
    let executedAt = 0;
    const enqueuedAt = Date.now();

    q.process("notify", (job) => {
      executedAt = Date.now();
      return job.data.msg;
    });

    const job = await q.add("notify", { msg: "later" }, { delayMs: 45 });
    expect(job.status).toBe("delayed");

    await waitUntil(() => executedAt > 0);
    expect(executedAt - enqueuedAt).toBeGreaterThanOrEqual(30);

    const completed = await q.getJob(job.id);
    expect(completed?.status).toBe("completed");
    expect(completed?.returnValue).toBe("later");
  });

  it("enforces concurrency limit strictly under parallel load", async () => {
    const q = track(
      new Queue<{ id: number }, number>({ name: "conc", concurrency: 2 }),
    );
    let current = 0;
    let peak = 0;
    let done = 0;

    q.process("task", async (job) => {
      current++;
      if (current > peak) peak = current;
      await Bun.sleep(20);
      current--;
      done++;
      return job.data.id;
    });

    await q.addBulk([
      { name: "task", data: { id: 1 } },
      { name: "task", data: { id: 2 } },
      { name: "task", data: { id: 3 } },
      { name: "task", data: { id: 4 } },
      { name: "task", data: { id: 5 } },
      { name: "task", data: { id: 6 } },
    ]);

    await waitUntil(() => done === 6);
    expect(peak).toBe(2);
    expect(current).toBe(0);
  });

  it("deduplicates jobs by idempotencyKey without running duplicate work", async () => {
    const q = track(new Queue<{ orderId: string }, string>({ name: "idemp" }));
    q.pause();

    const j1 = await q.add(
      "charge",
      { orderId: "ord_1" },
      { idempotencyKey: "charge:ord_1" },
    );
    const j2 = await q.add(
      "charge",
      { orderId: "ord_1" },
      { idempotencyKey: "charge:ord_1" },
    );
    expect(j2.id).toBe(j1.id);

    let runs = 0;
    q.process("charge", (job) => {
      runs++;
      return `charged:${job.data.orderId}`;
    });
    q.resume();

    await waitUntil(() => runs === 1);
    await Bun.sleep(20);

    // Enqueue again after completion -> still returns existing job, no re-run
    const j3 = await q.add(
      "charge",
      { orderId: "ord_1" },
      { idempotencyKey: "charge:ord_1" },
    );
    expect(j3.id).toBe(j1.id);
    await Bun.sleep(20);
    expect(runs).toBe(1);
  });

  it("retries transient faults with exponential backoff until success", async () => {
    const q = track(new Queue<{ n: number }, string>({ name: "retry" }));
    const attemptTimestamps: number[] = [];
    const failedEvents: number[] = [];
    let completedResult: unknown;

    q.on("failed", (job) => {
      failedEvents.push(job.attemptsMade);
    });
    q.on("completed", (_job, result) => {
      completedResult = result;
    });

    q.process("flaky", () => {
      attemptTimestamps.push(Date.now());
      if (attemptTimestamps.length < 3) {
        throw new Error(`transient-${attemptTimestamps.length}`);
      }
      return "recovered";
    });

    const job = await q.add(
      "flaky",
      { n: 1 },
      {
        attempts: 3,
        backoff: { type: "exponential", delayMs: 20 },
      },
    );

    await waitUntil(() => completedResult === "recovered");
    expect(attemptTimestamps).toHaveLength(3);
    expect(failedEvents).toEqual([1, 2]);
    // 2nd backoff (~40ms) should be >= 1st backoff (~20ms) minus timer slack
    const gap1 = attemptTimestamps[1]! - attemptTimestamps[0]!;
    const gap2 = attemptTimestamps[2]! - attemptTimestamps[1]!;
    expect(gap1).toBeGreaterThanOrEqual(10);
    expect(gap2).toBeGreaterThanOrEqual(25);

    const finalJob = await q.getJob(job.id);
    expect(finalJob?.status).toBe("completed");
    expect(finalJob?.returnValue).toBe("recovered");
  });

  it("moves permanently failing jobs to DLQ and supports manual retryDeadLetter()", async () => {
    const q = track(new Queue<{ fail: boolean }, string>({ name: "dlq" }));
    let shouldFail = true;
    const dlqEvents: string[] = [];

    q.on("dead-letter", (job) => {
      dlqEvents.push(job.id);
    });

    q.process("export", () => {
      if (shouldFail) {
        throw new Error("permanent-failure");
      }
      return "exported-ok";
    });

    const job = await q.add(
      "export",
      { fail: true },
      { attempts: 2, backoff: { type: "fixed", delayMs: 10 } },
    );

    await waitUntil(() => dlqEvents.length === 1);

    const dlqJobs = await q.getDeadLetterJobs();
    expect(dlqJobs).toHaveLength(1);
    expect(dlqJobs[0]!.id).toBe(job.id);
    expect(dlqJobs[0]!.status).toBe("dead-letter");
    expect(dlqJobs[0]!.failedReason).toBe("permanent-failure");
    expect(dlqJobs[0]!.attemptsMade).toBe(2);

    // Fix fault and retry from DLQ
    shouldFail = false;
    const retried = await q.retryDeadLetter(job.id);
    expect(retried).not.toBeNull();

    await waitUntil(
      async () => (await q.getJob(job.id))?.status === "completed",
    );
    expect((await q.getJob(job.id))?.returnValue).toBe("exported-ok");
    expect(await q.getDeadLetterJobs()).toHaveLength(0);
  });

  it("enforces per-job timeoutMs and sends timed-out job to DLQ", async () => {
    const q = track(new Queue<unknown, string>({ name: "timeout" }));
    let failureErr: unknown;

    q.on("dead-letter", (_job, err) => {
      failureErr = err;
    });

    q.process("slow", async () => {
      await Bun.sleep(200);
      return "too-late";
    });

    const job = await q.add("slow", {}, { attempts: 1, timeoutMs: 25 });
    await waitUntil(() => failureErr !== undefined);

    expect(failureErr).toBeInstanceOf(JobTimeoutError);
    expect((await q.getJob(job.id))?.status).toBe("dead-letter");
  });

  it("integrates QueueModule, @Processor/@Process/@OnQueueEvent, and gracefully drains on app.close()", async () => {
    const completed: string[] = [];
    let inFlightFinished = false;
    let startedInFlight = false;

    @Processor("emails", { concurrency: 2 })
    class EmailProcessor {
      @Process("welcome")
      async handleWelcome(job: Job<{ to: string; delay?: number }>) {
        startedInFlight = true;
        if (job.data.delay) {
          await Bun.sleep(job.data.delay);
        }
        inFlightFinished = true;
        return `sent:${job.data.to}`;
      }

      @OnQueueEvent("completed")
      onCompleted(_job: Job, result: string) {
        completed.push(result);
      }
    }

    @Injectable()
    class MailProducer {
      constructor(
        @InjectQueue("emails")
        public readonly queue: Queue<{ to: string; delay?: number }, string>,
      ) {}
    }

    const mod = await Test.createTestingModule({
      imports: [
        QueueModule.forRoot({ driver: new MemoryQueueDriver() }),
        QueueModule.registerQueue({ name: "emails" }),
      ],
      providers: [EmailProcessor, MailProducer],
    }).compile();

    const app = mod.createBunestApplication();
    await app.init();

    const producer = mod.get(MailProducer);
    await producer.queue.add("welcome", { to: "ada@bunest.dev", delay: 60 });
    // Also enqueue a far-future delayed job to verify its timer is cleared on shutdown
    await producer.queue.add(
      "welcome",
      { to: "never@bunest.dev" },
      { delayMs: 60_000 },
    );

    await waitUntil(() => startedInFlight);
    expect(inFlightFinished).toBe(false);

    // Graceful close must wait for in-flight job to complete and not hang on the 60s delayed job!
    await app.close();
    expect(inFlightFinished).toBe(true);
    expect(completed).toEqual(["sent:ada@bunest.dev"]);
    expect(producer.queue.isClosed).toBe(true);
    await expect(
      producer.queue.add("welcome", { to: "after-close@bunest.dev" }),
    ).rejects.toThrow(/closed/i);
  });

  it("runs full Queue lifecycle on RedisQueueDriver with mock Redis client", async () => {
    const mockRedis = new MockRedisQueueClient();
    const driver = new RedisQueueDriver(mockRedis, { prefix: "testq" });
    const q = track(
      new Queue<{ value: number }, number>({
        name: "math",
        driver,
        concurrency: 1,
      }),
    );

    q.pause();
    const first = await q.add(
      "double",
      { value: 5 },
      { idempotencyKey: "dup:5", priority: 1 },
    );
    const dup = await q.add(
      "double",
      { value: 5 },
      { idempotencyKey: "dup:5", priority: 1 },
    );
    expect(dup.id).toBe(first.id);

    const highPrio = await q.add("double", { value: 10 }, { priority: 20 });
    const failing = await q.add(
      "fail",
      { value: 0 },
      { attempts: 1, priority: 0 },
    );

    const results: number[] = [];
    q.process("double", (job) => {
      const doubled = job.data.value * 2;
      results.push(doubled);
      return doubled;
    });
    q.process("fail", () => {
      throw new Error("redis-job-fail");
    });

    q.resume();
    await waitUntil(async () => (await q.getDeadLetterJobs()).length === 1);

    expect(results).toEqual([20, 10]); // highPrio ran first!
    expect((await q.getJob(highPrio.id))?.returnValue).toBe(20);
    expect((await q.getJob(failing.id))?.status).toBe("dead-letter");

    const counts = await q.getCounts();
    expect(counts.completed).toBe(2);
    expect(counts.deadLetter).toBe(1);

    await q.close();
    await driver.close();
    expect(mockRedis.quitCalled).toBe(true);
  });

  it("persists attemptsMade in RedisQueueDriver so retries converge to DLQ and can be manually retried", async () => {
    const mockRedis = new MockRedisQueueClient();
    const driver = new RedisQueueDriver(mockRedis, { prefix: "dlqtest" });
    const q = track(
      new Queue<{ key: string }, string>({
        name: "redis-dlq",
        driver,
        concurrency: 1,
      }),
    );

    let runs = 0;
    let shouldFail = true;
    const dlqIds: string[] = [];

    q.on("dead-letter", (job) => {
      dlqIds.push(job.id);
    });

    q.process("flaky-redis", () => {
      runs++;
      if (shouldFail) {
        throw new Error(`redis-fail-${runs}`);
      }
      return "redis-recovered";
    });

    const job = await q.add(
      "flaky-redis",
      { key: "k1" },
      { attempts: 2, backoff: { type: "fixed", delayMs: 10 } },
    );

    await waitUntil(() => dlqIds.length === 1);
    await Bun.sleep(30); // Ensure it did NOT keep retrying after reaching DLQ

    expect(runs).toBe(2);
    const dlqJobs = await q.getDeadLetterJobs();
    expect(dlqJobs).toHaveLength(1);
    expect(dlqJobs[0]!.id).toBe(job.id);
    expect(dlqJobs[0]!.attemptsMade).toBe(2);
    expect(dlqJobs[0]!.status).toBe("dead-letter");

    // Manual retry from DLQ succeeds
    shouldFail = false;
    await q.retryDeadLetter(job.id);
    await waitUntil(
      async () => (await q.getJob(job.id))?.status === "completed",
    );
    expect((await q.getJob(job.id))?.returnValue).toBe("redis-recovered");
    expect(runs).toBe(3);

    await q.close();
    await driver.close();
  });

  it("handles high-volume MemoryQueueDriver heap scheduling, delayed min-heap stale entries, DLQ Set dedup, and rate-limit ring compaction", async () => {
    const driver = new MemoryQueueDriver();
    const baseNow = Date.now();

    // 1. Mixed priorities + FIFO tie-breaking across 1,000 jobs
    for (let i = 0; i < 1_000; i += 1) {
      await driver.enqueue("heap-q", {
        id: `j-${i}`,
        queueName: "heap-q",
        name: "work",
        data: i,
        priority: i % 5,
        maxAttempts: 1,
        attemptsMade: 0,
        status: "waiting",
        removeOnComplete: true,
        createdAt: baseNow,
        processAfter: baseNow,
        stacktrace: [],
      });
    }

    let prevPriority = Infinity;
    let prevIndexWithinPriority = -1;
    let popped = 0;
    while (true) {
      const job = await driver.dequeue<number>("heap-q", baseNow);
      if (!job) break;
      popped += 1;
      if (job.priority !== prevPriority) {
        expect(job.priority).toBeLessThan(prevPriority);
        prevPriority = job.priority;
        prevIndexWithinPriority = -1;
      }
      expect(job.data).toBeGreaterThan(prevIndexWithinPriority);
      prevIndexWithinPriority = job.data;
    }
    expect(popped).toBe(1_000);

    // 2. Delayed min-heap: earliest timestamp + stale entry cleanup when earliest moved to DLQ
    const future = baseNow + 60_000;
    await driver.enqueue("delayed-q", {
      id: "d-late",
      queueName: "delayed-q",
      name: "w",
      data: 2,
      priority: 0,
      maxAttempts: 1,
      attemptsMade: 0,
      status: "delayed",
      removeOnComplete: false,
      createdAt: baseNow,
      processAfter: future + 5_000,
      stacktrace: [],
    });
    await driver.enqueue("delayed-q", {
      id: "d-early",
      queueName: "delayed-q",
      name: "w",
      data: 1,
      priority: 0,
      maxAttempts: 1,
      attemptsMade: 0,
      status: "delayed",
      removeOnComplete: false,
      createdAt: baseNow,
      processAfter: future + 1_000,
      stacktrace: [],
    });

    expect(await driver.getNextDelayedTimestamp("delayed-q")).toBe(future + 1_000);
    // Moving d-early to DLQ lazily invalidates it; next timestamp advances to d-late
    await driver.moveToDeadLetter("delayed-q", "d-early", "cancelled");
    await driver.moveToDeadLetter("delayed-q", "d-early", "duplicate");
    expect((await driver.getDeadLetterJobs("delayed-q")).map((j) => j.id)).toEqual(["d-early"]);
    expect(await driver.getNextDelayedTimestamp("delayed-q")).toBe(future + 5_000);
    expect((await driver.getCounts("delayed-q")).delayed).toBe(1);

    // 3. Rate-limit ring-buffer compaction across >150 slides
    const limiterOpts = { limiter: { max: 2, durationMs: 100 } } as const;
    for (let i = 0; i < 160; i += 1) {
      await driver.enqueue("rl-q", {
        id: `rl-${i}`,
        queueName: "rl-q",
        name: "w",
        data: i,
        priority: 0,
        maxAttempts: 1,
        attemptsMade: 0,
        status: "waiting",
        removeOnComplete: true,
        createdAt: baseNow,
        processAfter: baseNow,
        stacktrace: [],
      });
    }
    let rlNow = baseNow;
    let dequeuedRl = 0;
    for (let step = 0; step < 80; step += 1) {
      expect(await driver.dequeue("rl-q", rlNow, limiterOpts)).not.toBeNull();
      expect(await driver.dequeue("rl-q", rlNow, limiterOpts)).not.toBeNull();
      expect(await driver.dequeue("rl-q", rlNow, limiterOpts)).toBeNull();
      expect(
        await driver.getNextRateLimitTimestamp("rl-q", rlNow, limiterOpts),
      ).toBe(rlNow + 100);
      dequeuedRl += 2;
      rlNow += 101;
    }
    expect(dequeuedRl).toBe(160);

    driver.close();
  });

  it("RedisQueueDriver avoids extra RTTs via zrangeWithScores and batches getDeadLetterJobs via hmget when available", async () => {
    const base = new MockRedisQueueClient();
    let hgetCalls = 0;
    let hmgetCalls = 0;
    let zrangeWithScoresCalls = 0;

    const batchClient: RedisQueueClientLike = {
      hset: (k, f, v) => base.hset(k, f, v),
      hget: (k, f) => {
        hgetCalls += 1;
        return base.hget(k, f);
      },
      hmget: async (k, ...fields) => {
        hmgetCalls += 1;
        return Promise.all(fields.map((f) => base.hget(k, f)));
      },
      hdel: (k, ...fields) => base.hdel(k, ...fields),
      zadd: (k, s, m) => base.zadd(k, s, m),
      zrange: (k, a, b) => base.zrange(k, a, b),
      zrangeWithScores: async (k, start, stop) => {
        zrangeWithScoresCalls += 1;
        const members = await base.zrange(k, start, stop);
        const out: string[] = [];
        for (const id of members) {
          const raw = await base.hget(k.replace(":delayed", ":jobs"), id);
          const parsed = raw ? (JSON.parse(raw) as Job) : undefined;
          out.push(id, String(parsed?.processAfter ?? 0));
        }
        return out;
      },
      zrangebyscore: (k, min, max) => base.zrangebyscore(k, min, max),
      zrem: (k, ...m) => base.zrem(k, ...m),
      zcard: (k) => base.zcard(k),
      sadd: (k, ...m) => base.sadd(k, ...m),
      srem: (k, ...m) => base.srem(k, ...m),
      scard: (k) => base.scard(k),
      rpush: (k, ...v) => base.rpush(k, ...v),
      lrange: (k, a, b) => base.lrange(k, a, b),
      lrem: (k, c, v) => base.lrem(k, c, v),
      llen: (k) => base.llen(k),
      incr: (k) => base.incr(k),
      get: (k) => base.get(k),
      quit: () => base.quit(),
    };

    const driver = new RedisQueueDriver(batchClient, { prefix: "batchq" });
    const future = Date.now() + 30_000;
    await driver.enqueue("jobs", {
      id: "delayed-1",
      queueName: "jobs",
      name: "w",
      data: 1,
      priority: 0,
      maxAttempts: 1,
      attemptsMade: 0,
      status: "delayed",
      removeOnComplete: false,
      createdAt: Date.now(),
      processAfter: future,
      stacktrace: [],
    });

    hgetCalls = 0;
    const nextTs = await driver.getNextDelayedTimestamp("jobs");
    expect(nextTs).toBe(future);
    expect(zrangeWithScoresCalls).toBe(1);
    expect(hgetCalls).toBe(0);

    // Move 3 jobs to DLQ and verify getDeadLetterJobs uses a single hmget batch
    for (let i = 0; i < 3; i += 1) {
      await driver.enqueue("jobs", {
        id: `dlq-${i}`,
        queueName: "jobs",
        name: "w",
        data: i,
        priority: 0,
        maxAttempts: 1,
        attemptsMade: 0,
        status: "waiting",
        removeOnComplete: false,
        createdAt: Date.now(),
        processAfter: Date.now(),
        stacktrace: [],
      });
      await driver.moveToDeadLetter("jobs", `dlq-${i}`, "boom");
    }

    hgetCalls = 0;
    hmgetCalls = 0;
    const dlq = await driver.getDeadLetterJobs("jobs");
    expect(dlq.map((j) => j.id)).toEqual(["dlq-0", "dlq-1", "dlq-2"]);
    expect(hmgetCalls).toBe(1);
    expect(hgetCalls).toBe(0);

    await driver.close();
  });

  it("does not poison policy cache on invalid options and respects in-place mutations on mutable option objects", async () => {
    const now = Date.now();
    const drivers = [
      { name: "memory", driver: new MemoryQueueDriver() },
      {
        name: "redis",
        driver: new RedisQueueDriver(new MockRedisQueueClient(), {
          prefix: "polcache",
        }),
      },
    ];

    for (const { driver } of drivers) {
      // Seed valid frozen cache first
      const validFrozen = {
        limiter: Object.freeze({ max: 1, durationMs: 1_000 }),
        groupConcurrency: Object.freeze({
          maxPerGroup: 1,
          overrides: Object.freeze({ vip: 2 }),
        }),
      };
      await driver.dequeue("q", now, validFrozen);

      // Invalid frozen limiter/groupConcurrency must throw EVERY time (no cache poisoning)
      const badLimiter = Object.freeze({ max: 0, durationMs: 100 });
      await expect(
        driver.dequeue("q", now, { limiter: badLimiter }),
      ).rejects.toThrow(RangeError);
      await expect(
        driver.dequeue("q", now, { limiter: badLimiter }),
      ).rejects.toThrow(RangeError);

      const badGroup = Object.freeze({ maxPerGroup: 0 });
      await expect(
        driver.dequeue("q", now, { groupConcurrency: badGroup }),
      ).rejects.toThrow(RangeError);
      await expect(
        driver.dequeue("q", now, { groupConcurrency: badGroup }),
      ).rejects.toThrow(RangeError);

      // Mutable limiter object mutated in place must immediately take effect (no stale cache)
      for (let i = 0; i < 3; i += 1) {
        await driver.enqueue("mut-q", {
          id: `m-${i}`,
          queueName: "mut-q",
          name: "w",
          data: i,
          priority: 0,
          maxAttempts: 1,
          attemptsMade: 0,
          status: "waiting",
          removeOnComplete: true,
          createdAt: now,
          processAfter: now,
          stacktrace: [],
        });
      }
      const mutableLimiter = { max: 1, durationMs: 10_000 };
      expect(
        await driver.dequeue("mut-q", now, { limiter: mutableLimiter }),
      ).not.toBeNull();
      expect(
        await driver.dequeue("mut-q", now, { limiter: mutableLimiter }),
      ).toBeNull();

      // Increase max in-place on the same plain object -> must allow a 2nd dequeue immediately
      mutableLimiter.max = 2;
      expect(
        await driver.dequeue("mut-q", now, { limiter: mutableLimiter }),
      ).not.toBeNull();
      expect(
        await driver.dequeue("mut-q", now, { limiter: mutableLimiter }),
      ).toBeNull();

      await driver.close();
    }
  });
});
