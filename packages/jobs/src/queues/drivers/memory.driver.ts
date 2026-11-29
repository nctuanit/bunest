import { BinaryHeap } from "../binary-heap";
import type {
  GroupConcurrencyOptions,
  Job,
  JobStatus,
  QueueCounts,
  QueueDequeueOptions,
  QueueDriver,
  QueueRateLimiterOptions,
} from "../interfaces";
import { formatError } from "../queue-helpers";
import {
  normalizeGroupConcurrency,
  normalizeRateLimiter,
  resolveGroupCap,
  type NormalizedGroupConcurrency,
  type NormalizedRateLimiter,
} from "../queue-policy";

type StoredJob = Job<unknown, unknown>;

interface WaitingEntry {
  readonly job: StoredJob;
  readonly priority: number;
  readonly seq: number;
}

interface DelayedEntry {
  readonly job: StoredJob;
  readonly processAfter: number;
  readonly seq: number;
}

function isWaitingBefore(a: WaitingEntry, b: WaitingEntry): boolean {
  return a.priority > b.priority || (a.priority === b.priority && a.seq < b.seq);
}

function isDelayedBefore(a: DelayedEntry, b: DelayedEntry): boolean {
  return (
    a.processAfter < b.processAfter ||
    (a.processAfter === b.processAfter && a.seq < b.seq)
  );
}

function isCacheableGroupInput(
  raw: GroupConcurrencyOptions | undefined,
): boolean {
  return (
    raw === undefined ||
    typeof raw === "number" ||
    (Object.isFrozen(raw) &&
      (raw.overrides === undefined || Object.isFrozen(raw.overrides)))
  );
}

interface QueueBucket {
  readonly jobs: Map<string, StoredJob>;
  readonly idempotencyMap: Map<string, StoredJob>;
  readonly waiting: BinaryHeap<WaitingEntry>;
  readonly delayedHeap: BinaryHeap<DelayedEntry>;
  readonly delayedSet: Set<string>;
  readonly active: Set<string>;
  readonly activeByGroup: Map<string, number>;
  readonly groupLastServed: Map<string, number>;
  rateLimitTimestamps: number[];
  rateLimitHead: number;
  readonly deadLetter: Set<string>;
  lastRawLimiter?: QueueRateLimiterOptions;
  lastNormalizedLimiter?: NormalizedRateLimiter;
  lastRawGroupConcurrency?: GroupConcurrencyOptions;
  lastNormalizedGroupPolicy?: NormalizedGroupConcurrency;
  completedCount: number;
  failedCount: number;
  seq: number;
  delayedSeq: number;
  rrTick: number;
}

/**
 * In-memory `QueueDriver` supporting O(log N) priority + FIFO scheduling,
 * O(log N) delayed job promotion, idempotency key deduplication, retries,
 * and O(1) Dead-Letter Queue (DLQ) management.
 */
export class MemoryQueueDriver implements QueueDriver {
  private readonly buckets = new Map<string, QueueBucket>();

  private getBucket(queueName: string): QueueBucket {
    let bucket = this.buckets.get(queueName);
    if (!bucket) {
      bucket = {
        jobs: new Map(),
        idempotencyMap: new Map(),
        waiting: new BinaryHeap<WaitingEntry>(isWaitingBefore),
        delayedHeap: new BinaryHeap<DelayedEntry>(isDelayedBefore),
        delayedSet: new Set(),
        active: new Set(),
        activeByGroup: new Map(),
        groupLastServed: new Map(),
        rateLimitTimestamps: [],
        rateLimitHead: 0,
        deadLetter: new Set(),
        completedCount: 0,
        failedCount: 0,
        seq: 0,
        delayedSeq: 0,
        rrTick: 0,
      };
      this.buckets.set(queueName, bucket);
    }
    return bucket;
  }

  async enqueue<TData = unknown, TResult = unknown>(
    queueName: string,
    job: Job<TData, TResult>,
  ): Promise<Job<TData, TResult>> {
    const bucket = this.getBucket(queueName);

    // Idempotency key deduplication
    if (job.idempotencyKey !== undefined) {
      const existing = bucket.idempotencyMap.get(job.idempotencyKey);
      if (existing) {
        return existing as Job<TData, TResult>;
      }
    }

    // Explicit jobId deduplication
    const existingById = bucket.jobs.get(job.id);
    if (existingById) {
      return existingById as Job<TData, TResult>;
    }

    const storedJob = job as StoredJob;
    bucket.jobs.set(job.id, storedJob);
    if (job.idempotencyKey !== undefined) {
      bucket.idempotencyMap.set(job.idempotencyKey, storedJob);
    }

    const now = Date.now();
    if (job.processAfter > now) {
      job.status = "delayed";
      this.insertDelayed(bucket, storedJob);
    } else {
      job.status = "waiting";
      this.insertWaiting(bucket, storedJob);
    }

    return job;
  }

  async dequeue<TData = unknown, TResult = unknown>(
    queueName: string,
    now: number = Date.now(),
    options?: QueueDequeueOptions,
  ): Promise<Job<TData, TResult> | null> {
    const bucket = this.getBucket(queueName);
    this.promoteReadyDelayedJobs(bucket, now);

    const limiter = this.resolveLimiter(bucket, options?.limiter);
    if (limiter) {
      this.pruneRateLimitWindow(bucket, now, limiter.durationMs);
      if (bucket.rateLimitTimestamps.length - bucket.rateLimitHead >= limiter.max) {
        return null;
      }
    }

    const groupPolicy = this.resolveGroupPolicy(
      bucket,
      options?.groupConcurrency,
    );
    let selectedJob: StoredJob | undefined;

    if (!groupPolicy) {
      while (!bucket.waiting.isEmpty()) {
        const entry = bucket.waiting.pop()!;
        const job = entry.job;
        if (job.status !== "waiting") {
          continue;
        }
        selectedJob = job;
        break;
      }
    } else {
      const items = bucket.waiting.items;
      const blockedGroups = new Set<string>();
      const allowedGroups = new Set<string>();
      let bestIndex = -1;
      let bestEntry: WaitingEntry | undefined;
      let bestJob: StoredJob | undefined;
      let bestGroupKey = "";
      let bestLastServed = Infinity;
      let staleCount = 0;

      for (let i = 0; i < items.length; i += 1) {
        const entry = items[i]!;
        const candidate = entry.job;
        if (candidate.status !== "waiting") {
          staleCount += 1;
          continue;
        }

        const groupKey = candidate.groupId ?? "";
        if (groupKey !== "") {
          if (blockedGroups.has(groupKey)) {
            continue;
          }
          if (!allowedGroups.has(groupKey)) {
            const cap = resolveGroupCap(groupPolicy, groupKey);
            const activeCount = bucket.activeByGroup.get(groupKey) ?? 0;
            if (activeCount >= cap) {
              blockedGroups.add(groupKey);
              continue;
            }
            allowedGroups.add(groupKey);
          }
        }

        const lastServed = bucket.groupLastServed.get(groupKey) ?? 0;
        if (
          lastServed < bestLastServed ||
          (lastServed === bestLastServed &&
            bestEntry !== undefined &&
            isWaitingBefore(entry, bestEntry))
        ) {
          bestLastServed = lastServed;
          bestIndex = i;
          bestEntry = entry;
          bestJob = candidate;
          bestGroupKey = groupKey;
        }
      }

      if (bestIndex !== -1 && bestJob) {
        bucket.waiting.removeAt(bestIndex);
        bucket.groupLastServed.set(bestGroupKey, ++bucket.rrTick);
        selectedJob = bestJob;
      }

      if (staleCount > 0) {
        this.compactStaleWaiting(bucket);
      }

      if (!selectedJob) {
        return null;
      }
    }

    if (!selectedJob) {
      return null;
    }

    selectedJob.status = "active";
    selectedJob.startedAt = now;
    bucket.active.add(selectedJob.id);
    if (selectedJob.groupId) {
      bucket.activeByGroup.set(
        selectedJob.groupId,
        (bucket.activeByGroup.get(selectedJob.groupId) ?? 0) + 1,
      );
    }
    if (limiter) {
      bucket.rateLimitTimestamps.push(now);
    }
    return selectedJob as Job<TData, TResult>;
  }

  async getNextRateLimitTimestamp(
    queueName: string,
    now: number = Date.now(),
    options?: QueueDequeueOptions,
  ): Promise<number | null> {
    const bucket = this.buckets.get(queueName);
    if (!bucket) {
      return null;
    }
    const limiter = this.resolveLimiter(bucket, options?.limiter);
    if (!limiter) {
      return null;
    }
    this.pruneRateLimitWindow(bucket, now, limiter.durationMs);
    if (bucket.rateLimitTimestamps.length - bucket.rateLimitHead < limiter.max) {
      return null;
    }
    return bucket.rateLimitTimestamps[bucket.rateLimitHead]! + limiter.durationMs;
  }

  async ack<TData = unknown, TResult = unknown>(
    queueName: string,
    jobId: string,
    result?: TResult,
  ): Promise<Job<TData, TResult> | null> {
    const bucket = this.getBucket(queueName);
    this.releaseActive(bucket, jobId);

    const job = bucket.jobs.get(jobId);
    if (!job) {
      return null;
    }

    job.status = "completed";
    job.returnValue = result;
    job.finishedAt = Date.now();
    bucket.completedCount++;

    if (job.removeOnComplete) {
      bucket.jobs.delete(jobId);
    }

    return job as Job<TData, TResult>;
  }

  async nack<TData = unknown, TResult = unknown>(
    queueName: string,
    jobId: string,
    error: Error | string,
    retryAt?: number,
  ): Promise<Job<TData, TResult> | null> {
    const bucket = this.getBucket(queueName);
    this.releaseActive(bucket, jobId);

    const job = bucket.jobs.get(jobId);
    if (!job) {
      return null;
    }

    const formatted = formatError(error);
    job.attemptsMade += 1;
    job.failedReason = formatted.message;
    job.stacktrace.push(formatted.stack ?? formatted.message);

    if (retryAt !== undefined) {
      job.processAfter = retryAt;
      if (retryAt > Date.now()) {
        job.status = "delayed";
        this.insertDelayed(bucket, job);
      } else {
        job.status = "waiting";
        this.insertWaiting(bucket, job);
      }
    } else {
      job.status = "failed";
      job.finishedAt = Date.now();
      bucket.failedCount++;
    }

    return job as Job<TData, TResult>;
  }

  async moveToDeadLetter<TData = unknown, TResult = unknown>(
    queueName: string,
    jobId: string,
    error: Error | string,
  ): Promise<Job<TData, TResult> | null> {
    const bucket = this.getBucket(queueName);
    this.releaseActive(bucket, jobId);
    bucket.delayedSet.delete(jobId);

    const job = bucket.jobs.get(jobId);
    if (!job) {
      return null;
    }

    const formatted = formatError(error);
    job.attemptsMade += 1;
    job.status = "dead-letter";
    job.failedReason = formatted.message;
    job.finishedAt = Date.now();
    job.stacktrace.push(formatted.stack ?? formatted.message);
    bucket.failedCount++;

    bucket.deadLetter.add(jobId);

    return job as Job<TData, TResult>;
  }

  async getJob<TData = unknown, TResult = unknown>(
    queueName: string,
    jobId: string,
  ): Promise<Job<TData, TResult> | null> {
    const bucket = this.buckets.get(queueName);
    if (!bucket) {
      return null;
    }
    return (bucket.jobs.get(jobId) as Job<TData, TResult> | undefined) ?? null;
  }

  async getCounts(queueName: string): Promise<QueueCounts> {
    const bucket = this.buckets.get(queueName);
    if (!bucket) {
      return {
        waiting: 0,
        delayed: 0,
        active: 0,
        completed: 0,
        failed: 0,
        deadLetter: 0,
      };
    }

    this.promoteReadyDelayedJobs(bucket, Date.now());
    return {
      waiting: bucket.waiting.size,
      delayed: bucket.delayedSet.size,
      active: bucket.active.size,
      completed: bucket.completedCount,
      failed: bucket.failedCount,
      deadLetter: bucket.deadLetter.size,
    };
  }

  async getDeadLetterJobs<TData = unknown, TResult = unknown>(
    queueName: string,
  ): Promise<Job<TData, TResult>[]> {
    const bucket = this.buckets.get(queueName);
    if (!bucket) {
      return [];
    }
    const jobs: Job<TData, TResult>[] = [];
    for (const id of bucket.deadLetter) {
      const job = bucket.jobs.get(id);
      if (job) {
        jobs.push(job as Job<TData, TResult>);
      }
    }
    return jobs;
  }

  async retryDeadLetterJob<TData = unknown, TResult = unknown>(
    queueName: string,
    jobId: string,
  ): Promise<Job<TData, TResult> | null> {
    const bucket = this.buckets.get(queueName);
    if (!bucket || !bucket.deadLetter.delete(jobId)) {
      return null;
    }

    const job = bucket.jobs.get(jobId);
    if (!job) {
      return null;
    }

    job.attemptsMade = 0;
    job.failedReason = undefined;
    job.finishedAt = undefined;
    job.startedAt = undefined;
    job.processAfter = Date.now();
    job.status = "waiting";
    this.insertWaiting(bucket, job);

    return job as Job<TData, TResult>;
  }

  async getJobs<TData = unknown, TResult = unknown>(
    queueName: string,
    status?: JobStatus | "all",
    limit?: number,
    offset: number = 0,
  ): Promise<Job<TData, TResult>[]> {
    const bucket = this.buckets.get(queueName);
    if (!bucket) {
      return [];
    }
    this.promoteReadyDelayedJobs(bucket, Date.now());
    const jobs: Job<TData, TResult>[] = [];
    for (const job of bucket.jobs.values()) {
      if (!status || status === "all" || job.status === status) {
        jobs.push(job as Job<TData, TResult>);
      }
    }
    jobs.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    const start = Math.max(0, Math.floor(offset));
    if (limit !== undefined && Number.isFinite(limit) && limit >= 0) {
      return jobs.slice(start, start + Math.floor(limit));
    }
    return jobs.slice(start);
  }

  async retryJob<TData = unknown, TResult = unknown>(
    queueName: string,
    jobId: string,
  ): Promise<Job<TData, TResult> | null> {
    const fromDlq = await this.retryDeadLetterJob<TData, TResult>(
      queueName,
      jobId,
    );
    if (fromDlq) {
      return fromDlq;
    }
    const bucket = this.buckets.get(queueName);
    const job = bucket?.jobs.get(jobId);
    if (!bucket || !job || job.status !== "failed") {
      return null;
    }
    job.attemptsMade = 0;
    job.failedReason = undefined;
    job.finishedAt = undefined;
    job.startedAt = undefined;
    job.processAfter = Date.now();
    job.status = "waiting";
    this.insertWaiting(bucket, job);
    return job as Job<TData, TResult>;
  }

  async getNextDelayedTimestamp(queueName: string): Promise<number | null> {
    const bucket = this.buckets.get(queueName);
    if (!bucket || bucket.delayedSet.size === 0) {
      return null;
    }
    while (!bucket.delayedHeap.isEmpty()) {
      const top = bucket.delayedHeap.peek()!;
      const job = top.job;
      if (
        !bucket.delayedSet.has(job.id) ||
        job.status !== "delayed" ||
        job.processAfter !== top.processAfter
      ) {
        bucket.delayedHeap.pop();
        if (job.status !== "delayed") {
          bucket.delayedSet.delete(job.id);
        }
        continue;
      }
      return top.processAfter;
    }
    return null;
  }

  close(): void {
    this.buckets.clear();
  }

  private resolveLimiter(
    bucket: QueueBucket,
    raw: QueueRateLimiterOptions | undefined,
  ): NormalizedRateLimiter | undefined {
    if (raw === undefined) {
      return undefined;
    }
    const cacheable = Object.isFrozen(raw);
    if (cacheable && raw === bucket.lastRawLimiter) {
      return bucket.lastNormalizedLimiter;
    }
    const normalized = normalizeRateLimiter(raw);
    if (cacheable) {
      bucket.lastRawLimiter = raw;
      bucket.lastNormalizedLimiter = normalized;
    }
    return normalized;
  }

  private resolveGroupPolicy(
    bucket: QueueBucket,
    raw: GroupConcurrencyOptions | undefined,
  ): NormalizedGroupConcurrency | undefined {
    if (raw === undefined) {
      return undefined;
    }
    const cacheable = isCacheableGroupInput(raw);
    if (cacheable && raw === bucket.lastRawGroupConcurrency) {
      return bucket.lastNormalizedGroupPolicy;
    }
    const normalized = normalizeGroupConcurrency(raw);
    if (cacheable) {
      bucket.lastRawGroupConcurrency = raw;
      bucket.lastNormalizedGroupPolicy = normalized;
    }
    return normalized;
  }

  private releaseActive(bucket: QueueBucket, jobId: string): void {
    if (!bucket.active.delete(jobId)) {
      return;
    }
    const job = bucket.jobs.get(jobId);
    if (job?.groupId) {
      const next = (bucket.activeByGroup.get(job.groupId) ?? 1) - 1;
      if (next <= 0) {
        bucket.activeByGroup.delete(job.groupId);
      } else {
        bucket.activeByGroup.set(job.groupId, next);
      }
    }
  }

  private pruneRateLimitWindow(
    bucket: QueueBucket,
    now: number,
    durationMs: number,
  ): void {
    const cutoff = now - durationMs;
    const timestamps = bucket.rateLimitTimestamps;
    let head = bucket.rateLimitHead;
    const len = timestamps.length;
    while (head < len && timestamps[head]! <= cutoff) {
      head += 1;
    }
    if (head === len) {
      timestamps.length = 0;
      bucket.rateLimitHead = 0;
    } else {
      bucket.rateLimitHead = head;
      if (head >= 64 && head * 2 >= len) {
        bucket.rateLimitTimestamps = timestamps.slice(head);
        bucket.rateLimitHead = 0;
      }
    }
  }

  private insertDelayed(bucket: QueueBucket, job: StoredJob): void {
    bucket.delayedSet.add(job.id);
    bucket.delayedHeap.push({
      job,
      processAfter: job.processAfter,
      seq: ++bucket.delayedSeq,
    });
  }

  private promoteReadyDelayedJobs(bucket: QueueBucket, now: number): void {
    if (bucket.delayedSet.size === 0) {
      return;
    }
    while (!bucket.delayedHeap.isEmpty()) {
      const top = bucket.delayedHeap.peek()!;
      if (top.processAfter > now) {
        break;
      }
      bucket.delayedHeap.pop();
      const job = top.job;
      if (!bucket.delayedSet.has(job.id)) {
        continue;
      }
      if (job.status !== "delayed") {
        bucket.delayedSet.delete(job.id);
        continue;
      }
      if (job.processAfter !== top.processAfter) {
        continue;
      }
      bucket.delayedSet.delete(job.id);
      job.status = "waiting";
      this.insertWaiting(bucket, job);
    }
  }

  private insertWaiting(bucket: QueueBucket, job: StoredJob): void {
    bucket.waiting.push({
      job,
      priority: job.priority,
      seq: ++bucket.seq,
    });
  }

  private compactStaleWaiting(bucket: QueueBucket): void {
    const prev = bucket.waiting.drain();
    for (let i = 0; i < prev.length; i += 1) {
      const entry = prev[i]!;
      if (entry.job.status === "waiting") {
        bucket.waiting.push(entry);
      }
    }
  }
}
