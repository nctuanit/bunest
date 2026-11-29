import type {
  ClsServiceLike,
  DiscoveryService,
  InstanceWrapper,
} from "@bunest/core";
import { isFunction, isObject, isString } from "@bunest/core/common";
import type { QueueEvents } from "./hosts/queue-events-host.class";
import type {
  BullMQQueueEventName,
  BullMQWorkerLike,
  Job,
  QueueEventListener,
} from "./interfaces";

/**
 * Minimal structural contract satisfied by `Queue` so `queue-helpers.ts` can
 * wrap and bridge queues without creating circular imports with `queue.ts`.
 */
export interface QueueHandleLike<TData = unknown, TResult = unknown> {
  readonly name: string;
  on(
    event: BullMQQueueEventName,
    listener: QueueEventListener<TData, TResult>,
  ): () => void;
  off(
    event: BullMQQueueEventName,
    listener: QueueEventListener<TData, TResult>,
  ): void;
  pause(): void;
  resume(): void;
  close(): Promise<void>;
}

/**
 * Returns all unique provider and controller wrappers from `DiscoveryService`.
 */
export function getAllLoadedWrappers(
  discoveryService: DiscoveryService | undefined,
): InstanceWrapper[] {
  if (!discoveryService) {
    return [];
  }
  const seen = new Set<InstanceWrapper>();
  const wrappers: InstanceWrapper[] = [];
  for (const wrapper of [
    ...discoveryService.getProviders(),
    ...discoveryService.getControllers(),
  ]) {
    if (!seen.has(wrapper)) {
      seen.add(wrapper);
      wrappers.push(wrapper);
    }
  }
  return wrappers;
}

/**
 * Resolves the constructor metatype from an `InstanceWrapper`.
 */
export function resolveWrapperMetatype(
  wrapper: InstanceWrapper,
): Function | undefined {
  if (isObject(wrapper.instance)) {
    const ctor = (wrapper.instance as { constructor?: unknown }).constructor;
    if (isFunction(ctor)) {
      return ctor;
    }
  }
  return isFunction(wrapper.metatype) ? wrapper.metatype : undefined;
}

/**
 * Type guard checking whether a provider instance implements `ClsServiceLike`.
 */
export function isClsServiceLikeInstance(
  value: unknown,
  token?: unknown,
): value is ClsServiceLike {
  if (!isObject(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.isActive !== "function" ||
    typeof candidate.get !== "function" ||
    typeof candidate.run !== "function"
  ) {
    return false;
  }
  if (
    typeof candidate.getId === "function" &&
    typeof candidate.set === "function" &&
    typeof candidate.runWith === "function" &&
    typeof candidate.runChild === "function"
  ) {
    return true;
  }
  return typeof token === "function" && token.name === "ClsService";
}

/**
 * Discovers a registered `ClsServiceLike` provider from `DiscoveryService`.
 */
export function discoverClsService(
  discoveryService: DiscoveryService | undefined,
): ClsServiceLike | undefined {
  if (!discoveryService) {
    return undefined;
  }
  for (const wrapper of discoveryService.getProviders()) {
    if (isClsServiceLikeInstance(wrapper.instance, wrapper.token)) {
      return wrapper.instance;
    }
  }
  return undefined;
}

/**
 * Extracts a human-readable failure reason from a job failure error or job record.
 */
export function extractFailedReason(
  job: Pick<Job<unknown, unknown>, "failedReason">,
  err: unknown,
): string {
  return err instanceof Error
    ? err.message
    : (job.failedReason ?? String(err ?? ""));
}

/**
 * Normalizes an `Error | string` into `{ message, stack? }` for queue drivers.
 */
export function formatError(error: Error | string): {
  message: string;
  stack?: string;
} {
  if (isString(error)) {
    return { message: error };
  }
  return {
    message: error.message || String(error),
    stack: error.stack,
  };
}

/**
 * Unrefs a timer handle when supported by the runtime so background timers do
 * not keep the event loop alive on shutdown.
 */
export function unrefTimer(timer: { unref?: () => void }): void {
  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

/**
 * Adapts a native Bunest `Queue` to the structural `BullMQWorkerLike` handle
 * expected by `WorkerHost.worker`.
 */
export function createQueueWorkerHandle<TData = unknown, TResult = unknown>(
  queue: QueueHandleLike<TData, TResult>,
): BullMQWorkerLike<TData, TResult> {
  return {
    name: queue.name,
    on(event: string, listener: (...args: unknown[]) => void) {
      queue.on(event, listener as QueueEventListener<TData, TResult>);
      return this;
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      queue.off(event, listener as QueueEventListener<TData, TResult>);
      return this;
    },
    async pause() {
      queue.pause();
    },
    resume() {
      queue.resume();
    },
    async waitUntilReady() {
      return;
    },
    async close() {
      await queue.close();
    },
  };
}

/**
 * Bridges native Bunest `Queue` lifecycle events onto a `QueueEvents` emitter
 * and registers cleanup with `queueEvents._trackUnbinder`.
 */
export function bindQueueToQueueEvents<TData = unknown, TResult = unknown>(
  queue: QueueHandleLike<TData, TResult>,
  queueEvents: QueueEvents,
): () => void {
  let eventSeq = 0;
  const nextId = () => `${Date.now()}-${++eventSeq}`;
  const unbinders: Array<() => void> = [];

  unbinders.push(
    queue.on("added", (job) => {
      queueEvents.emit("added", { jobId: job.id, name: job.name }, nextId());
    }),
  );
  unbinders.push(
    queue.on("delayed", (job, delay) => {
      queueEvents.emit(
        "delayed",
        {
          jobId: job.id,
          delay: typeof delay === "number" ? delay : job.processAfter,
        },
        nextId(),
      );
    }),
  );
  unbinders.push(
    queue.on("active", (job) => {
      queueEvents.emit("active", { jobId: job.id, prev: "waiting" }, nextId());
    }),
  );
  unbinders.push(
    queue.on("completed", (job, result) => {
      queueEvents.emit(
        "completed",
        {
          jobId: job.id,
          returnvalue: result ?? job.returnValue,
          prev: "active",
        },
        nextId(),
      );
    }),
  );
  unbinders.push(
    queue.on("failed", (job, err) => {
      queueEvents.emit(
        "failed",
        {
          jobId: job.id,
          failedReason: extractFailedReason(job, err),
          prev: "active",
        },
        nextId(),
      );
    }),
  );
  unbinders.push(
    queue.on("stalled", (job) => {
      queueEvents.emit("stalled", { jobId: job.id }, nextId());
    }),
  );
  unbinders.push(
    queue.on("dead-letter", (job, err) => {
      queueEvents.emit(
        "dead-letter",
        { jobId: job.id, failedReason: extractFailedReason(job, err) },
        nextId(),
      );
    }),
  );
  unbinders.push(
    queue.on("paused", () => {
      queueEvents.emit("paused", {}, nextId());
    }),
  );
  unbinders.push(
    queue.on("resumed", () => {
      queueEvents.emit("resumed", {}, nextId());
    }),
  );
  unbinders.push(
    queue.on("drained", () => {
      queueEvents.emit("drained", nextId());
    }),
  );

  const cleanup = () => {
    for (const unbind of unbinders.splice(0)) {
      unbind();
    }
  };
  queueEvents._trackUnbinder(cleanup);
  return cleanup;
}
