import type { BunestApplication } from "../../application/bunest-application";
import { runtimeAllEnv, timingSafeEqualStr } from "../../common/index";
import {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
} from "../invocation-lifecycle";
import { createServerlessContext } from "../serverless-context";
import { dispatchCronTrigger } from "../trigger-dispatcher";

const VERCEL_REQUEST_CONTEXT_SYMBOL = Symbol.for("@vercel/request-context");

function getVercelNativeWaitUntil():
  | ((promise: Promise<unknown>) => void)
  | undefined {
  const g = globalThis as Record<PropertyKey, unknown>;
  const ctxHost = g[VERCEL_REQUEST_CONTEXT_SYMBOL] as
    | { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined }
    | undefined;
  const active = ctxHost?.get?.();
  if (active && typeof active.waitUntil === "function") {
    return (p) => active.waitUntil!(p);
  }
  return undefined;
}

export interface VercelHandlerOptions extends ServerlessAppOptions {
  /**
   * Optional basePath to strip from incoming requests (e.g. `"/api"`).
   */
  readonly basePath?: string;
  /**
   * When enabled, requests to `cronPathPrefix` (default `"/api/cron"`) verify
   * `Authorization: Bearer ${CRON_SECRET}` before dispatching to `@Cron()` handlers.
   */
  readonly cron?: {
    readonly pathPrefix?: string;
    readonly secret?: string;
    readonly verifySecret?: boolean;
  };
}

export interface VercelHandler {
  fetch(req: Request): Promise<Response>;
  readonly GET: (req: Request) => Promise<Response>;
  readonly POST: (req: Request) => Promise<Response>;
  readonly PUT: (req: Request) => Promise<Response>;
  readonly PATCH: (req: Request) => Promise<Response>;
  readonly DELETE: (req: Request) => Promise<Response>;
  readonly HEAD: (req: Request) => Promise<Response>;
  readonly OPTIONS: (req: Request) => Promise<Response>;
  /**
   * Helper to run a Vercel Cron route (`vercel.json#crons`) backed by `@Cron()`.
   */
  readonly handleCron: (
    req: Request,
    jobName?: string,
  ) => Promise<Response>;
  readonly ready: () => Promise<BunestApplication>;
  readonly warmup: () => Promise<BunestApplication>;
  readonly close: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

/**
 * Creates a Vercel Functions (Bun Runtime `bun1.x` or Web Fetch) handler exporting
 * `{ fetch, GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS, handleCron }`.
 * Automatically integrates with Vercel's ambient `@vercel/request-context` `waitUntil()`.
 */
export function createVercelHandler(
  entry: ServerlessEntryTarget,
  options: VercelHandlerOptions = {},
): VercelHandler {
  const { basePath, cron: cronConfig, ...appOptions } = options;
  const host = createServerlessLifecycleHost(entry, appOptions);

  const normalizeRequest = (req: Request): Request => {
    if (!basePath || basePath === "/") return req;
    const prefix = basePath.startsWith("/") ? basePath : `/${basePath}`;
    const trimmed = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
    const url = new URL(req.url);
    if (url.pathname === trimmed || url.pathname.startsWith(`${trimmed}/`)) {
      url.pathname = url.pathname.slice(trimmed.length) || "/";
      return new Request(url.toString(), req);
    }
    return req;
  };

  const verifyCronAuth = (req: Request): Response | undefined => {
    const shouldVerify = cronConfig?.verifySecret ?? true;
    if (!shouldVerify) return undefined;
    const expectedSecret = cronConfig?.secret ?? runtimeAllEnv().CRON_SECRET;
    if (!expectedSecret) {
      return undefined;
    }
    const auth = req.headers.get("authorization") ?? "";
    const expected = `Bearer ${expectedSecret}`;
    if (!timingSafeEqualStr(auth, expected)) {
      return new Response(
        JSON.stringify({ statusCode: 401, message: "Unauthorized cron invocation" }),
        { status: 401, headers: { "content-type": "application/json; charset=utf-8" } },
      );
    }
    return undefined;
  };

  const handleCron = async (req: Request, explicitJobName?: string): Promise<Response> => {
    const authErr = verifyCronAuth(req);
    if (authErr) return authErr;

    const url = new URL(req.url);
    const prefix = cronConfig?.pathPrefix ?? "/api/cron";
    const derived =
      explicitJobName ??
      url.searchParams.get("job") ??
      url.pathname.replace(prefix, "").replace(/^\/+/, "");
    const nativeWaitUntil = getVercelNativeWaitUntil();
    const ctx = createServerlessContext({
      platform: "vercel",
      invocationId: req.headers.get("x-vercel-id") ?? undefined,
      env: runtimeAllEnv(),
      rawEvent: req,
      nativeWaitUntil,
    });

    await host.runInvocation(
      ctx,
      async (app) => {
        await dispatchCronTrigger(app, derived, req);
      },
      { deferFlushToWaitUntil: Boolean(nativeWaitUntil) },
    );
    return new Response(
      JSON.stringify({ ok: true, job: derived }),
      { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
    );
  };

  const fetchFn = async (req: Request): Promise<Response> => {
    if (cronConfig) {
      const prefix = cronConfig.pathPrefix ?? "/api/cron";
      const pathname = new URL(req.url).pathname;
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
        return handleCron(req);
      }
    }
    const nativeWaitUntil = getVercelNativeWaitUntil();
    const ctx = createServerlessContext({
      platform: "vercel",
      invocationId: req.headers.get("x-vercel-id") ?? undefined,
      env: runtimeAllEnv(),
      rawEvent: req,
      nativeWaitUntil,
    });
    const normalized = normalizeRequest(req);
    return host.runInvocation(ctx, (app) => app.fetch(normalized), {
      deferFlushToWaitUntil: Boolean(nativeWaitUntil),
    });
  };

  return {
    fetch: fetchFn,
    GET: fetchFn,
    POST: fetchFn,
    PUT: fetchFn,
    PATCH: fetchFn,
    DELETE: fetchFn,
    HEAD: fetchFn,
    OPTIONS: fetchFn,
    handleCron,
    ready: host.ready,
    warmup: host.warmup,
    close: host.close,
    [Symbol.asyncDispose](): Promise<void> {
      return host.close();
    },
  };
}
