import type { BunPlugin } from "bun";
import {
  dirname,
  ensureDir,
  existsSyncPath,
  join,
  readDirSyncNames,
  statSyncPath,
} from "@bunest/core";

const SRC_DIR = import.meta.dirname;
const DOCS_ROOT = dirname(SRC_DIR);
const REPO_ROOT = dirname(dirname(DOCS_ROOT));
const PACKAGES_DIR = join(REPO_ROOT, "packages");

const WORKSPACE_SRC_MAP: Readonly<Record<string, string>> = {
  "@bunest/core": join(PACKAGES_DIR, "core/src/index.ts"),
  "@bunest/core/common": join(PACKAGES_DIR, "core/src/common/index.ts"),
  "@bunest/core/http": join(PACKAGES_DIR, "core/src/http/index.ts"),
  "@bunest/core/config": join(PACKAGES_DIR, "core/src/config/index.ts"),
  "@bunest/core/client": join(PACKAGES_DIR, "core/src/client/index.ts"),
  "@bunest/core/ws": join(PACKAGES_DIR, "core/src/ws/index.ts"),
  "@bunest/core/i18n": join(PACKAGES_DIR, "core/src/i18n/index.ts"),
  "@bunest/core/serverless": join(PACKAGES_DIR, "core/src/serverless/index.ts"),
  "@bunest/validation": join(PACKAGES_DIR, "validation/src/index.ts"),
  "@bunest/validation/schema": join(PACKAGES_DIR, "validation/src/schema/index.ts"),
  "@bunest/validation/validator": join(PACKAGES_DIR, "validation/src/validator/index.ts"),
  "@bunest/validation/transformer": join(PACKAGES_DIR, "validation/src/transformer/index.ts"),
  "@bunest/validation/standard-schema": join(PACKAGES_DIR, "validation/src/standard-schema/index.ts"),
  "@bunest/swagger": join(PACKAGES_DIR, "swagger/src/index.ts"),
  "@bunest/observability": join(PACKAGES_DIR, "observability/src/index.ts"),
  "@bunest/observability/devtools": join(PACKAGES_DIR, "observability/src/devtools/index.ts"),
  "@bunest/observability/health": join(PACKAGES_DIR, "observability/src/health/index.ts"),
  "@bunest/observability/metrics": join(PACKAGES_DIR, "observability/src/metrics/index.ts"),
  "@bunest/observability/tracing": join(PACKAGES_DIR, "observability/src/tracing/index.ts"),
  "@bunest/cache": join(PACKAGES_DIR, "cache/src/index.ts"),
  "@bunest/messaging": join(PACKAGES_DIR, "messaging/src/index.ts"),
  "@bunest/messaging/events": join(PACKAGES_DIR, "messaging/src/events/index.ts"),
  "@bunest/messaging/cqrs": join(PACKAGES_DIR, "messaging/src/cqrs/index.ts"),
  "@bunest/security": join(PACKAGES_DIR, "security/src/index.ts"),
  "@bunest/resilience": join(PACKAGES_DIR, "resilience/src/index.ts"),
  "@bunest/graphql": join(PACKAGES_DIR, "graphql/src/index.ts"),
  "@bunest/mail": join(PACKAGES_DIR, "mail/src/index.ts"),
  "@bunest/storage": join(PACKAGES_DIR, "storage/src/index.ts"),
  "@bunest/workflows": join(PACKAGES_DIR, "workflows/src/index.ts"),
  "@bunest/ai": join(PACKAGES_DIR, "ai/src/index.ts"),
  "@bunest/testing": join(PACKAGES_DIR, "testing/src/index.ts"),
};

/**
 * Resolves workspace `@bunest/*` packages directly from `packages/<pkg>/src` and
 * substitutes the zero-`node:*` Edge/Browser adapters (`fs-runtime.edge.ts`,
 * `async-context.edge.ts`, `static-assets.edge.ts`) so the browser Playground
 * Worker bundles cleanly even without pre-building `packages/<pkg>/dist`.
 */
export function createBrowserBunestPlugin(): BunPlugin {
  const fsRuntimeEdge = join(
    PACKAGES_DIR,
    "core/src/common/runtime/fs-runtime.edge.ts",
  );
  const asyncContextEdge = join(
    PACKAGES_DIR,
    "core/src/common/runtime/async-context.edge.ts",
  );
  const staticAssetsEdge = join(
    PACKAGES_DIR,
    "core/src/http/static/static-assets.edge.ts",
  );
  const fullReflectShim = join(
    PACKAGES_DIR,
    "core/src/common/metadata/reflect-shim.ts",
  );

  return {
    name: "bunest-docs-playground-browser",
    setup(build) {
      build.onResolve({ filter: /^bun:/ }, (args) => ({
        path: args.path,
        namespace: "bun-browser-stub",
      }));
      build.onLoad({ filter: /.*/, namespace: "bun-browser-stub" }, () => ({
        contents: `export function memoryUsage() { return {}; } export function heapStats() { return {}; } export default { memoryUsage, heapStats };`,
        loader: "js",
      }));

      build.onResolve({ filter: /^@bunest\// }, (args) => {
        const target = WORKSPACE_SRC_MAP[args.path];
        if (target) {
          return { path: target };
        }
        return undefined;
      });

      build.onResolve({ filter: /^#runtime\/fs-runtime$/ }, () => ({
        path: fsRuntimeEdge,
      }));
      build.onResolve({ filter: /^#runtime\/async-context$/ }, () => ({
        path: asyncContextEdge,
      }));
      build.onResolve({ filter: /^#metadata\/reflect-shim$/ }, () => ({
        path: fullReflectShim,
      }));

      build.onResolve(
        { filter: /(?:^|[\\/])fs-runtime(?:\.ts)?$/ },
        () => ({ path: fsRuntimeEdge }),
      );
      build.onResolve(
        { filter: /(?:^|[\\/])async-context(?:\.ts)?$/ },
        () => ({ path: asyncContextEdge }),
      );
      build.onResolve(
        { filter: /(?:^|[\\/])static-assets(?:\.ts)?$/ },
        () => ({ path: staticAssetsEdge }),
      );
    },
  };
}

export interface PlaygroundBundleResult {
  readonly uiJs: string;
  readonly workerJs: string;
  readonly css: string;
}

export async function buildPlaygroundAssets(
  options: { minify?: boolean } = {},
): Promise<PlaygroundBundleResult> {
  const minify = options.minify ?? true;
  const plugin = createBrowserBunestPlugin();

  const [uiBuild, workerBuild, css] = await Promise.all([
    Bun.build({
      entrypoints: [join(SRC_DIR, "playground/playground-ui.ts")],
      target: "browser",
      format: "esm",
      minify,
      plugins: [plugin],
    }),
    Bun.build({
      entrypoints: [join(SRC_DIR, "playground/playground-worker.ts")],
      target: "browser",
      format: "iife",
      minify,
      banner:
        'var process=(globalThis.process=globalThis.process||{env:{NODE_ENV:"development"},cwd:function(){return"/"},versions:{}});',
      define: {
        "import.meta.dir": '"/"',
        "import.meta.dirname": '"/"',
        "import.meta.url": '"http://bunest.local/playground-worker.js"',
      },
      plugins: [plugin],
    }),
    Bun.file(join(SRC_DIR, "playground/playground.css")).text(),
  ]);

  if (!uiBuild.success || !uiBuild.outputs[0]) {
    throw new Error(
      `Failed to bundle playground-ui.ts:\n${uiBuild.logs.map((l) => l.message).join("\n")}`,
    );
  }
  if (!workerBuild.success || !workerBuild.outputs[0]) {
    throw new Error(
      `Failed to bundle playground-worker.ts:\n${workerBuild.logs.map((l) => l.message).join("\n")}`,
    );
  }

  const [uiJs, workerJs] = await Promise.all([
    uiBuild.outputs[0].text(),
    workerBuild.outputs[0].text(),
  ]);

  return { uiJs, workerJs, css };
}

/**
 * Resolves the pre-minified self-hosted `monaco-editor/min/vs` asset directory
 * across isolated or hoisted Bun workspace installations.
 */
export function resolveMonacoVsDir(): string {
  const candidates = [
    join(DOCS_ROOT, "node_modules/monaco-editor/min/vs"),
    join(REPO_ROOT, "node_modules/monaco-editor/min/vs"),
  ];
  for (const dir of candidates) {
    if (existsSyncPath(join(dir, "loader.js"))) {
      return dir;
    }
  }
  const pkgJsonPath = Bun.resolveSync("monaco-editor/package.json", DOCS_ROOT);
  const resolved = join(dirname(pkgJsonPath), "min", "vs");
  if (!existsSyncPath(join(resolved, "loader.js"))) {
    throw new Error(`Could not locate monaco-editor/min/vs at ${resolved}`);
  }
  return resolved;
}

/**
 * Recursively copies self-hosted Monaco Editor `min/vs` assets (loader, editor,
 * CSS + inlined codicons, and TypeScript/HTML/CSS/JSON web workers) into the
 * static docs output directory so Playground runs 100% CDN-free.
 */
export async function copyMonacoAssets(
  targetVsDir: string,
): Promise<{ fileCount: number; totalBytes: number }> {
  const sourceVsDir = resolveMonacoVsDir();
  const tasks: Array<Promise<number>> = [];

  const walkAndQueue = async (srcDir: string, destDir: string): Promise<void> => {
    await ensureDir(destDir, { recursive: true });
    for (const entry of readDirSyncNames(srcDir)) {
      const srcPath = join(srcDir, entry);
      const destPath = join(destDir, entry);
      const stat = statSyncPath(srcPath);
      if (stat.isDirectory()) {
        await walkAndQueue(srcPath, destPath);
      } else {
        tasks.push(Bun.write(destPath, Bun.file(srcPath)));
      }
    }
  };

  await walkAndQueue(sourceVsDir, targetVsDir);
  const sizes = await Promise.all(tasks);
  let totalBytes = 0;
  for (const s of sizes) totalBytes += s;
  return { fileCount: sizes.length, totalBytes };
}

const INTER_FONT_FILES = [
  "inter-latin-wght-normal.woff2",
  "inter-vietnamese-wght-normal.woff2",
] as const;

/**
 * Resolves the self-hosted `@fontsource-variable/inter/files` directory so
 * Playground renders crisp Latin + Vietnamese Inter with zero external CDNs.
 */
export function resolveInterFontsDir(): string {
  const candidates = [
    join(DOCS_ROOT, "node_modules/@fontsource-variable/inter/files"),
    join(REPO_ROOT, "node_modules/@fontsource-variable/inter/files"),
  ];
  for (const dir of candidates) {
    if (existsSyncPath(join(dir, INTER_FONT_FILES[0]))) {
      return dir;
    }
  }
  const pkgJsonPath = Bun.resolveSync(
    "@fontsource-variable/inter/package.json",
    DOCS_ROOT,
  );
  return join(dirname(pkgJsonPath), "files");
}

/**
 * Copies Latin & Vietnamese Variable Inter WOFF2 files into `assets/fonts/`.
 */
export async function copyInterFontAssets(
  targetFontsDir: string,
): Promise<{ fileCount: number; totalBytes: number }> {
  const srcDir = resolveInterFontsDir();
  await ensureDir(targetFontsDir, { recursive: true });
  const sizes = await Promise.all(
    INTER_FONT_FILES.map((file) =>
      Bun.write(join(targetFontsDir, file), Bun.file(join(srcDir, file))),
    ),
  );
  let totalBytes = 0;
  for (const s of sizes) totalBytes += s;
  return { fileCount: sizes.length, totalBytes };
}
