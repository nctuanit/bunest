/**
 * Zero-worker-thread Edge stub for `worker-pool.ts` (ADR-021).
 *
 * Selected automatically by `bunest build --preset=cloudflare` and
 * `bunest build --preset=deno-deploy` so Edge V8 isolate bundles drop
 * `worker-pool.ts`, `worker-slot.ts`, `protocol.ts`, `errors.ts`, and
 * `worker-contract.ts`.
 */
import { createServerlessError } from "@bunest/core/common";
import type {
  WorkerMapOptions,
  WorkerPoolHealthSnapshot,
  WorkerPoolLike,
  WorkerPoolOptions,
  WorkerPoolStats,
  WorkerRunOptions,
} from "./interfaces";
import type { WorkerContract } from "./worker-contract";

/** Diagnostics channel emitted around worker task dispatches (`start` / `end` / `error`). */
export const WORKERS_DISPATCH_CHANNEL = "bunest:workers:dispatch";

/** Diagnostics channel emitted on worker thread lifecycle transitions. */
export const WORKERS_LIFECYCLE_CHANNEL = "bunest:workers:lifecycle";

function unsupportedWorkerPoolError(operation: string, poolName?: string): Error {
  return createServerlessError(
    "BUNEST_E061",
    `WorkerPool operation "${operation}"${poolName ? ` (pool "${poolName}")` : ""} is not supported in Edge isolate runtimes (Cloudflare Workers / Deno Deploy). Run work inline or offload to a serverless queue instead.`,
    { operation, ...(poolName ? { pool: poolName } : {}) },
  );
}

function unsupportedWorkerPool(operation: string, poolName?: string): never {
  throw unsupportedWorkerPoolError(operation, poolName);
}

/**
 * Edge isolate stub for `WorkerPool` matching every public member signature and
 * throwing `BUNEST_E061` if instantiated on Edge runtimes.
 */
export class WorkerPool implements WorkerPoolLike {
  readonly name: string;
  readonly minThreads: number;
  readonly maxThreads: number;
  readonly maxQueueSize: number;

  constructor(options: WorkerPoolOptions) {
    unsupportedWorkerPool("constructor", options?.name);
  }

  get isClosed(): boolean {
    return true;
  }

  warmUp(_count?: number): Promise<void> {
    return Promise.reject(unsupportedWorkerPoolError("warmUp", this.name));
  }

  run<TInput = unknown, TOutput = unknown>(
    contract: WorkerContract<string, TInput, TOutput>,
    payload: TInput,
    options?: WorkerRunOptions,
  ): Promise<TOutput>;
  run<TInput = unknown, TOutput = unknown>(
    taskName: string,
    payload: TInput,
    options?: WorkerRunOptions,
  ): Promise<TOutput>;
  run<TInput = unknown, TOutput = unknown>(
    _taskOrContract: string | WorkerContract<string, TInput, TOutput>,
    _rawPayload: TInput,
    _options?: WorkerRunOptions,
  ): Promise<TOutput> {
    return Promise.reject(unsupportedWorkerPoolError("run", this.name));
  }

  map<TItem, TOutput = unknown>(
    _items: readonly TItem[],
    _taskOrContract: string | WorkerContract<string, TItem, TOutput>,
    _options: WorkerMapOptions = {},
  ): Promise<TOutput[]> {
    return Promise.reject(unsupportedWorkerPoolError("map", this.name));
  }

  broadcast(
    _event: string,
    _payload?: unknown,
    _transfer?: Bun.Transferable[],
  ): number {
    unsupportedWorkerPool("broadcast", this.name);
  }

  drain(): Promise<void> {
    return Promise.reject(unsupportedWorkerPoolError("drain", this.name));
  }

  close(_options?: {
    readonly force?: boolean;
    readonly timeoutMs?: number;
  }): Promise<void> {
    return Promise.reject(unsupportedWorkerPoolError("close", this.name));
  }

  [Symbol.asyncDispose](): Promise<void> {
    return Promise.reject(
      unsupportedWorkerPoolError("Symbol.asyncDispose", this.name),
    );
  }

  getStats(): WorkerPoolStats {
    unsupportedWorkerPool("getStats", this.name);
  }

  getHealthSnapshot(): WorkerPoolHealthSnapshot {
    unsupportedWorkerPool("getHealthSnapshot", this.name);
  }
}
