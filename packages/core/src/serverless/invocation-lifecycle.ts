import type { BunestApplication } from "../application/bunest-application";
import {
  BunestFactory,
  type BunestCreateAutoOptions,
  type BunestCreateRoutesOptions,
  type BunestFetchHandlerOptions,
} from "../application/bunest-factory";
import { createServerlessError } from "../common/index";
import type { FunctionalRouteGroup } from "../http/index";
import type { IEntryNestModule } from "../interfaces/core-types.interface";
import {
  hasRegisteredServerlessFlushOwner,
  runServerlessFlushHooks,
  serverlessContextStorage,
  type OnInvocationEnd,
  type ServerlessExecutionContext,
  type ServerlessFlushHook,
} from "./serverless-context";

/**
 * Any valid Bunest entry target accepted by serverless adapters:
 * - A root `@Module()` class or `DynamicModule` (`AppModule`)
 * - One or more `defineRoutes()` / `implementContract()` functional route groups
 * - A `BunestCreateAutoOptions` config object (`{ routes, providers, imports, ... }`)
 */
export type ServerlessEntryTarget =
  | IEntryNestModule
  | FunctionalRouteGroup
  | readonly FunctionalRouteGroup[]
  | BunestCreateAutoOptions;

export interface ServerlessAppOptions extends BunestFetchHandlerOptions {
  /**
   * Optional providers/imports when `entry` is a `FunctionalRouteGroup` (or array of groups).
   */
  readonly routesOptions?: BunestCreateRoutesOptions;
  /**
   * Maximum milliseconds allowed for cold-start `BunestFactory.create()` + `configure()` + `init()`.
   * Throws `BUNEST_E060` when exceeded so the next invocation can retry cleanly.
   */
  readonly coldStartTimeoutMs?: number;
  /**
   * Automatically invoke registered `OnInvocationEnd` & `ServerlessFlushRegistry`
   * hooks at the end of every invocation.
   * @default true
   */
  readonly autoFlush?: boolean;
  /**
   * Maximum milliseconds to wait when draining `waitUntil` / flush hooks on
   * platforms without native post-response `waitUntil` (e.g. AWS Lambda).
   * @default 3000
   */
  readonly flushTimeoutMs?: number;
  /**
   * Optional custom flush hook executed after every invocation.
   */
  readonly onInvocationEnd?: ServerlessFlushHook;
}

export interface ServerlessLifecycleHandle {
  readonly ready: () => Promise<BunestApplication>;
  readonly warmup: () => Promise<BunestApplication>;
  readonly close: (signal?: string) => Promise<void>;
  readonly isReady: () => boolean;
  readonly runInvocation: <T>(
    ctx: ServerlessExecutionContext,
    fn: (app: BunestApplication) => Promise<T>,
    options?: { readonly deferFlushToWaitUntil?: boolean },
  ) => Promise<T>;
  [Symbol.asyncDispose](): Promise<void>;
}

function isFunctionalRouteGroup(value: unknown): value is FunctionalRouteGroup {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { routes?: unknown }).routes) &&
    !("module" in value)
  );
}

function isFunctionalRouteGroupArray(
  value: unknown,
): value is readonly FunctionalRouteGroup[] {
  return (
    Array.isArray(value) &&
    (value.length === 0 || isFunctionalRouteGroup(value[0]))
  );
}

function isCreateAutoOptions(value: unknown): value is BunestCreateAutoOptions {
  return (
    typeof value === "object" &&
    value !== null &&
    !("module" in value) &&
    !isFunctionalRouteGroup(value) &&
    !Array.isArray(value) &&
    ("routes" in value ||
      "controllers" in value ||
      "providers" in value ||
      "imports" in value ||
      "autoDiscover" in value ||
      "scan" in value)
  );
}

function hasOnInvocationEnd(value: unknown): value is OnInvocationEnd {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as OnInvocationEnd).onInvocationEnd === "function"
  );
}

async function createAppFromTarget(
  entry: ServerlessEntryTarget,
  options: ServerlessAppOptions,
): Promise<BunestApplication> {
  const {
    configure: _configure,
    routesOptions,
    coldStartTimeoutMs: _coldStart,
    autoFlush: _autoFlush,
    flushTimeoutMs: _flushTimeout,
    onInvocationEnd: _onEnd,
    ...createOptions
  } = options;

  if (isFunctionalRouteGroup(entry) || isFunctionalRouteGroupArray(entry)) {
    return BunestFactory.createRoutes(entry, {
      ...createOptions,
      ...(routesOptions ?? {}),
    });
  }
  if (isCreateAutoOptions(entry)) {
    return BunestFactory.createAuto({
      ...createOptions,
      ...entry,
    });
  }
  return BunestFactory.create(entry, createOptions);
}

/**
 * Discovers all singleton provider instances implementing `OnInvocationEnd`
 * from a bootstrapped `BunestApplication` (cached once per cold start).
 */
function collectProviderFlushHooks(
  app: BunestApplication,
): ServerlessFlushHook[] {
  const hooks: ServerlessFlushHook[] = [];
  const seen = new Set<unknown>();
  try {
    for (const wrapper of app.getModuleContainer().discoverProviders()) {
      const inst = wrapper.instance;
      if (
        inst &&
        typeof inst === "object" &&
        !seen.has(inst) &&
        hasOnInvocationEnd(inst) &&
        !hasRegisteredServerlessFlushOwner(inst)
      ) {
        seen.add(inst);
        hooks.push((ctx) => inst.onInvocationEnd(ctx));
      }
    }
  } catch {
    // Best-effort discovery; global `registerServerlessFlushHook` always runs
  }
  return hooks;
}

/**
 * Shared single-flight cold-start bootstrap, warm container reuse, invocation
 * context propagation, and end-of-invocation flush orchestrator.
 */
export function createServerlessLifecycleHost(
  entry: ServerlessEntryTarget,
  options: ServerlessAppOptions = {},
): ServerlessLifecycleHandle {
  const autoFlush = options.autoFlush !== false;
  const flushTimeoutMs = options.flushTimeoutMs ?? 3_000;
  const coldStartTimeoutMs = options.coldStartTimeoutMs;
  const customOnEnd = options.onInvocationEnd;

  let appInstance: BunestApplication | undefined;
  let providerFlushHooks: ServerlessFlushHook[] = [];
  let bootstrapPromise: Promise<BunestApplication> | undefined;
  let closingPromise: Promise<void> | undefined;

  const ensureBootstrapped = (): Promise<BunestApplication> => {
    if (appInstance) {
      return Promise.resolve(appInstance);
    }
    if (bootstrapPromise) {
      return bootstrapPromise;
    }

    let pending: Promise<BunestApplication> | undefined;
    pending = (async (): Promise<BunestApplication> => {
      let createdApp: BunestApplication | undefined;
      const bootstrapWork = (async (): Promise<BunestApplication> => {
        createdApp = await createAppFromTarget(entry, options);
        if (options.configure) {
          await options.configure(createdApp);
        }
        await createdApp.init();
        return createdApp;
      })();

      try {
        let readyApp: BunestApplication;
        if (
          coldStartTimeoutMs !== undefined &&
          coldStartTimeoutMs > 0 &&
          Number.isFinite(coldStartTimeoutMs)
        ) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            readyApp = await Promise.race([
              bootstrapWork,
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                  reject(
                    createServerlessError(
                      "BUNEST_E060",
                      `Serverless cold-start bootstrap exceeded ${coldStartTimeoutMs}ms timeout.`,
                      { coldStartTimeoutMs },
                    ),
                  );
                }, coldStartTimeoutMs);
              }),
            ]);
          } finally {
            if (timer !== undefined) {
              clearTimeout(timer);
            }
          }
        } else {
          readyApp = await bootstrapWork;
        }

        appInstance = readyApp;
        providerFlushHooks = collectProviderFlushHooks(readyApp);
        return readyApp;
      } catch (err) {
        if (createdApp) {
          await createdApp.close().catch(() => {});
        }
        throw err;
      } finally {
        if (bootstrapPromise === pending) {
          bootstrapPromise = undefined;
        }
      }
    })();

    bootstrapPromise = pending;
    return pending;
  };

  const close = (signal?: string): Promise<void> => {
    if (closingPromise) {
      return closingPromise;
    }
    const runClose = (async (): Promise<void> => {
      const inFlight = bootstrapPromise;
      const target =
        appInstance ??
        (inFlight ? await inFlight.catch(() => undefined) : undefined);
      appInstance = undefined;
      providerFlushHooks = [];
      bootstrapPromise = undefined;
      if (target) {
        await target.close(signal);
      }
    })();
    closingPromise = runClose.finally(() => {
      if (closingPromise === runClose) {
        closingPromise = undefined;
      }
    });
    return closingPromise;
  };

  const runInvocation = <T>(
    ctx: ServerlessExecutionContext,
    fn: (app: BunestApplication) => Promise<T>,
    runOptions?: { readonly deferFlushToWaitUntil?: boolean },
  ): Promise<T> => {
    return serverlessContextStorage.run(ctx, async () => {
      const app = appInstance ?? (await ensureBootstrapped());
      try {
        return await fn(app);
      } finally {
        if (autoFlush) {
          const extraHooks = customOnEnd
            ? [...providerFlushHooks, customOnEnd]
            : providerFlushHooks;
          const flushPromise = runServerlessFlushHooks(ctx, extraHooks);
          if (runOptions?.deferFlushToWaitUntil) {
            ctx.waitUntil(flushPromise);
          } else {
            ctx.waitUntil(flushPromise);
            await ctx.drainWaitUntil(flushTimeoutMs);
          }
        } else if (!runOptions?.deferFlushToWaitUntil) {
          await ctx.drainWaitUntil(flushTimeoutMs);
        }
      }
    });
  };

  return {
    ready: ensureBootstrapped,
    warmup: ensureBootstrapped,
    close,
    isReady: () => appInstance !== undefined,
    runInvocation,
    [Symbol.asyncDispose](): Promise<void> {
      return close();
    },
  };
}
