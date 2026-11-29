import type { BunestApplication } from "../../application/bunest-application";
import {
  detectRuntime,
  runtimeAllEnv,
  type DetectedRuntime,
} from "../../common/index";
import {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
} from "../invocation-lifecycle";
import {
  createServerlessContext,
  type ServerlessPlatform,
} from "../serverless-context";

export interface EdgeHandlerOptions extends ServerlessAppOptions {
  /** Optional explicit platform tag (auto-detected by default). */
  readonly platform?: ServerlessPlatform;
  /** Optional basePath to strip before routing. */
  readonly basePath?: string;
}

export interface EdgeFetchHandler {
  fetch(
    request: Request,
    infoOrEnv?: unknown,
    ctx?: { waitUntil?: (promise: Promise<unknown>) => void },
  ): Promise<Response>;
  readonly ready: () => Promise<BunestApplication>;
  readonly warmup: () => Promise<BunestApplication>;
  readonly close: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

const EDGE_RUNTIME_TO_PLATFORM: Readonly<
  Record<DetectedRuntime, ServerlessPlatform>
> = {
  deno: "deno-deploy",
  "cloudflare-workers": "cloudflare",
  "vercel-edge": "vercel",
  bun: "bun",
  node: "wintertc",
  unknown: "wintertc",
};

/**
 * Generic WinterTC / Deno Deploy / Edge Web Fetch handler with single-flight
 * bootstrap, ambient env propagation, and `waitUntil` flushing.
 *
 * Works directly with `Deno.serve(handler.fetch)` or `export default createEdgeHandler(...)`.
 */
export function createEdgeHandler(
  entry: ServerlessEntryTarget,
  options: EdgeHandlerOptions = {},
): EdgeFetchHandler {
  const { platform: explicitPlatform, basePath, ...appOptions } = options;
  const host = createServerlessLifecycleHost(entry, appOptions);

  const resolvePlatform = (): ServerlessPlatform =>
    explicitPlatform ?? EDGE_RUNTIME_TO_PLATFORM[detectRuntime()];

  return {
    async fetch(
      request: Request,
      infoOrEnv?: unknown,
      rawCtx?: { waitUntil?: (promise: Promise<unknown>) => void },
    ): Promise<Response> {
      const envObj: Record<string, unknown> = { ...runtimeAllEnv() };
      if (
        infoOrEnv &&
        typeof infoOrEnv === "object" &&
        !("remoteAddr" in infoOrEnv) &&
        typeof (infoOrEnv as { upgrade?: unknown }).upgrade !== "function"
      ) {
        Object.assign(envObj, infoOrEnv as Record<string, unknown>);
      }
      const nativeWaitUntil =
        rawCtx && typeof rawCtx.waitUntil === "function"
          ? (p: Promise<unknown>) => rawCtx.waitUntil!(p)
          : undefined;
      const ctx = createServerlessContext({
        platform: resolvePlatform(),
        env: envObj,
        rawEvent: request,
        rawContext: rawCtx ?? infoOrEnv,
        nativeWaitUntil,
      });

      let effectiveReq = request;
      if (basePath && basePath !== "/") {
        const prefix = basePath.startsWith("/") ? basePath : `/${basePath}`;
        const trimmed = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
        const url = new URL(request.url);
        if (url.pathname === trimmed || url.pathname.startsWith(`${trimmed}/`)) {
          url.pathname = url.pathname.slice(trimmed.length) || "/";
          effectiveReq = new Request(url.toString(), request);
        }
      }

      return host.runInvocation(ctx, (app) => app.fetch(effectiveReq), {
        deferFlushToWaitUntil: Boolean(nativeWaitUntil),
      });
    },
    ready: host.ready,
    warmup: host.warmup,
    close: host.close,
    [Symbol.asyncDispose](): Promise<void> {
      return host.close();
    },
  };
}
