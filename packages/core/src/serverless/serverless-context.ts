import {
  ContextStorage,
  createParamDecorator,
  createServerlessError,
  Injectable,
  registerAmbientEnvProvider,
  runtimeUuidv7,
  type ExecutionContext,
} from "../common/index";

/** Supported serverless / edge platform identifiers (ADR-021). */
export type ServerlessPlatform =
  | "aws-lambda"
  | "vercel"
  | "cloudflare"
  | "deno-deploy"
  | "container"
  | "bun"
  | "wintertc";

/**
 * Per-invocation execution context propagated automatically across async boundaries
 * via `ServerlessContextStorage` (`AsyncLocalStorage` / TC39 `AsyncContext.Variable`).
 */
export interface ServerlessExecutionContext<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
  TEvent = unknown,
  TRawContext = unknown,
> {
  readonly platform: ServerlessPlatform;
  readonly invocationId: string;
  readonly env: TEnv;
  readonly rawEvent?: TEvent;
  readonly rawContext?: TRawContext;
  readonly startedAt: number;
  readonly deadlineMs?: number;
  readonly signal?: AbortSignal;
  /**
   * Registers background work (e.g. OTLP trace flush, audit logging, cache warming)
   * that must outlive or flush cleanly at the end of the invocation.
   */
  waitUntil(promise: Promise<unknown>): void;
  /**
   * Awaits all locally queued `waitUntil()` promises (bounded by `timeoutMs`).
   * Used on platforms without a native post-response `waitUntil` (e.g. AWS Lambda).
   */
  drainWaitUntil(timeoutMs?: number): Promise<void>;
}

/**
 * Optional provider lifecycle interface invoked at the end of every serverless
 * invocation (for flushing telemetry, buffered logs, or releasing per-invocation resources).
 */
export interface OnInvocationEnd {
  onInvocationEnd(
    ctx: ServerlessExecutionContext,
  ): void | Promise<void>;
}

export type ServerlessFlushHook = (
  ctx: ServerlessExecutionContext,
) => void | Promise<void>;

export interface CreateServerlessContextOptions<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
  TEvent = unknown,
  TRawContext = unknown,
> {
  readonly platform: ServerlessPlatform;
  readonly invocationId?: string;
  readonly env?: TEnv;
  readonly rawEvent?: TEvent;
  readonly rawContext?: TRawContext;
  readonly deadlineMs?: number;
  readonly signal?: AbortSignal;
  readonly nativeWaitUntil?: (promise: Promise<unknown>) => void;
}

const SERVERLESS_STORAGE_KEY = Symbol.for(
  "bunest:serverless:context-storage",
);
const SERVERLESS_FLUSH_HOOKS_KEY = Symbol.for(
  "bunest:serverless:flush-hooks",
);
const SERVERLESS_FLUSH_OWNERS_KEY = Symbol.for(
  "bunest:serverless:flush-owners",
);
const SERVERLESS_AMBIENT_REGISTERED_KEY = Symbol.for(
  "bunest:serverless:ambient-env-registered",
);

function getSharedFlushOwners(): Map<object, number> {
  const g = globalThis as Record<PropertyKey, unknown>;
  let owners = g[SERVERLESS_FLUSH_OWNERS_KEY] as
    | Map<object, number>
    | undefined;
  if (!owners) {
    owners = new Map<object, number>();
    g[SERVERLESS_FLUSH_OWNERS_KEY] = owners;
  }
  return owners;
}

function getSharedContextStorage(): ContextStorage<ServerlessExecutionContext> {
  const g = globalThis as Record<PropertyKey, unknown>;
  let storage = g[SERVERLESS_STORAGE_KEY] as
    | ContextStorage<ServerlessExecutionContext>
    | undefined;
  if (!storage) {
    storage = new ContextStorage<ServerlessExecutionContext>();
    g[SERVERLESS_STORAGE_KEY] = storage;
  }
  return storage;
}

function getSharedFlushHooks(): Set<ServerlessFlushHook> {
  const g = globalThis as Record<PropertyKey, unknown>;
  let hooks = g[SERVERLESS_FLUSH_HOOKS_KEY] as
    | Set<ServerlessFlushHook>
    | undefined;
  if (!hooks) {
    hooks = new Set<ServerlessFlushHook>();
    g[SERVERLESS_FLUSH_HOOKS_KEY] = hooks;
  }
  return hooks;
}

/**
 * Ambient per-invocation context storage shared across `@bunest/core`,
 * `@bunest/orm`, `@bunest/cache`, `@bunest/storage`, `@bunest/jobs`, and `@bunest/observability`.
 */
export const serverlessContextStorage: ContextStorage<ServerlessExecutionContext> =
  getSharedContextStorage();

// Register ambient env provider once so `ConfigService` & `runtimeEnv()` read per-request `env` automatically
const globalRecord = globalThis as Record<PropertyKey, unknown>;
if (!globalRecord[SERVERLESS_AMBIENT_REGISTERED_KEY]) {
  globalRecord[SERVERLESS_AMBIENT_REGISTERED_KEY] = true;
  registerAmbientEnvProvider(
    () => serverlessContextStorage.getStore()?.env,
  );
}

/**
 * Constructs a `ServerlessExecutionContext` backed by either a platform-native
 * `waitUntil` (Cloudflare Workers / Vercel) or an internal drainable promise queue (AWS Lambda).
 */
export function createServerlessContext<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
  TEvent = unknown,
  TRawContext = unknown,
>(
  options: CreateServerlessContextOptions<TEnv, TEvent, TRawContext>,
): ServerlessExecutionContext<TEnv, TEvent, TRawContext> {
  const pending: Promise<unknown>[] = [];
  const nativeWaitUntil = options.nativeWaitUntil;
  const env = (options.env ?? {}) as TEnv;

  return {
    platform: options.platform,
    invocationId: options.invocationId ?? runtimeUuidv7(),
    env,
    rawEvent: options.rawEvent,
    rawContext: options.rawContext,
    startedAt: Date.now(),
    deadlineMs: options.deadlineMs,
    signal: options.signal,
    waitUntil(promise: Promise<unknown>): void {
      const safe = Promise.resolve(promise).catch(() => {
        // Swallow unhandled rejections from background waitUntil work
      });
      if (nativeWaitUntil) {
        try {
          nativeWaitUntil(safe);
          return;
        } catch {
          // Fall back to local queue if platform waitUntil threw
        }
      }
      pending.push(safe);
    },
    async drainWaitUntil(timeoutMs = 5_000): Promise<void> {
      if (pending.length === 0) {
        return;
      }
      const batch = pending.splice(0, pending.length);
      if (timeoutMs <= 0 || !Number.isFinite(timeoutMs)) {
        await Promise.allSettled(batch);
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled(batch),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, timeoutMs);
          }),
        ]);
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    },
  };
}

/**
 * Returns the active `ServerlessExecutionContext` for the current async execution chain, if any.
 */
export function getServerlessContext<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
  TEvent = unknown,
  TRawContext = unknown,
>(): ServerlessExecutionContext<TEnv, TEvent, TRawContext> | undefined {
  return serverlessContextStorage.getStore() as
    | ServerlessExecutionContext<TEnv, TEvent, TRawContext>
    | undefined;
}

/**
 * Returns the active per-invocation serverless environment/bindings map (`env`).
 */
export function getServerlessEnv<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
>(): TEnv | undefined {
  return serverlessContextStorage.getStore()?.env as TEnv | undefined;
}

/**
 * Resolves a required dynamic runtime binding (e.g. Cloudflare `D1Database`,
 * `KVNamespace`, `R2Bucket`) from the active serverless `env`, throwing `BUNEST_E062`
 * with actionable guidance when missing.
 */
export function resolveServerlessBinding<TBinding = unknown>(
  bindingName: string,
  expectedKind?: string,
): TBinding {
  const ctx = serverlessContextStorage.getStore();
  const env = ctx?.env;
  if (!env || !(bindingName in env) || env[bindingName] === undefined) {
    const kindHint = expectedKind ? ` (${expectedKind})` : "";
    throw createServerlessError(
      "BUNEST_E062",
      `Serverless binding "${bindingName}"${kindHint} was not found in active invocation env${ctx ? ` (platform=${ctx.platform})` : " (no active ServerlessExecutionContext)"}.`,
      { bindingName, ...(expectedKind ? { expectedKind } : {}), platform: ctx?.platform ?? null },
    );
  }
  return env[bindingName] as TBinding;
}

/**
 * Registers background work with the active serverless invocation's `waitUntil()`.
 * Outside a serverless context, the promise runs detached with errors safely caught.
 */
export function waitUntil(promise: Promise<unknown>): void {
  const ctx = serverlessContextStorage.getStore();
  if (ctx) {
    ctx.waitUntil(promise);
    return;
  }
  Promise.resolve(promise).catch(() => {});
}

/**
 * Registers a global end-of-invocation flush hook (used by `@bunest/observability`
 * `Tracer` / `OtlpMetricsExporter`, custom loggers, or DB adapters).
 * Passing `owner` deduplicates providers that also implement `OnInvocationEnd`.
 * Returns an unregister function.
 */
export function registerServerlessFlushHook(
  hook: ServerlessFlushHook,
  owner?: object,
): () => void {
  const hooks = getSharedFlushHooks();
  const owners = getSharedFlushOwners();
  hooks.add(hook);
  if (owner) {
    owners.set(owner, (owners.get(owner) ?? 0) + 1);
  }
  let unregistered = false;
  return () => {
    if (unregistered) return;
    unregistered = true;
    hooks.delete(hook);
    if (owner) {
      const next = (owners.get(owner) ?? 1) - 1;
      if (next <= 0) {
        owners.delete(owner);
      } else {
        owners.set(owner, next);
      }
    }
  };
}

/**
 * Returns `true` when `owner` already has a registered global flush hook
 * (used by `ServerlessLifecycleHost` to avoid invoking `OnInvocationEnd` twice).
 */
export function hasRegisteredServerlessFlushOwner(owner: object): boolean {
  return getSharedFlushOwners().has(owner);
}

/**
 * Runs all registered global flush hooks plus optional provider `onInvocationEnd` hooks.
 */
export async function runServerlessFlushHooks(
  ctx: ServerlessExecutionContext,
  extraHooks: readonly ServerlessFlushHook[] = [],
): Promise<void> {
  const hooks = [...getSharedFlushHooks(), ...extraHooks];
  if (hooks.length === 0) {
    return;
  }
  await Promise.allSettled(
    hooks.map((hook) => Promise.resolve().then(() => hook(ctx))),
  );
}

/** DI injection token for the ambient `ServerlessContextService`. */
export const SERVERLESS_CONTEXT = Symbol.for("bunest:serverless:context-token");

/** DI injection token for accessing the active serverless environment helper. */
export const SERVERLESS_ENV = Symbol.for("bunest:serverless:env-token");

/**
 * Injectable helper service exposing per-invocation serverless metadata, `env`
 * bindings, `waitUntil()`, and deadline `AbortSignal` to any singleton or
 * request-scoped service without causing scope leaks (ADR-012).
 */
@Injectable()
export class ServerlessContextService<
  TEnv extends Record<string, unknown> = Record<string, unknown>,
> {
  get current(): ServerlessExecutionContext<TEnv> | undefined {
    return getServerlessContext<TEnv>();
  }

  get platform(): ServerlessPlatform | undefined {
    return getServerlessContext()?.platform;
  }

  get invocationId(): string | undefined {
    return getServerlessContext()?.invocationId;
  }

  get env(): TEnv {
    return (getServerlessEnv<TEnv>() ?? {}) as TEnv;
  }

  get signal(): AbortSignal | undefined {
    return getServerlessContext()?.signal;
  }

  getBinding<TBinding = unknown>(
    bindingName: keyof TEnv & string,
    expectedKind?: string,
  ): TBinding {
    return resolveServerlessBinding<TBinding>(bindingName, expectedKind);
  }

  waitUntil(promise: Promise<unknown>): void {
    waitUntil(promise);
  }
}

/**
 * Parameter decorator injecting the active `ServerlessExecutionContext`
 * (`platform`, `invocationId`, `env`, `waitUntil`, `signal`, `rawEvent`).
 */
export const ExecutionCtx = createParamDecorator(
  (_data: unknown, _ctx: ExecutionContext) => getServerlessContext(),
);

/**
 * Parameter decorator injecting the active serverless `env` object (or a specific
 * key when `@ServerlessEnv("MY_KEY")` is passed).
 */
export const ServerlessEnv = createParamDecorator(
  (key: string | undefined, _ctx: ExecutionContext) => {
    const env = getServerlessEnv();
    if (!env) {
      return undefined;
    }
    return key !== undefined ? env[key] : env;
  },
);

/**
 * Parameter decorator injecting the raw platform event (e.g. AWS Lambda
 * `APIGatewayProxyEventV2`, `SQSEvent`, or Cloudflare `ScheduledController`).
 */
export const RawEvent = createParamDecorator(
  (_data: unknown, _ctx: ExecutionContext) => getServerlessContext()?.rawEvent,
);
