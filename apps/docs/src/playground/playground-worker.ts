/**
 * Browser Web Worker host for the Bunest Interactive Playground.
 *
 * Isolates user TypeScript compilation and real `@bunest/core` execution off
 * the main UI thread so infinite loops can be cleanly terminated by the host.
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

const engine = new PlaygroundEngine();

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

interface WorkerScopeLike {
  postMessage(message: PlaygroundWorkerResponse): void;
  onmessage: ((event: { data: PlaygroundWorkerRequest }) => void | Promise<void>) | null;
}

const workerSelf = globalThis as unknown as WorkerScopeLike;

const post = (msg: PlaygroundWorkerResponse): void => {
  workerSelf.postMessage(msg);
};

workerSelf.onmessage = async (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "RESET") {
    clearTrackedTimers();
    await engine.close();
    post({ id: msg.id, type: "RESET_OK" });
    return;
  }

  if (msg.type === "BOOT") {
    clearTrackedTimers();
    const result = await engine.boot(msg.files);
    post({ id: msg.id, type: "BOOT_RESULT", result });
    return;
  }

  if (msg.type === "REQUEST") {
    const result = await engine.sendRequest(msg.request);
    post({ id: msg.id, type: "REQUEST_RESULT", result });
  }
};
