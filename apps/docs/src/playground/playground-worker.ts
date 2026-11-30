/**
 * Browser Web Worker host for the Bunest Interactive Playground (Cloudflare Workers isolate model).
 *
 * Isolates user TypeScript execution off the main UI thread with:
 * - Thin-core base bundle + on-demand lazy `@bunest/*` package chunks via `importScripts()`
 * - Direct `MessageChannel` fast lane to the Preview `<iframe>` (zero Main Thread hop)
 * - Cloudflare-Workers-style `caches.default`, `EDGE_KV`, `waitUntil()`, and timer tracking
 * - Deferred OpenAPI RPC (`GET_OPENAPI`) & instant `WARM` isolate readiness handshake
 */
import type {
  PlaygroundWorkerRequest,
  PlaygroundWorkerResponse,
} from "./protocol";

// Minimal browser-worker `process` shim for any package code checking `process.env.NODE_ENV`
const g = globalThis as Record<PropertyKey, unknown>;
if (typeof g.process === "undefined") {
  g.process = {
    env: { NODE_ENV: "development" },
    cwd: () => "/",
    versions: {},
  };
}

import { PlaygroundEngine } from "./playground-engine";

interface WorkerImportScriptsGlobal {
  importScripts?: (...urls: string[]) => void;
  location?: { href?: string };
  caches?: { default?: unknown };
  EDGE_CACHE?: unknown;
}

const workerGlobal = globalThis as unknown as WorkerImportScriptsGlobal;

function resolveLazyChunkUrl(chunkId: string): string {
  const rel = `./pg-pkgs/${chunkId}.js`;
  try {
    const href = workerGlobal.location?.href;
    if (href && /^https?:\/\//i.test(href)) {
      return new URL(rel, href).href;
    }
  } catch {
    // Fall back to relative path in simulated test environments
  }
  return rel;
}

const engine = new PlaygroundEngine({
  loadLazyChunk: (chunkId) => {
    if (typeof workerGlobal.importScripts === "function") {
      workerGlobal.importScripts(resolveLazyChunkUrl(chunkId));
    }
  },
});

// Expose Cloudflare-Workers-style `caches.default` backed by the isolate's EdgeCache
try {
  if (!workerGlobal.caches || !workerGlobal.caches.default) {
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      writable: true,
      value: {
        default: workerGlobal.EDGE_CACHE,
      },
    });
  }
} catch {
  // Some browser environments expose read-only globalThis.caches; EDGE_CACHE stays available
}

// Track user timers/intervals so rebooting clears lingering handles cleanly
const activeTimers = new Set<ReturnType<typeof setTimeout>>();
const activeIntervals = new Set<ReturnType<typeof setInterval>>();
const rawSetTimeout = globalThis.setTimeout.bind(globalThis);
const rawClearTimeout = globalThis.clearTimeout.bind(globalThis);
const rawSetInterval = globalThis.setInterval.bind(globalThis);
const rawClearInterval = globalThis.clearInterval.bind(globalThis);

function clearTrackedTimers(): void {
  for (const id of activeTimers) rawClearTimeout(id);
  for (const id of activeIntervals) rawClearInterval(id);
  activeTimers.clear();
  activeIntervals.clear();
}

type WorkerTimerFn = (...args: unknown[]) => void;

(globalThis as unknown as { setTimeout: typeof setTimeout }).setTimeout = ((
  fn: WorkerTimerFn | string,
  delay?: number,
  ...args: unknown[]
) => {
  const id = rawSetTimeout(
    (...cbArgs: unknown[]) => {
      activeTimers.delete(id);
      if (typeof fn === "function") fn(...cbArgs);
    },
    delay,
    ...args,
  );
  activeTimers.add(id);
  return id;
}) as typeof setTimeout;

(globalThis as unknown as { setInterval: typeof setInterval }).setInterval = ((
  fn: WorkerTimerFn | string,
  delay?: number,
  ...args: unknown[]
) => {
  const id = rawSetInterval(fn as WorkerTimerFn, delay, ...args);
  activeIntervals.add(id);
  return id;
}) as typeof setInterval;

interface DirectPreviewPortMessage {
  readonly __bunestPreview?: string;
  readonly kind?: string;
  readonly reqId?: number;
  readonly method?: string;
  readonly path?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}

interface WorkerMessagePortLike {
  onmessage: ((event: { data: DirectPreviewPortMessage }) => void | Promise<void>) | null;
  postMessage(message: unknown): void;
  close?: () => void;
}

interface WorkerScopeLike {
  postMessage(message: PlaygroundWorkerResponse): void;
  onmessage:
    | ((event: {
        data: PlaygroundWorkerRequest;
        ports?: readonly WorkerMessagePortLike[];
      }) => void | Promise<void>)
    | null;
}

const workerSelf = globalThis as unknown as WorkerScopeLike;
const bootOriginMs =
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

const post = (msg: PlaygroundWorkerResponse): void => {
  workerSelf.postMessage(msg);
};

// Direct Worker <-> Preview <iframe> MessagePort fast lane (bypasses Main Thread!)
let previewPort: WorkerMessagePortLike | null = null;
let previewChannelToken = "";

function detachPreviewPort(): void {
  if (previewPort) {
    previewPort.onmessage = null;
    try {
      previewPort.close?.();
    } catch {
      // Ignore already-closed ports
    }
    previewPort = null;
  }
}

function attachPreviewPort(port: WorkerMessagePortLike, token: string): void {
  detachPreviewPort();
  previewPort = port;
  previewChannelToken = token;

  port.onmessage = async (ev) => {
    const raw = ev.data;
    if (!raw || raw.__bunestPreview !== previewChannelToken) return;
    if (raw.kind !== "fetch" || typeof raw.reqId !== "number") return;

    const method = (raw.method ?? "GET").toUpperCase();
    const path = raw.path ?? "/";
    const result = await engine.sendRequest(
      {
        method,
        path,
        headers: raw.headers,
        body: raw.body,
      },
      { directChannel: true },
    );

    // 1. Reply IMMEDIATELY to the Preview iframe over the direct MessagePort
    if (result.ok) {
      port.postMessage({
        __bunestPreviewReply: previewChannelToken,
        reqId: raw.reqId,
        ok: true,
        status: result.status,
        statusText: result.statusText,
        headers: { ...result.headers },
        bodyText: result.bodyText,
      });
    } else {
      port.postMessage({
        __bunestPreviewReply: previewChannelToken,
        reqId: raw.reqId,
        ok: false,
        status: 500,
        statusText: "Internal Server Error",
        headers: {},
        bodyText: "",
        error: result.message,
      });
    }

    // 2. Asynchronously stream X-Ray Pipeline trace & logs to Main Thread
    post({
      id: 0,
      type: "PREVIEW_TRACE",
      method,
      path,
      result,
    });
  };
}

workerSelf.onmessage = async (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "WARM") {
    const now =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now();
    post({
      id: msg.id,
      type: "WARM_OK",
      warmMs: Math.max(0, Math.round((now - bootOriginMs) * 100) / 100),
    });
    return;
  }

  if (msg.type === "ATTACH_PREVIEW_PORT") {
    const port = event.ports?.[0];
    if (port) {
      attachPreviewPort(port, msg.channelToken);
    }
    return;
  }

  if (msg.type === "RESET") {
    clearTrackedTimers();
    engine.resetEdgeState();
    await engine.close();
    post({ id: msg.id, type: "RESET_OK" });
    return;
  }

  if (msg.type === "BOOT") {
    clearTrackedTimers();
    const result = await engine.boot(msg.files, {
      deferOpenApi: msg.deferOpenApi,
      force: msg.force,
    });
    post({ id: msg.id, type: "BOOT_RESULT", result });
    return;
  }

  if (msg.type === "GET_OPENAPI") {
    const openapi = engine.getOpenApiDocument();
    post({ id: msg.id, type: "OPENAPI_RESULT", openapi });
    return;
  }

  if (msg.type === "REQUEST") {
    const result = await engine.sendRequest(msg.request);
    post({ id: msg.id, type: "REQUEST_RESULT", result });
  }
};
