import type { BunPlugin } from "bun";
import {
  existsSyncPath,
  join,
  readDirSyncNames,
  removePath,
  resolve,
} from "../src/common/index";

const PKG_DIR = resolve(import.meta.dir, "..");
const SRC_DIR = join(PKG_DIR, "src");
const DIST_DIR = join(PKG_DIR, "dist");

const MAIN_ENTRYPOINTS = [
  join(SRC_DIR, "index.ts"),
  join(SRC_DIR, "common/index.ts"),
  join(SRC_DIR, "http/index.ts"),
  join(SRC_DIR, "config/index.ts"),
  join(SRC_DIR, "client/index.ts"),
  join(SRC_DIR, "client/typed-client-entry.ts"),
  join(SRC_DIR, "ws/index.ts"),
  join(SRC_DIR, "i18n/index.ts"),
  join(SRC_DIR, "serverless/index.ts"),
];

/**
 * Externalizes side-effectful `reflect-shim` and runtime-conditional `fs-runtime`
 * + `async-context` into package-private `#*` imports (resolved via `package.json#imports`),
 * keeping shared `dist/index-*.js` chunks 100% free of `node:*` imports and side effects.
 */
const isolateCoreAdaptersPlugin: BunPlugin = {
  name: "bunest-core-isolate-adapters",
  setup(build) {
    build.onResolve({ filter: /(?:^|[\\/])reflect-shim(?:\.ts)?$/ }, () => ({
      path: "#metadata/reflect-shim",
      external: true,
    }));
    build.onResolve({ filter: /(?:^|[\\/])fs-runtime(?:\.ts)?$/ }, () => ({
      path: "#runtime/fs-runtime",
      external: true,
    }));
    build.onResolve({ filter: /(?:^|[\\/])async-context(?:\.ts)?$/ }, () => ({
      path: "#runtime/async-context",
      external: true,
    }));
  },
};

function assertBuildSuccess(
  label: string,
  result: Awaited<ReturnType<typeof Bun.build>>,
): void {
  if (result.success) {
    return;
  }
  console.error(`[packages/core build] Failed (${label}):`);
  for (const log of result.logs) {
    console.error(`  [${log.level}] ${log.message}`);
  }
  process.exit(1);
}

// Clean stale top-level hashed JS chunks without deleting emitted `.d.ts` declarations.
if (existsSyncPath(DIST_DIR)) {
  for (const name of readDirSyncNames(DIST_DIR)) {
    if (/^(?:index|chunk)-[a-z0-9]+\.js$/i.test(name)) {
      await removePath(join(DIST_DIR, name), { force: true });
    }
  }
}

// 1. Build all 9 public subpath entrypoints with code splitting and isolated `#*` adapters.
assertBuildSuccess(
  "public entrypoints",
  await Bun.build({
    entrypoints: MAIN_ENTRYPOINTS,
    root: SRC_DIR,
    outdir: DIST_DIR,
    target: "bun",
    format: "esm",
    splitting: true,
    plugins: [isolateCoreAdaptersPlugin],
  }),
);

// 2. Build isolated side-effectful reflect-shim modules (full + Edge slim).
assertBuildSuccess(
  "reflect-shim",
  await Bun.build({
    entrypoints: [
      join(SRC_DIR, "common/metadata/reflect-shim.ts"),
      join(SRC_DIR, "common/metadata/reflect-shim.edge.ts"),
    ],
    outdir: DIST_DIR,
    target: "browser",
    format: "esm",
    splitting: false,
  }),
);

// 3. Build isolated Bun/Node runtime adapters (`node:fs`, `node:child_process`, `node:async_hooks`).
assertBuildSuccess(
  "runtime adapters (bun/node)",
  await Bun.build({
    entrypoints: [
      join(SRC_DIR, "common/runtime/fs-runtime.ts"),
      join(SRC_DIR, "common/runtime/async-context.ts"),
    ],
    outdir: join(DIST_DIR, "runtime"),
    target: "bun",
    format: "esm",
    splitting: false,
  }),
);

// 4. Build isolated zero-`node:*` Edge/Browser runtime adapters.
assertBuildSuccess(
  "runtime adapters (edge/browser)",
  await Bun.build({
    entrypoints: [
      join(SRC_DIR, "common/runtime/fs-runtime.edge.ts"),
      join(SRC_DIR, "common/runtime/async-context.edge.ts"),
    ],
    outdir: join(DIST_DIR, "runtime"),
    target: "browser",
    format: "esm",
    splitting: false,
  }),
);
