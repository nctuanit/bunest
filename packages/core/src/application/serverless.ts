import {
  detectRuntime,
  runtimeAllEnv,
  type DetectedRuntime,
} from "../common/index";
import type { BunServerLike } from "../http/index";
import type { BunestApplication } from "./bunest-application";
import type { BunestFetchHandlerOptions } from "./bunest-factory";
import {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
} from "../serverless/invocation-lifecycle";
import {
  createServerlessContext,
  type ServerlessPlatform,
} from "../serverless/serverless-context";

/**
 * WinterTC-compatible `{ fetch(req: Request): Promise<Response> }` handler
 * with single-flight lazy cold-start initialization and graceful teardown.
 */
export interface WinterTcFetchHandler {
  /**
   * Standard WinterTC / Bun / Edge Fetch handler entrypoint.
   * Concurrent cold-start requests share a single `BunestFactory.create()` + `init()`.
   */
  fetch(req: Request, envOrServer?: unknown, ctx?: unknown): Promise<Response>;
  /** Triggers or awaits the single-flight bootstrap and returns the ready `BunestApplication`. */
  readonly ready: () => Promise<BunestApplication>;
  /** Gracefully shuts down the lazily bootstrapped application (if initialized or in flight). */
  readonly close: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

/** Options accepted by `createBunestServer(AppModule, options)`. */
export interface BunestServerOptions extends ServerlessAppOptions {
  /** Optional port exposed on the returned Bun default-export server object. */
  readonly port?: number;
  /** Optional hostname exposed on the returned Bun default-export server object. */
  readonly hostname?: string;
  /** Optional idle timeout (seconds) forwarded to Bun default-export servers. */
  readonly idleTimeout?: number;
  /** Optional development flag forwarded to Bun default-export servers. */
  readonly development?: boolean;
  /** Optional max request body size forwarded to Bun default-export servers. */
  readonly maxRequestBodySize?: number;
}

/**
 * Bun & WinterTC-compatible server export returned by `createBunestServer()`,
 * usable directly as `export default createBunestServer(AppModule, { port: 3000 })`
 * or invoked via `.fetch(req)` in serverless/edge runtimes.
 */
export interface BunestServerHandler extends WinterTcFetchHandler {
  readonly port?: number;
  readonly hostname?: string;
  readonly idleTimeout?: number;
  readonly development?: boolean;
  readonly maxRequestBodySize?: number;
}

const RUNTIME_TO_SERVERLESS_PLATFORM: Readonly<
  Record<DetectedRuntime, ServerlessPlatform>
> = {
  "cloudflare-workers": "cloudflare",
  deno: "deno-deploy",
  "vercel-edge": "vercel",
  bun: "bun",
  node: "wintertc",
  unknown: "wintertc",
};

function isBunServerLike(value: unknown): value is BunServerLike {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.upgrade === "function" ||
    typeof candidate.requestIP === "function" ||
    typeof candidate.stop === "function"
  );
}

/**
 * Creates a WinterTC-compatible `{ fetch(req: Request): Promise<Response> }`
 * serverless/edge adapter with single-flight cold-start initialization.
 *
 * Concurrent cold-start requests share one `BunestFactory.create()` + `configure()`
 * + `app.init()` execution without racing; if initialization fails, the next
 * request cleanly retries.
 */
export function createFetchHandler(
  rootModule: ServerlessEntryTarget,
  options: ServerlessAppOptions = {},
): WinterTcFetchHandler {
  const host = createServerlessLifecycleHost(rootModule, options);

  return {
    async fetch(
      req: Request,
      envOrServer?: unknown,
      rawCtx?: unknown,
    ): Promise<Response> {
      if (isBunServerLike(envOrServer)) {
        const app = await host.ready();
        return app.getHttpAdapter().fetch(req, envOrServer);
      }

      const envObj: Record<string, unknown> = { ...runtimeAllEnv() };
      if (envOrServer && typeof envOrServer === "object") {
        Object.assign(envObj, envOrServer as Record<string, unknown>);
      }
      const cfCtx = rawCtx as
        | { waitUntil?: (p: Promise<unknown>) => void }
        | undefined;
      const nativeWaitUntil =
        cfCtx && typeof cfCtx.waitUntil === "function"
          ? (p: Promise<unknown>) => cfCtx.waitUntil!(p)
          : undefined;
      const platform: ServerlessPlatform =
        RUNTIME_TO_SERVERLESS_PLATFORM[detectRuntime()];

      const ctx = createServerlessContext({
        platform,
        env: envObj,
        rawEvent: req,
        rawContext: rawCtx,
        nativeWaitUntil,
      });

      return host.runInvocation(ctx, (app) => app.fetch(req), {
        deferFlushToWaitUntil: Boolean(nativeWaitUntil),
      });
    },
    ready: host.ready,
    close: host.close,
    [Symbol.asyncDispose](): Promise<void> {
      return host.close();
    },
  };
}

/**
 * Creates a Bun & WinterTC-compatible server handler object
 * (`export default createBunestServer(AppModule, { port: 3000 })`) backed by
 * single-flight cold-start initialization.
 */
export function createBunestServer(
  rootModule: ServerlessEntryTarget,
  options: BunestServerOptions = {},
): BunestServerHandler {
  const {
    port,
    hostname,
    idleTimeout,
    development,
    maxRequestBodySize,
    ...fetchHandlerOptions
  } = options;

  const handler = createFetchHandler(rootModule, fetchHandlerOptions);

  return {
    ...(port !== undefined ? { port } : {}),
    ...(hostname !== undefined ? { hostname } : {}),
    ...(idleTimeout !== undefined ? { idleTimeout } : {}),
    ...(development !== undefined ? { development } : {}),
    ...(maxRequestBodySize !== undefined ? { maxRequestBodySize } : {}),
    fetch: handler.fetch,
    ready: handler.ready,
    close: handler.close,
    [Symbol.asyncDispose](): Promise<void> {
      return handler.close();
    },
  };
}
