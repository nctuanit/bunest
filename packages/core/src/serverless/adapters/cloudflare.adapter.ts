import type { BunestApplication } from "../../application/bunest-application";
import {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
} from "../invocation-lifecycle";
import { createServerlessContext } from "../serverless-context";
import {
  dispatchCronTrigger,
  dispatchQueueTrigger,
  type ServerlessQueueMessage,
} from "../trigger-dispatcher";

/** Structural subset of Cloudflare Workers `ExecutionContext`. */
export interface CloudflareWorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

/** Structural subset of Cloudflare Workers `ScheduledController`. */
export interface CloudflareScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
  noRetry?(): void;
}

/** Structural subset of Cloudflare Workers `Message<T>`. */
export interface CloudflareQueueMessage<T = unknown> {
  readonly id: string;
  readonly timestamp: Date | number;
  readonly body: T;
  readonly attempts?: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

/** Structural subset of Cloudflare Workers `MessageBatch<T>`. */
export interface CloudflareMessageBatch<T = unknown> {
  readonly queue: string;
  readonly messages: readonly CloudflareQueueMessage<T>[];
  ackAll(): void;
  retryAll(options?: { delaySeconds?: number }): void;
}

export type CloudflareScheduledHandler<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
> =
  | string
  | ((
      controller: CloudflareScheduledController,
      app: BunestApplication,
      env: TEnv,
    ) => void | Promise<void>);

export type CloudflareQueueHandler<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
> =
  | string
  | ((
      batch: CloudflareMessageBatch,
      app: BunestApplication,
      env: TEnv,
    ) => void | Promise<void>);

export interface CloudflareHandlerOptions<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
> extends ServerlessAppOptions {
  /**
   * Optional map from Cloudflare cron expression (e.g. `"0 * * * *"`) or `"*"`
   * to a `@Cron()` job name or custom callback. When omitted, the adapter
   * dispatches directly to `SchedulerRegistry.runCronJob(controller.cron)`.
   */
  readonly scheduled?: Readonly<Record<string, CloudflareScheduledHandler<TEnv>>>;
  /**
   * Optional map from Cloudflare queue name (or `"*"`) to a `@Processor()`
   * queue name or custom batch callback. When omitted, the adapter dispatches
   * directly to `QueueRegistry.dispatchServerlessBatch(batch.queue, messages)`.
   */
  readonly queues?: Readonly<Record<string, CloudflareQueueHandler<TEnv>>>;
  /**
   * Optional request path prefix to strip before routing (e.g. `"/api"`).
   */
  readonly basePath?: string;
}

export interface CloudflareWorkerHandler<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
> {
  fetch(
    request: Request,
    env?: TEnv,
    ctx?: CloudflareWorkerExecutionContext,
  ): Promise<Response>;
  scheduled(
    controller: CloudflareScheduledController,
    env?: TEnv,
    ctx?: CloudflareWorkerExecutionContext,
  ): Promise<void>;
  queue(
    batch: CloudflareMessageBatch,
    env?: TEnv,
    ctx?: CloudflareWorkerExecutionContext,
  ): Promise<void>;
  readonly ready: () => Promise<BunestApplication>;
  readonly warmup: () => Promise<BunestApplication>;
  readonly close: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

function stripBasePathFromRequest(req: Request, basePath?: string): Request {
  if (!basePath || basePath === "/") {
    return req;
  }
  const normalizedBase = basePath.startsWith("/") ? basePath : `/${basePath}`;
  const trimmedBase = normalizedBase.endsWith("/")
    ? normalizedBase.slice(0, -1)
    : normalizedBase;
  const url = new URL(req.url);
  if (
    url.pathname === trimmedBase ||
    url.pathname.startsWith(`${trimmedBase}/`)
  ) {
    url.pathname = url.pathname.slice(trimmedBase.length) || "/";
    return new Request(url.toString(), req);
  }
  return req;
}

/**
 * Creates a Cloudflare Workers module-syntax handler exporting `fetch()`,
 * `scheduled()`, and `queue()`, with single-flight cold-start bootstrap,
 * per-invocation `env` binding propagation (`D1`, `KV`, `R2`, secrets), and
 * automatic `ctx.waitUntil()` telemetry flushing.
 */
export function createCloudflareHandler<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
>(
  entry: ServerlessEntryTarget,
  options: CloudflareHandlerOptions<TEnv> = {},
): CloudflareWorkerHandler<TEnv> {
  const { scheduled: scheduledMap, queues: queuesMap, basePath, ...appOptions } =
    options;
  const host = createServerlessLifecycleHost(entry, appOptions);

  const makeCtx = (
    env: TEnv | undefined,
    cfCtx: CloudflareWorkerExecutionContext | undefined,
    rawEvent: unknown,
    invocationId?: string,
  ) =>
    createServerlessContext<TEnv>({
      platform: "cloudflare",
      invocationId,
      env: (env ?? {}) as TEnv,
      rawEvent,
      rawContext: cfCtx,
      nativeWaitUntil: cfCtx ? (p) => cfCtx.waitUntil(p) : undefined,
    });

  return {
    async fetch(
      request: Request,
      env?: TEnv,
      cfCtx?: CloudflareWorkerExecutionContext,
    ): Promise<Response> {
      const rayId = request.headers.get("cf-ray") ?? undefined;
      const ctx = makeCtx(env, cfCtx, request, rayId);
      const effectiveReq = stripBasePathFromRequest(request, basePath);
      return host.runInvocation(ctx, (app) => app.fetch(effectiveReq), {
        deferFlushToWaitUntil: Boolean(cfCtx),
      });
    },

    async scheduled(
      controller: CloudflareScheduledController,
      env?: TEnv,
      cfCtx?: CloudflareWorkerExecutionContext,
    ): Promise<void> {
      const ctx = makeCtx(env, cfCtx, controller);
      await host.runInvocation(
        ctx,
        async (app) => {
          const target = scheduledMap?.[controller.cron] ?? scheduledMap?.["*"];
          if (typeof target === "function") {
            await target(controller, app, (env ?? {}) as TEnv);
            return;
          }
          const jobKey = typeof target === "string" ? target : controller.cron;
          await dispatchCronTrigger(app, jobKey, controller);
        },
        { deferFlushToWaitUntil: Boolean(cfCtx) },
      );
    },

    async queue(
      batch: CloudflareMessageBatch,
      env?: TEnv,
      cfCtx?: CloudflareWorkerExecutionContext,
    ): Promise<void> {
      const ctx = makeCtx(env, cfCtx, batch);
      await host.runInvocation(
        ctx,
        async (app) => {
          const target = queuesMap?.[batch.queue] ?? queuesMap?.["*"];
          if (typeof target === "function") {
            await target(batch, app, (env ?? {}) as TEnv);
            return;
          }
          const queueName = typeof target === "string" ? target : batch.queue;
          const mapped: ServerlessQueueMessage[] = batch.messages.map((m) => ({
            id: m.id,
            body: m.body,
            queue: queueName,
            attempts: m.attempts,
            timestamp:
              m.timestamp instanceof Date
                ? m.timestamp.getTime()
                : Number(m.timestamp),
          }));
          const result = await dispatchQueueTrigger(app, queueName, mapped);
          const succeeded = new Set(result.succeededIds);
          const failed = new Set(result.failedItems.map((f) => f.id));
          for (const msg of batch.messages) {
            if (failed.has(msg.id)) {
              msg.retry();
            } else if (succeeded.has(msg.id)) {
              msg.ack();
            } else {
              msg.ack();
            }
          }
        },
        { deferFlushToWaitUntil: Boolean(cfCtx) },
      );
    },

    ready: host.ready,
    warmup: host.warmup,
    close: host.close,
    [Symbol.asyncDispose](): Promise<void> {
      return host.close();
    },
  };
}
