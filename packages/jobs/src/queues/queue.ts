import {
  ClsContextPropagator,
  diagnosticsChannel,
  getAmbientClsStore,
  getAmbientTraceparent,
  type ClsContextCarrier,
  type ClsServiceLike,
} from "@bunest/core";
import {
  ensureError,
  isNonEmptyString,
  isObject,
  isPlainObject,
} from "@bunest/core/common";
import { isJobContract, type JobContract } from "./job-contract";
import { calculateBackoffDelay } from "./backoff";
import { MemoryQueueDriver } from "./drivers/memory.driver";
import { unrefTimer } from "./queue-helpers";
import type {
  BullMQQueueEventName,
  BulkJobInput,
  DefaultJobOptions,
  GroupConcurrencyOptions,
  Job,
  JobEnqueueDiagnosticEvent,
  JobHandler,
  JobOptions,
  JobProcessDiagnosticEvent,
  JobStatus,
  QueueConfig,
  QueueCounts,
  QueueDequeueOptions,
  QueueDriver,
  QueueEventListener,
  QueueRateLimiterOptions,
} from "./interfaces";
import {
  normalizeGroupConcurrency,
  normalizeRateLimiter,
  type NormalizedGroupConcurrency,
  type NormalizedRateLimiter,
} from "./queue-policy";

/** Diagnostics channel name emitted when a job is enqueued via `Queue.add()` / `addBulk()`. */
export const JOBS_ENQUEUE_CHANNEL = "bunest:jobs:enqueue";

/** Diagnostics channel name emitted around worker job execution (`start` / `end` / `error`). */
export const JOBS_PROCESS_CHANNEL = "bunest:jobs:process";

/** Metadata key storing the captured JSON-serializable `ClsContextCarrier` on a `Job`. */
export const JOB_CLS_METADATA_KEY = "__bunestCls";

const jobsEnqueueChannel = diagnosticsChannel(JOBS_ENQUEUE_CHANNEL);
const jobsProcessChannel = diagnosticsChannel(JOBS_PROCESS_CHANNEL);

const CLS_ID_SYMBOL = Symbol.for("bunest:core:cls_id");

function createAmbientStoreReader(
  store: Map<string | symbol, unknown>,
): ClsServiceLike {
  return {
    isActive: () => true,
    getId: () => {
      const id = store.get(CLS_ID_SYMBOL);
      return typeof id === "string" ? id : undefined;
    },
    get: <T = unknown>(key: string | symbol) =>
      store.get(key) as T | undefined,
    has: (key: string | symbol) => store.has(key),
    run: <T>(callback: () => T) => callback(),
  };
}

function asNonEmptyString(value: unknown): string | undefined {
  return isNonEmptyString(value, false) ? value : undefined;
}

function extractJobClsCarrier(
  job: Job<any, any>,
): ClsContextCarrier | undefined {
  const metadata = job.metadata;
  if (!isPlainObject(metadata)) {
    return undefined;
  }

  const rawCarrier = metadata[JOB_CLS_METADATA_KEY];
  const topTraceparent = asNonEmptyString(metadata.traceparent);

  if (isPlainObject(rawCarrier) && isPlainObject(rawCarrier.values)) {
    const clsId = asNonEmptyString(rawCarrier.clsId);
    const carrierTraceparent =
      asNonEmptyString(rawCarrier.traceparent) ?? topTraceparent;
    return {
      ...(clsId !== undefined ? { clsId } : {}),
      ...(carrierTraceparent !== undefined
        ? { traceparent: carrierTraceparent }
        : {}),
      values: rawCarrier.values,
    };
  }

  if (topTraceparent !== undefined) {
    return {
      traceparent: topTraceparent,
      values: {},
    };
  }

  return undefined;
}

function extractJobTraceparent(job: Job<any, any>): string | undefined {
  const metadata = job.metadata;
  if (!isPlainObject(metadata)) {
    return undefined;
  }
  const direct = asNonEmptyString(metadata.traceparent);
  if (direct !== undefined) {
    return direct;
  }
  const rawCarrier = metadata[JOB_CLS_METADATA_KEY];
  if (isPlainObject(rawCarrier)) {
    return asNonEmptyString(rawCarrier.traceparent);
  }
  return undefined;
}

export class JobTimeoutError extends Error {
  constructor(
    public readonly jobId: string,
    public readonly timeoutMs: number,
  ) {
    super(`Job "${jobId}" timed out after ${timeoutMs}ms`);
    this.name = "JobTimeoutError";
  }
}

/**
 * Managed job queue supporting priority/FIFO scheduling, delayed jobs, idempotency
 * deduplication, concurrency limiting, retries with fixed/exponential backoff,
 * per-job timeouts, Dead-Letter Queue (DLQ), and graceful shutdown draining.
 */
export class Queue<TData = unknown, TResult = unknown> {
  public readonly name: string;

  private readonly driver: QueueDriver;
  private readonly defaultJobOptions: DefaultJobOptions;
  private readonly shutdownTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly idlePollIntervalMs: number;
  private readonly passive: boolean;

  private concurrency: number;
  private groupConcurrency?: NormalizedGroupConcurrency;
  private limiter?: NormalizedRateLimiter;
  private cachedDequeueOptions: QueueDequeueOptions | undefined;
  private clsService?: ClsServiceLike;
  private readonly clsPropagator: ClsContextPropagator;
  private readonly handlers = new Map<string, JobHandler<TData, TResult>>();
  private defaultHandler?: JobHandler<TData, TResult>;
  private readonly listeners = new Map<
    string,
    Set<QueueEventListener<TData, TResult>>
  >();

  private paused = false;
  private closed = false;
  private inFlightCount = 0;
  private pumping = false;
  private pumpAgain = false;
  private pumpErrorCount = 0;
  private jobCounter = 0;

  private delayedTimer: ReturnType<typeof setTimeout> | undefined;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pumpRetryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly activeJobTimers = new Set<ReturnType<typeof setTimeout>>();
  private readonly activeLeaseTimers = new Set<
    ReturnType<typeof setInterval>
  >();
  private readonly drainWaiters = new Set<() => void>();
  private unbindDriverStalled: (() => void) | undefined;

  constructor(config: QueueConfig) {
    this.name = config.name;
    this.driver = config.driver ?? new MemoryQueueDriver();
    this.concurrency = Math.max(1, Math.floor(config.concurrency ?? 1));
    this.groupConcurrency = normalizeGroupConcurrency(config.groupConcurrency);
    this.limiter = normalizeRateLimiter(config.limiter);
    this.rebuildDequeueOptions();
    this.clsService = config.clsService;
    this.clsPropagator = new ClsContextPropagator(
      config.clsKeys ? { keys: config.clsKeys } : {},
    );
    this.defaultJobOptions = config.defaultJobOptions ?? {};
    this.passive = config.passive === true;
    this.shutdownTimeoutMs = Math.max(
      0,
      Math.floor(config.shutdownTimeoutMs ?? 5000),
    );
    if (config.pollIntervalMs !== undefined) {
      if (config.pollIntervalMs <= 0) {
        this.idlePollIntervalMs = 0;
        this.pollIntervalMs = 50;
      } else {
        const clamped = Math.max(5, Math.floor(config.pollIntervalMs));
        this.idlePollIntervalMs = clamped;
        this.pollIntervalMs = clamped;
      }
    } else if (this.driver instanceof MemoryQueueDriver) {
      this.idlePollIntervalMs = 0;
      this.pollIntervalMs = 50;
    } else {
      this.idlePollIntervalMs = 250;
      this.pollIntervalMs = 250;
    }

    if (typeof this.driver.onStalled === "function") {
      this.unbindDriverStalled = this.driver.onStalled(this.name, (result) => {
        for (const job of result.reclaimed) {
          void this.emitEvent("stalled", job as Job<TData, TResult>);
        }
        for (const job of result.deadLettered) {
          void this.emitEvent("stalled", job as Job<TData, TResult>);
          void this.emitEvent(
            "dead-letter",
            job as Job<TData, TResult>,
            new Error(job.failedReason ?? "Job exceeded maxStalledCount"),
          );
        }
        if (result.reclaimed.length > 0 && !this.closed && !this.paused) {
          this.triggerPump();
        }
      });
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get activeCount(): number {
    return this.inFlightCount;
  }

  setConcurrency(concurrency: number): void {
    this.concurrency = Math.max(1, Math.floor(concurrency));
    this.triggerPump();
  }

  setGroupConcurrency(groupConcurrency?: GroupConcurrencyOptions): void {
    this.groupConcurrency = normalizeGroupConcurrency(groupConcurrency);
    this.rebuildDequeueOptions();
    this.triggerPump();
  }

  setLimiter(limiter?: QueueRateLimiterOptions): void {
    this.limiter = normalizeRateLimiter(limiter);
    this.rebuildDequeueOptions();
    this.triggerPump();
  }

  /** @internal */
  setClsService(clsService: ClsServiceLike | undefined): void {
    this.clsService = clsService;
  }

  /** @internal */
  hasClsService(): boolean {
    return this.clsService !== undefined;
  }

  /**
   * Registers a job handler for a specific job name (or the default catch-all handler
   * when `jobName` is omitted or `"*"`).
   */
  process(handler: JobHandler<TData, TResult>): void;
  process(jobName: string, handler: JobHandler<TData, TResult>): void;
  process(
    jobNameOrHandler: string | JobHandler<TData, TResult>,
    maybeHandler?: JobHandler<TData, TResult>,
  ): void {
    if (typeof jobNameOrHandler === "function") {
      this.defaultHandler = jobNameOrHandler;
    } else if (jobNameOrHandler === "*") {
      if (!maybeHandler) {
        throw new Error(
          `Queue "${this.name}" process("*") requires a handler.`,
        );
      }
      this.defaultHandler = maybeHandler;
    } else {
      if (!maybeHandler) {
        throw new Error(
          `Queue "${this.name}" process("${jobNameOrHandler}") requires a handler.`,
        );
      }
      this.handlers.set(jobNameOrHandler, maybeHandler);
    }

    this.triggerPump();
  }

  /**
   * Registers a strongly-typed job handler for a `JobContract` defined with `defineJobContract()`.
   */
  processContract<TPayload, TRes>(
    contract: JobContract<string, TPayload, TRes>,
    handler: JobHandler<TPayload, TRes>,
  ): void {
    if (!isJobContract(contract)) {
      throw new Error(
        `Queue "${this.name}" processContract() requires a JobContract created with defineJobContract().`,
      );
    }
    this.process(
      contract.name,
      handler as unknown as JobHandler<TData, TResult>,
    );
  }

  on(
    event: BullMQQueueEventName,
    listener: QueueEventListener<TData, TResult>,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => this.off(event, listener);
  }

  off(
    event: BullMQQueueEventName,
    listener: QueueEventListener<TData, TResult>,
  ): void {
    this.listeners.get(event)?.delete(listener);
  }

  /**
   * Enqueues a job using a strongly-typed `JobContract` defined with `defineJobContract()`.
   * Validates `data` with `contract.schema` (Standard Schema v1) when provided and merges
   * `contract.defaultOptions` with call-site `options`.
   */
  async addContract<TPayload, TRes>(
    contract: JobContract<string, TPayload, TRes>,
    data: TPayload,
    options?: JobOptions,
  ): Promise<Job<TPayload, TRes>> {
    if (!isJobContract(contract)) {
      throw new Error(
        `Queue "${this.name}" addContract() requires a JobContract created with defineJobContract().`,
      );
    }

    let validatedData = data;
    if (contract.schema) {
      const result = await contract.schema["~standard"].validate(data);
      if (result.issues) {
        const formatSegment = (seg: unknown): string =>
          isObject(seg) && "key" in seg ? String(seg.key) : String(seg);
        const summary =
          result.issues.length === 0
            ? "Validation failed"
            : result.issues
                .map((i) => {
                  const path = i.path?.map(formatSegment).join(".");
                  return path ? `${path}: ${i.message}` : i.message;
                })
                .join("; ");
        throw new Error(
          `Invalid payload for job contract "${contract.name}": ${summary}`,
        );
      }
      validatedData = (result as { value: TPayload }).value;
    }

    let mergedOptions: JobOptions | undefined;
    if (contract.defaultOptions || options) {
      const base: Record<string, unknown> = contract.defaultOptions
        ? { ...contract.defaultOptions }
        : {};
      if (options) {
        for (const [key, value] of Object.entries(options)) {
          if (value !== undefined) {
            base[key] = value;
          }
        }
        // Resolve alias precedence so call-site `delay` overrides default `delayMs`
        // and call-site `tenantId` overrides default `groupId`.
        if (options.delay !== undefined && options.delayMs === undefined) {
          delete base.delayMs;
        }
        if (options.tenantId !== undefined && options.groupId === undefined) {
          delete base.groupId;
        }
        if (contract.defaultOptions?.metadata || options.metadata) {
          base.metadata = {
            ...contract.defaultOptions?.metadata,
            ...options.metadata,
          };
        }
      }
      mergedOptions = base as JobOptions;
    }

    return (await this.add(
      contract.name,
      validatedData as unknown as TData,
      mergedOptions,
    )) as unknown as Job<TPayload, TRes>;
  }

  /**
   * Enqueues a job. If `options.idempotencyKey` (or `options.jobId`) matches an
   * existing job, returns that existing job without duplicating execution.
   */
  async add(
    name: string,
    data: TData,
    options?: JobOptions,
  ): Promise<Job<TData, TResult>> {
    if (this.closed) {
      throw new Error(`Queue "${this.name}" is closed and cannot accept jobs.`);
    }

    const now = Date.now();
    const delayMs = Math.max(
      0,
      options?.delayMs ?? options?.delay ?? this.defaultJobOptions.delay ?? 0,
    );
    const maxAttempts = Math.max(
      1,
      Math.floor(options?.attempts ?? this.defaultJobOptions.attempts ?? 1),
    );

    const childrenValues =
      options?.childrenValues !== undefined
        ? { ...options.childrenValues }
        : undefined;

    const groupId = asNonEmptyString(options?.groupId ?? options?.tenantId);

    let captureCls: ClsServiceLike | undefined = this.clsService;
    if (!captureCls) {
      const ambientStore = getAmbientClsStore();
      if (ambientStore !== undefined) {
        captureCls = createAmbientStoreReader(ambientStore);
      }
    }
    const capturedCarrier = this.clsPropagator.capture(captureCls);
    const userMetadata = options?.metadata ? { ...options.metadata } : undefined;
    const explicitTraceparent = asNonEmptyString(userMetadata?.traceparent);
    const effectiveTraceparent =
      explicitTraceparent ??
      capturedCarrier.traceparent ??
      getAmbientTraceparent();
    const hasClsState =
      capturedCarrier.clsId !== undefined ||
      Object.keys(capturedCarrier.values).length > 0;
    let effectiveCarrier: ClsContextCarrier | undefined;
    if (hasClsState || effectiveTraceparent !== undefined) {
      effectiveCarrier = {
        ...(capturedCarrier.clsId !== undefined
          ? { clsId: capturedCarrier.clsId }
          : {}),
        ...(effectiveTraceparent !== undefined
          ? { traceparent: effectiveTraceparent }
          : {}),
        values: capturedCarrier.values,
      };
    }

    let metadata: Record<string, unknown> | undefined;
    if (userMetadata !== undefined || effectiveCarrier !== undefined) {
      metadata = {
        ...(userMetadata ?? {}),
        ...(effectiveTraceparent !== undefined &&
        explicitTraceparent === undefined
          ? { traceparent: effectiveTraceparent }
          : {}),
        ...(effectiveCarrier !== undefined
          ? { [JOB_CLS_METADATA_KEY]: effectiveCarrier }
          : {}),
      };
    }

    const job: Job<TData, TResult> = {
      id:
        options?.jobId ??
        `${this.name}:${now}:${++this.jobCounter}:${crypto.randomUUID().slice(0, 8)}`,
      queueName: this.name,
      name,
      data,
      priority: options?.priority ?? this.defaultJobOptions.priority ?? 0,
      idempotencyKey: options?.idempotencyKey,
      ...(groupId !== undefined ? { groupId } : {}),
      ...(metadata !== undefined ? { metadata } : {}),
      maxAttempts,
      attemptsMade: 0,
      status: delayMs > 0 ? "delayed" : "waiting",
      backoff: options?.backoff ?? this.defaultJobOptions.backoff,
      timeoutMs: options?.timeoutMs ?? this.defaultJobOptions.timeoutMs,
      removeOnComplete: Boolean(
        options?.removeOnComplete ??
        this.defaultJobOptions.removeOnComplete ??
        false,
      ),
      createdAt: now,
      processAfter: now + delayMs,
      stacktrace: [],
      ...(childrenValues !== undefined
        ? {
            childrenValues,
            getChildrenValues: async <T = unknown>() =>
              ({ ...childrenValues }) as Record<string, T>,
          }
        : {}),
    };

    const stored = await this.driver.enqueue<TData, TResult>(this.name, job);
    if (jobsEnqueueChannel.hasSubscribers) {
      try {
        const storedTraceparent = extractJobTraceparent(stored);
        jobsEnqueueChannel.publish({
          queue: this.name,
          jobId: stored.id,
          jobName: stored.name,
          ...(stored.groupId !== undefined ? { groupId: stored.groupId } : {}),
          ...(storedTraceparent !== undefined
            ? { traceparent: storedTraceparent }
            : {}),
          status: stored.status,
          ...(delayMs > 0 ? { delayMs } : {}),
          priority: stored.priority,
        } satisfies JobEnqueueDiagnosticEvent);
      } catch {
        // Isolate diagnostic subscriber errors
      }
    }
    await this.emitEvent("added", stored);
    if (delayMs > 0) {
      await this.emitEvent("delayed", stored, stored.processAfter);
    }
    this.triggerPump();
    return stored;
  }

  async addBulk(
    jobs: readonly BulkJobInput<TData>[],
  ): Promise<Job<TData, TResult>[]> {
    const results: Job<TData, TResult>[] = [];
    for (const item of jobs) {
      results.push(await this.add(item.name, item.data, item.options));
    }
    return results;
  }

  async getJob(id: string): Promise<Job<TData, TResult> | null> {
    return this.driver.getJob<TData, TResult>(this.name, id);
  }

  async getCounts(): Promise<QueueCounts> {
    return this.driver.getCounts(this.name);
  }

  async getDeadLetterJobs(): Promise<Job<TData, TResult>[]> {
    return this.driver.getDeadLetterJobs<TData, TResult>(this.name);
  }

  async retryDeadLetter(id: string): Promise<Job<TData, TResult> | null> {
    const job = await this.driver.retryDeadLetterJob<TData, TResult>(
      this.name,
      id,
    );
    if (job) {
      this.triggerPump();
    }
    return job;
  }

  async getJobs(
    status?: JobStatus | "all",
    limit?: number,
    offset?: number,
  ): Promise<Job<TData, TResult>[]> {
    if (typeof this.driver.getJobs === "function") {
      return this.driver.getJobs<TData, TResult>(
        this.name,
        status,
        limit,
        offset,
      );
    }
    if (!status || status === "all" || status === "dead-letter") {
      const dlq = await this.driver.getDeadLetterJobs<TData, TResult>(
        this.name,
      );
      const start = Math.max(0, Math.floor(offset ?? 0));
      return limit !== undefined && Number.isFinite(limit) && limit >= 0
        ? dlq.slice(start, start + Math.floor(limit))
        : dlq.slice(start);
    }
    return [];
  }

  async retryJob(id: string): Promise<Job<TData, TResult> | null> {
    const retried =
      typeof this.driver.retryJob === "function"
        ? await this.driver.retryJob<TData, TResult>(this.name, id)
        : await this.driver.retryDeadLetterJob<TData, TResult>(this.name, id);
    if (retried) {
      this.triggerPump();
    }
    return retried;
  }

  pause(): void {
    this.paused = true;
    this.clearDelayedTimer();
    this.clearPollTimer();
    this.clearPumpRetryTimer();
    void this.emitLifecycleEvent("paused");
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    void this.emitLifecycleEvent("resumed");
    this.triggerPump();
  }

  /**
   * Waits for all currently in-flight active jobs to finish (optionally bounded by `timeoutMs`).
   */
  async drain(timeoutMs?: number): Promise<void> {
    if (this.inFlightCount === 0) {
      return;
    }

    await new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;

      const done = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        this.drainWaiters.delete(done);
        resolve();
      };

      this.drainWaiters.add(done);

      if (timeoutMs !== undefined && timeoutMs >= 0) {
        timer = setTimeout(done, timeoutMs);
        unrefTimer(timer);
      }
    });
  }

  private workersClosing = false;

  /**
   * Stops dequeuing new jobs and drains in-flight jobs without marking the
   * queue closed, so active jobs can still enqueue child jobs onto other queues
   * during graceful application shutdown.
   */
  async closeWorkers(timeoutMs: number = this.shutdownTimeoutMs): Promise<void> {
    if (this.closed || this.workersClosing) {
      return;
    }
    this.workersClosing = true;
    this.clearDelayedTimer();
    this.clearPollTimer();
    this.clearPumpRetryTimer();
    await this.drain(timeoutMs);
  }

  /**
   * Stops dequeuing new jobs, clears delayed timers, and drains in-flight jobs up to
   * `timeoutMs` (defaults to `shutdownTimeoutMs`). Idempotent.
   */
  async close(timeoutMs: number = this.shutdownTimeoutMs): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.workersClosing = true;
    this.clearDelayedTimer();
    this.clearPollTimer();
    this.clearPumpRetryTimer();
    this.unbindDriverStalled?.();
    this.unbindDriverStalled = undefined;

    await this.drain(timeoutMs);

    for (const timer of this.activeJobTimers) {
      clearTimeout(timer);
    }
    this.activeJobTimers.clear();

    for (const leaseTimer of this.activeLeaseTimers) {
      clearInterval(leaseTimer);
    }
    this.activeLeaseTimers.clear();

    await this.emitLifecycleEvent("closed");
  }

  private hasHandlers(): boolean {
    return this.defaultHandler !== undefined || this.handlers.size > 0;
  }

  /**
   * Executes a single incoming serverless queue message (AWS SQS / Cloudflare Queues)
   * directly against the registered `@Processor()` / `@Process()` handler without
   * starting a background polling worker loop (ADR-021).
   */
  async dispatchServerlessJob(message: {
    readonly id: string;
    readonly body: unknown;
    readonly name?: string;
    readonly attempts?: number;
    readonly timestamp?: number;
    readonly attributes?: Readonly<Record<string, unknown>>;
  }): Promise<TResult> {
    const jobName = message.name ?? "default";
    const handler = this.resolveHandler(jobName);
    if (!handler) {
      throw new Error(
        `No @Processor() handler registered on queue "${this.name}" for job "${jobName}".`,
      );
    }

    const now = message.timestamp ?? Date.now();
    const syntheticJob: Job<TData, TResult> = {
      id: message.id,
      name: jobName,
      queueName: this.name,
      data: message.body as TData,
      status: "active",
      priority: 0,
      attemptsMade: Math.max(0, (message.attempts ?? 1) - 1),
      maxAttempts: 1,
      removeOnComplete: false,
      createdAt: now,
      processAfter: now,
      startedAt: Date.now(),
      stacktrace: [],
      metadata: message.attributes ? { ...message.attributes } : undefined,
    };

    const runHandler = () => Promise.resolve(handler(syntheticJob));
    const carrier = extractJobClsCarrier(syntheticJob);
    if (carrier && this.clsService) {
      return await this.clsPropagator.restore(
        this.clsService,
        carrier,
        runHandler,
      );
    }
    return await runHandler();
  }

  private resolveHandler(
    jobName: string,
  ): JobHandler<TData, TResult> | undefined {
    return this.handlers.get(jobName) ?? this.defaultHandler;
  }

  private triggerPump(): void {
    if (
      this.passive ||
      this.closed ||
      this.workersClosing ||
      this.paused ||
      !this.hasHandlers()
    ) {
      return;
    }
    this.clearPollTimer();
    if (this.pumping) {
      this.pumpAgain = true;
      return;
    }
    void this.pumpLoop();
  }

  private async pumpLoop(): Promise<void> {
    this.pumping = true;
    try {
      do {
        this.pumpAgain = false;

        while (
          !this.closed &&
          !this.workersClosing &&
          !this.paused &&
          this.hasHandlers() &&
          this.inFlightCount < this.concurrency
        ) {
          this.inFlightCount++;
          let job: Job<TData, TResult> | null = null;
          try {
            job = await this.driver.dequeue<TData, TResult>(
              this.name,
              Date.now(),
              this.getDequeueOptions(),
            );
            this.pumpErrorCount = 0;
            this.clearPumpRetryTimer();
          } catch (rawErr) {
            this.inFlightCount--;
            this.notifyDrainIfIdle();
            this.pumpErrorCount++;
            void this.emitEvent(
              "error",
              this.createLifecycleJob(),
              ensureError(rawErr),
            );
            this.schedulePumpRetry();
            break;
          }

          if (!job) {
            this.inFlightCount--;
            this.notifyDrainIfIdle();
            try {
              await this.scheduleNextDelayedWakeup();
            } catch (rawErr) {
              this.pumpErrorCount++;
              void this.emitEvent(
                "error",
                this.createLifecycleJob(),
                ensureError(rawErr),
              );
              this.schedulePumpRetry();
              break;
            }
            this.scheduleIdlePoll();
            break;
          }

          void this.executeJob(job);
        }
      } while (
        this.pumpAgain &&
        !this.closed &&
        !this.workersClosing &&
        !this.paused &&
        this.inFlightCount < this.concurrency
      );
    } finally {
      this.pumping = false;
    }
  }

  private async executeJob(job: Job<TData, TResult>): Promise<void> {
    let leaseTimer: ReturnType<typeof setInterval> | undefined;
    const hasLeaseRenewal =
      job.leaseToken !== undefined &&
      typeof this.driver.renewLease === "function";
    const hasTimeout = job.timeoutMs !== undefined && job.timeoutMs > 0;
    let leaseAbortController: AbortController | undefined;

    if (hasLeaseRenewal || hasTimeout) {
      leaseAbortController = new AbortController();
      if ("signal" in job) {
        (job as { signal?: AbortSignal }).signal = leaseAbortController.signal;
      } else {
        Object.defineProperty(job, "signal", {
          value: leaseAbortController.signal,
          enumerable: false,
          configurable: true,
          writable: true,
        });
      }
    }

    if (hasLeaseRenewal) {
      const leaseWindowMs =
        job.leaseExpiresAt !== undefined && job.startedAt !== undefined
          ? Math.max(20, job.leaseExpiresAt - job.startedAt)
          : (this.driver.lockDurationMs ?? 30_000);
      const renewEveryMs = Math.max(10, Math.floor(leaseWindowMs / 2));
      const token = job.leaseToken!;
      const abortCtrl = leaseAbortController!;
      leaseTimer = setInterval(() => {
        if (this.closed) {
          return;
        }
        void this.driver
          .renewLease?.(this.name, job.id, token, leaseWindowMs)
          .then((renewed) => {
            if (renewed === false) {
              if (leaseTimer !== undefined) {
                clearInterval(leaseTimer);
                this.activeLeaseTimers.delete(leaseTimer);
                leaseTimer = undefined;
              }
              const lockErr = new Error(
                `Lease renewal failed for job "${job.id}" on queue "${this.name}".`,
              );
              if (!abortCtrl.signal.aborted) {
                abortCtrl.abort(lockErr);
              }
              void this.emitEvent("lockRenewalFailed", job, lockErr);
            }
          })
          .catch((rawErr) => {
            void this.emitEvent("error", job, ensureError(rawErr));
          });
      }, renewEveryMs);
      unrefTimer(leaseTimer);
      this.activeLeaseTimers.add(leaseTimer);
    }

    try {
      const handler = this.resolveHandler(job.name);
      const hasDiagSubscribers = jobsProcessChannel.hasSubscribers;
      const jobTraceparent = hasDiagSubscribers
        ? extractJobTraceparent(job)
        : undefined;
      if (!handler) {
        const missingErr = new Error(
          `No processor registered for job "${job.name}" on queue "${this.name}".`,
        );
        try {
          const dlqJob =
            (await this.driver.moveToDeadLetter<TData, TResult>(
              this.name,
              job.id,
              missingErr,
              job.leaseToken,
            )) ?? job;
          if (jobsProcessChannel.hasSubscribers) {
            const tp = jobTraceparent ?? extractJobTraceparent(job);
            this.publishProcessDiagnostic({
              phase: "error",
              queue: this.name,
              jobId: job.id,
              jobName: job.name,
              ...(job.groupId !== undefined ? { groupId: job.groupId } : {}),
              ...(tp !== undefined ? { traceparent: tp } : {}),
              attempt: job.attemptsMade + 1,
              durationMs: 0,
              status: dlqJob.status,
              error: missingErr,
            });
          }
          await this.emitEvent("dead-letter", dlqJob, missingErr);
        } catch (dlqRawErr) {
          await this.emitEvent("error", job, ensureError(dlqRawErr));
        }
        return;
      }

      if (
        job.childrenValues !== undefined &&
        typeof job.getChildrenValues !== "function"
      ) {
        const snapshot = { ...job.childrenValues };
        job.getChildrenValues = async <T = unknown>() =>
          ({ ...snapshot }) as Record<string, T>;
      }

      await this.emitEvent("active", job);

      const carrier = extractJobClsCarrier(job);
      const clsToRestore: ClsServiceLike | undefined = this.clsService;
      const processStartMs = jobsProcessChannel.hasSubscribers
        ? performance.now()
        : 0;
      const attemptNumber = job.attemptsMade + 1;

      const executeHandler = () => {
        if (jobsProcessChannel.hasSubscribers) {
          const tp = jobTraceparent ?? extractJobTraceparent(job);
          this.publishProcessDiagnostic({
            phase: "start",
            queue: this.name,
            jobId: job.id,
            jobName: job.name,
            ...(job.groupId !== undefined ? { groupId: job.groupId } : {}),
            ...(tp !== undefined ? { traceparent: tp } : {}),
            attempt: attemptNumber,
            status: "active",
          });
        }
        return this.runWithTimeout(job, handler, leaseAbortController);
      };

      let result: TResult | undefined;
      let handlerErr: Error | undefined;
      let failed = false;
      try {
        result = clsToRestore
          ? await this.clsPropagator.restore(
              clsToRestore,
              carrier,
              executeHandler,
            )
          : await executeHandler();
      } catch (rawErr) {
        failed = true;
        handlerErr = ensureError(rawErr);
      }

      if (!failed) {
        try {
          const completedJob = await this.driver.ack<TData, TResult>(
            this.name,
            job.id,
            result as TResult,
            job.leaseToken,
          );
          if (jobsProcessChannel.hasSubscribers) {
            const tp = jobTraceparent ?? extractJobTraceparent(job);
            const durationMs =
              processStartMs > 0
                ? Math.max(0, performance.now() - processStartMs)
                : 0;
            this.publishProcessDiagnostic({
              phase: "end",
              queue: this.name,
              jobId: job.id,
              jobName: job.name,
              ...(job.groupId !== undefined ? { groupId: job.groupId } : {}),
              ...(tp !== undefined ? { traceparent: tp } : {}),
              attempt: attemptNumber,
              durationMs,
              status: completedJob?.status ?? "completed",
            });
          }
          if (completedJob !== null) {
            await this.emitEvent("completed", completedJob, result);
          }
        } catch (ackRawErr) {
          await this.emitEvent("error", job, ensureError(ackRawErr));
        }
        return;
      }

      const err = handlerErr!;
      const nextAttempts = job.attemptsMade + 1;

      if (nextAttempts < job.maxAttempts) {
        const delayMs = calculateBackoffDelay(job.backoff, nextAttempts);
        const retryAt = Date.now() + delayMs;
        try {
          const nacked = await this.driver.nack<TData, TResult>(
            this.name,
            job.id,
            err,
            retryAt,
            job.leaseToken,
          );
          if (jobsProcessChannel.hasSubscribers) {
            const tp = jobTraceparent ?? extractJobTraceparent(job);
            const durationMs =
              processStartMs > 0
                ? Math.max(0, performance.now() - processStartMs)
                : 0;
            this.publishProcessDiagnostic({
              phase: "error",
              queue: this.name,
              jobId: job.id,
              jobName: job.name,
              ...(job.groupId !== undefined ? { groupId: job.groupId } : {}),
              ...(tp !== undefined ? { traceparent: tp } : {}),
              attempt: nextAttempts,
              durationMs,
              status: nacked?.status ?? (delayMs > 0 ? "delayed" : "waiting"),
              error: err,
            });
          }
          if (nacked !== null) {
            await this.emitEvent("failed", nacked, err);
            if (!this.closed && !this.workersClosing && !this.paused) {
              try {
                await this.scheduleNextDelayedWakeup();
              } catch (wakeupRawErr) {
                await this.emitEvent("error", job, ensureError(wakeupRawErr));
              }
            }
          }
        } catch (nackRawErr) {
          await this.emitEvent("error", job, ensureError(nackRawErr));
        }
      } else {
        try {
          const dlqJob = await this.driver.moveToDeadLetter<TData, TResult>(
            this.name,
            job.id,
            err,
            job.leaseToken,
          );
          if (jobsProcessChannel.hasSubscribers) {
            const tp = jobTraceparent ?? extractJobTraceparent(job);
            const durationMs =
              processStartMs > 0
                ? Math.max(0, performance.now() - processStartMs)
                : 0;
            this.publishProcessDiagnostic({
              phase: "error",
              queue: this.name,
              jobId: job.id,
              jobName: job.name,
              ...(job.groupId !== undefined ? { groupId: job.groupId } : {}),
              ...(tp !== undefined ? { traceparent: tp } : {}),
              attempt: nextAttempts,
              durationMs,
              status: dlqJob?.status ?? "dead-letter",
              error: err,
            });
          }
          if (dlqJob !== null) {
            await this.emitEvent("failed", dlqJob, err);
            await this.emitEvent("dead-letter", dlqJob, err);
          }
        } catch (dlqRawErr) {
          await this.emitEvent("error", job, ensureError(dlqRawErr));
        }
      }
    } finally {
      if (leaseTimer !== undefined) {
        clearInterval(leaseTimer);
        this.activeLeaseTimers.delete(leaseTimer);
      }
      this.inFlightCount--;
      this.notifyDrainIfIdle();
      if (!this.closed && !this.workersClosing && !this.paused) {
        this.triggerPump();
      }
    }
  }

  private async runWithTimeout(
    job: Job<TData, TResult>,
    handler: JobHandler<TData, TResult>,
    abortController: AbortController | undefined,
  ): Promise<TResult> {
    const invoke = handler as (
      job: Job<TData, TResult>,
      token?: string,
      signal?: AbortSignal,
    ) => Promise<TResult> | TResult;

    if (!job.timeoutMs || job.timeoutMs <= 0) {
      return await invoke(job, job.leaseToken, abortController?.signal);
    }

    const activeAbort = abortController ?? new AbortController();
    return await new Promise<TResult>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        this.activeJobTimers.delete(timer);
        if (!settled) {
          settled = true;
          const timeoutErr = new JobTimeoutError(job.id, job.timeoutMs!);
          if (!activeAbort.signal.aborted) {
            activeAbort.abort(timeoutErr);
          }
          reject(timeoutErr);
        }
      }, job.timeoutMs);
      unrefTimer(timer);
      this.activeJobTimers.add(timer);

      Promise.resolve()
        .then(() => invoke(job, job.leaseToken, activeAbort.signal))
        .then(
          (value) => {
            clearTimeout(timer);
            this.activeJobTimers.delete(timer);
            if (!settled) {
              settled = true;
              resolve(value);
            }
          },
          (err) => {
            clearTimeout(timer);
            this.activeJobTimers.delete(timer);
            if (!settled) {
              settled = true;
              reject(err);
            }
          },
        );
    });
  }

  private rebuildDequeueOptions(): void {
    if (!this.groupConcurrency && !this.limiter) {
      this.cachedDequeueOptions = undefined;
      return;
    }
    this.cachedDequeueOptions = {
      ...(this.groupConcurrency
        ? { groupConcurrency: this.groupConcurrency }
        : {}),
      ...(this.limiter ? { limiter: this.limiter } : {}),
    };
  }

  private getDequeueOptions(): QueueDequeueOptions | undefined {
    return this.cachedDequeueOptions;
  }

  private publishProcessDiagnostic(event: JobProcessDiagnosticEvent): void {
    if (!jobsProcessChannel.hasSubscribers) {
      return;
    }
    try {
      jobsProcessChannel.publish(event);
    } catch {
      // Isolate diagnostic subscriber errors
    }
  }

  private async scheduleNextDelayedWakeup(): Promise<void> {
    if (this.closed || this.workersClosing || this.paused) {
      return;
    }

    const now = Date.now();
    let delayMs: number | null = null;
    if (typeof this.driver.getNextDelayedTimestamp === "function") {
      const nextTs = await this.driver.getNextDelayedTimestamp(this.name);
      if (nextTs !== null) {
        delayMs = Math.max(0, nextTs - now);
      }
    } else {
      const counts = await this.driver.getCounts(this.name);
      if (counts.delayed > 0) {
        delayMs = this.pollIntervalMs;
      }
    }

    if (
      this.limiter &&
      typeof this.driver.getNextRateLimitTimestamp === "function"
    ) {
      const nextRateLimitTs = await this.driver.getNextRateLimitTimestamp(
        this.name,
        now,
        this.getDequeueOptions(),
      );
      if (nextRateLimitTs !== null) {
        const rateLimitDelay = Math.max(1, nextRateLimitTs - now);
        if (delayMs === null || rateLimitDelay < delayMs) {
          delayMs = rateLimitDelay;
        }
      }
    }

    if (delayMs === null || this.closed || this.workersClosing || this.paused) {
      return;
    }

    this.clearDelayedTimer();
    this.delayedTimer = setTimeout(() => {
      this.delayedTimer = undefined;
      this.triggerPump();
    }, delayMs);
    unrefTimer(this.delayedTimer);
  }

  private clearDelayedTimer(): void {
    if (this.delayedTimer !== undefined) {
      clearTimeout(this.delayedTimer);
      this.delayedTimer = undefined;
    }
  }

  private scheduleIdlePoll(): void {
    if (
      this.idlePollIntervalMs <= 0 ||
      this.closed ||
      this.workersClosing ||
      this.paused ||
      !this.hasHandlers() ||
      this.pollTimer !== undefined
    ) {
      return;
    }
    this.pollTimer = setTimeout(() => {
      this.pollTimer = undefined;
      this.triggerPump();
    }, this.idlePollIntervalMs);
    unrefTimer(this.pollTimer);
  }

  private clearPollTimer(): void {
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  private schedulePumpRetry(): void {
    if (
      this.closed ||
      this.workersClosing ||
      this.paused ||
      !this.hasHandlers()
    ) {
      return;
    }
    this.clearPumpRetryTimer();
    const baseDelayMs = Math.min(50, this.pollIntervalMs);
    const exponent = Math.min(this.pumpErrorCount - 1, 10);
    const delayMs = Math.min(5_000, baseDelayMs * 2 ** exponent);
    this.pumpRetryTimer = setTimeout(() => {
      this.pumpRetryTimer = undefined;
      this.triggerPump();
    }, delayMs);
    unrefTimer(this.pumpRetryTimer);
  }

  private clearPumpRetryTimer(): void {
    if (this.pumpRetryTimer !== undefined) {
      clearTimeout(this.pumpRetryTimer);
      this.pumpRetryTimer = undefined;
    }
  }

  private createLifecycleJob(): Job<TData, TResult> {
    const now = Date.now();
    return {
      id: "",
      queueName: this.name,
      name: "",
      data: undefined as TData,
      priority: 0,
      maxAttempts: 1,
      attemptsMade: 0,
      status: "waiting",
      removeOnComplete: false,
      createdAt: now,
      processAfter: now,
      stacktrace: [],
    };
  }

  private notifyDrainIfIdle(): void {
    if (this.inFlightCount === 0) {
      void this.emitLifecycleEvent("drained");
      if (this.drainWaiters.size > 0) {
        for (const waiter of [...this.drainWaiters]) {
          waiter();
        }
      }
    }
  }

  private async emitLifecycleEvent(event: BullMQQueueEventName): Promise<void> {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      return;
    }
    const stubJob = this.createLifecycleJob();
    for (const listener of [...set]) {
      try {
        await listener(stubJob);
      } catch {
        // Never allow event listener exceptions to crash the worker loop
      }
    }
  }

  private async emitEvent(
    event: BullMQQueueEventName,
    job: Job<TData, TResult>,
    payload?: unknown,
  ): Promise<void> {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      return;
    }
    for (const listener of [...set]) {
      try {
        await listener(job, payload);
      } catch {
        // Never allow event listener exceptions to crash the worker loop
      }
    }
  }
}
