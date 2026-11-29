import type { BunestApplication } from "../../application/bunest-application";
import { runtimeAllEnv } from "../../common/index";
import {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
} from "../invocation-lifecycle";
import {
  createServerlessContext,
  runServerlessFlushHooks,
} from "../serverless-context";

export interface ServerlessContainerOptions extends ServerlessAppOptions {
  /**
   * Listening port (defaults to `Number(process.env.PORT)` or `8080` on Cloud Run / `3000` otherwise).
   */
  readonly port?: number;
  /**
   * Listening hostname (defaults to `"0.0.0.0"` for container platforms).
   */
  readonly hostname?: string;
  /**
   * Built-in liveness endpoint path (`false` to disable).
   * @default "/_healthz"
   */
  readonly healthPath?: string | false;
  /**
   * Built-in readiness endpoint path (`false` to disable). Returns 503 while draining.
   * @default "/_readyz"
   */
  readonly readyPath?: string | false;
  /**
   * Maximum milliseconds to wait for in-flight requests and telemetry flush during
   * `SIGTERM` / `SIGINT` shutdown (Cloud Run gives 10s; default is 9000ms).
   * @default 9000
   */
  readonly drainTimeoutMs?: number;
  /**
   * Install `SIGTERM` / `SIGINT` process listeners automatically.
   * @default true
   */
  readonly handleSignals?: boolean;
}

export interface ServerlessContainerHandle {
  readonly app: BunestApplication;
  readonly port: number;
  readonly url: string;
  readonly shutdown: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

/**
 * Starts a Bunest application tuned for scale-to-zero serverless container
 * platforms (Google Cloud Run, Fly.io Machines, Railway, Render, AWS App Runner)
 * with fast boot, `PORT` auto-detection, `/_healthz` & `/_readyz` probes, and
 * bounded `SIGTERM` graceful draining + telemetry flushing.
 */
export async function startServerlessContainer(
  entry: ServerlessEntryTarget,
  options: ServerlessContainerOptions = {},
): Promise<ServerlessContainerHandle> {
  const env = runtimeAllEnv();
  const envPort = env.PORT !== undefined ? Number(env.PORT) : undefined;
  const defaultPort = env.K_SERVICE ? 8080 : 3000;
  let port = defaultPort;
  if (options.port !== undefined) {
    port = options.port;
  } else if (envPort !== undefined && Number.isFinite(envPort)) {
    port = envPort;
  }
  const hostname = options.hostname ?? "0.0.0.0";
  const healthPath = options.healthPath === undefined ? "/_healthz" : options.healthPath;
  const readyPath = options.readyPath === undefined ? "/_readyz" : options.readyPath;
  const drainTimeoutMs = options.drainTimeoutMs ?? 9_000;
  const handleSignals = options.handleSignals !== false;

  const host = createServerlessLifecycleHost(entry, {
    ...options,
    autoFlush: false,
  });

  const app = await host.ready();
  let draining = false;

  const adapter = app.getHttpAdapter();
  if (healthPath) {
    adapter.get(healthPath, () =>
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      }),
    );
  }
  if (readyPath) {
    adapter.get(readyPath, () =>
      new Response(
        JSON.stringify({ status: draining ? "draining" : "ready" }),
        {
          status: draining ? 503 : 200,
          headers: { "content-type": "application/json; charset=utf-8" },
        },
      ),
    );
  }

  await app.listen(port, hostname);
  const actualUrl = (await app.getUrl()) ?? `http://${hostname}:${port}`;
  const actualPort = Number(new URL(actualUrl).port || port);

  let shutdownPromise: Promise<void> | undefined;
  const onSigTerm = () => {
    void shutdown("SIGTERM");
  };
  const onSigInt = () => {
    void shutdown("SIGINT");
  };

  const shutdown = (signal?: string): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }
    draining = true;
    if (handleSignals && typeof process !== "undefined" && typeof process.off === "function") {
      process.off("SIGTERM", onSigTerm);
      process.off("SIGINT", onSigInt);
    }
    shutdownPromise = (async () => {
      const ctx = createServerlessContext({
        platform: "container",
        env: runtimeAllEnv(),
      });
      const flushAndClose = (async () => {
        await runServerlessFlushHooks(
          ctx,
          options.onInvocationEnd ? [options.onInvocationEnd] : [],
        );
        await host.close(signal);
      })();
      if (drainTimeoutMs > 0 && Number.isFinite(drainTimeoutMs)) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            flushAndClose,
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, drainTimeoutMs);
            }),
          ]);
        } finally {
          if (timer !== undefined) {
            clearTimeout(timer);
          }
        }
      } else {
        await flushAndClose;
      }
    })();
    return shutdownPromise;
  };

  if (handleSignals && typeof process !== "undefined" && typeof process.on === "function") {
    process.on("SIGTERM", onSigTerm);
    process.on("SIGINT", onSigInt);
  }

  return {
    app,
    port: actualPort,
    url: actualUrl,
    shutdown,
    [Symbol.asyncDispose](): Promise<void> {
      return shutdown();
    },
  };
}
