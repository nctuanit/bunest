import type { BunPlugin } from "bun";
import {
  dirname,
  ensureDir,
  existsSyncPath,
  join,
  readTextSync,
  relative,
  removePath,
  resolve,
  statPath,
  writeTextSync,
} from "@bunest/core";
import { SyntaxKind, lexTypeScript } from "../ast";
import type { BunestConfigLike } from "../config/bunest-config.loader";
import { createBunestPlugin } from "../plugins/bunest.plugin";
import type {
  BuildArtifactSummary,
  BuildProjectOptions,
  BuildProjectResult,
  CliIO,
  ResolvedCodeGenPolicy,
  ServerlessBuildPreset,
  SpawnFn,
} from "../types";
import {
  buildCompileHardeningArgs,
  formatBunCodeGenFlag,
} from "../utils/hardening.util";

export const VALID_SERVERLESS_PRESETS = new Set<ServerlessBuildPreset>([
  "aws-lambda",
  "vercel",
  "cloudflare",
  "deno-deploy",
  "container",
]);

export function isServerlessBuildPreset(
  value: unknown,
): value is ServerlessBuildPreset {
  return (
    typeof value === "string" &&
    VALID_SERVERLESS_PRESETS.has(value as ServerlessBuildPreset)
  );
}

export const CLOUDFLARE_FREE_WARN_GZIP_KB = 1024;
export const CLOUDFLARE_PAID_MAX_GZIP_KB = 10240;

export interface EdgeResolvePluginOptions {
  /**
   * Swap `reflect-shim.ts` to the slim 8-method `reflect-shim.edge.ts`
   * on Edge presets (`cloudflare`, `deno-deploy`).
   * @default true
   */
  readonly slimReflectShim?: boolean;
}

export interface ServerlessSlimPluginOptions {
  /** Swap `static-assets` to `static-assets.edge.ts`. @default true */
  readonly staticAssets?: boolean;
  /** Swap `error-catalog` to `error-catalog.edge.ts`. @default true */
  readonly errorCatalog?: boolean;
  /** Swap `os-cron` to `os-cron.edge.ts`. @default true */
  readonly osCron?: boolean;
  /** Swap `worker-pool` to `worker-pool.edge.ts`. @default true */
  readonly workerPool?: boolean;
}

function registerSiblingEdgeSwap(
  build: Parameters<BunPlugin["setup"]>[0],
  filter: RegExp,
  edgeFileName: string,
): void {
  build.onResolve({ filter }, (args) => {
    if (!args.importer || args.importer.endsWith(edgeFileName)) {
      return undefined;
    }
    const baseDir = dirname(args.importer);
    const direct = resolve(
      baseDir,
      `${args.path.replace(/(?:\.[cm]?[jt]s)?$/, "")}.edge.ts`,
    );
    if (existsSyncPath(direct)) {
      return { path: direct };
    }
    const fallback = resolve(baseDir, edgeFileName);
    if (existsSyncPath(fallback)) {
      return { path: fallback };
    }
    return undefined;
  });
}

/**
 * Bun.build plugin trimming server-only modules (`static-assets`, `error-catalog`,
 * `os-cron`, `worker-pool`) on Bun-hosted serverless presets (`vercel`, `aws-lambda`)
 * while preserving full Bun runtime APIs (`fs-runtime`, `bun:*`, `reflect-shim`).
 */
export function createServerlessSlimPlugin(
  options: ServerlessSlimPluginOptions = {},
): BunPlugin {
  const swapStaticAssets = options.staticAssets ?? true;
  const swapErrorCatalog = options.errorCatalog ?? true;
  const swapOsCron = options.osCron ?? true;
  const swapWorkerPool = options.workerPool ?? true;

  return {
    name: "bunest-serverless-slim",
    setup(build) {
      if (swapStaticAssets) {
        registerSiblingEdgeSwap(
          build,
          /(?:^|[\\/])static-assets(?:\.[cm]?[jt]s)?$/,
          "static-assets.edge.ts",
        );
      }
      if (swapErrorCatalog) {
        registerSiblingEdgeSwap(
          build,
          /(?:^|[\\/])error-catalog(?:\.[cm]?[jt]s)?$/,
          "error-catalog.edge.ts",
        );
      }
      if (swapWorkerPool) {
        registerSiblingEdgeSwap(
          build,
          /(?:^|[\\/])worker-pool(?:\.[cm]?[jt]s)?$/,
          "worker-pool.edge.ts",
        );
      }
      if (swapOsCron) {
        registerSiblingEdgeSwap(
          build,
          /(?:^|[\\/])os-cron(?:\.[cm]?[jt]s)?$/,
          "os-cron.edge.ts",
        );
      }
    },
  };
}

/**
 * Bun.build plugin preparing `@bunest/*` packages for WinterTC V8 Edge bundles
 * (Cloudflare Workers / Deno Deploy):
 * 1. Redirects server-only modules to `.edge.ts` counterparts (`fs-runtime`,
 *    `reflect-shim` when `slimReflectShim !== false`, `static-assets`, `agent-trace`,
 *    `error-catalog`, `worker-pool`, `os-cron`) whenever the sibling `.edge.ts` exists.
 * 2. Replaces Bun-only runtime builtins (`bun`, `bun:sqlite`, `bun:jsc`, etc.)
 *    imported by unused barrel re-exports (e.g. `SqliteOrmDriver` next to
 *    `D1OrmDriver`) with tree-shakeable `BUNEST_E061` stubs.
 */
export function createEdgeResolvePlugin(
  options: EdgeResolvePluginOptions = {},
): BunPlugin {
  const slimReflectShim = options.slimReflectShim ?? true;
  return {
    name: "bunest-edge-resolve",
    setup(build) {
      build.onResolve({ filter: /(?:^|[\\/])fs-runtime(?:\.ts|\.js)?$/ }, (args) => {
        if (!args.importer) return undefined;
        const baseDir = dirname(args.importer);
        const candidates = [
          resolve(baseDir, "fs-runtime.edge.ts"),
          resolve(baseDir, "runtime/fs-runtime.edge.ts"),
          resolve(baseDir, "../runtime/fs-runtime.edge.ts"),
        ];
        for (const candidate of candidates) {
          if (existsSyncPath(candidate)) {
            return { path: candidate };
          }
        }
        return undefined;
      });

      if (slimReflectShim) {
        registerSiblingEdgeSwap(
          build,
          /(?:^|[\\/])reflect-shim(?:\.[cm]?[jt]s)?$/,
          "reflect-shim.edge.ts",
        );
      }
      registerSiblingEdgeSwap(
        build,
        /(?:^|[\\/])static-assets(?:\.[cm]?[jt]s)?$/,
        "static-assets.edge.ts",
      );
      registerSiblingEdgeSwap(
        build,
        /(?:^|[\\/])agent-trace(?:\.[cm]?[jt]s)?$/,
        "agent-trace.edge.ts",
      );
      registerSiblingEdgeSwap(
        build,
        /(?:^|[\\/])error-catalog(?:\.[cm]?[jt]s)?$/,
        "error-catalog.edge.ts",
      );
      registerSiblingEdgeSwap(
        build,
        /(?:^|[\\/])worker-pool(?:\.[cm]?[jt]s)?$/,
        "worker-pool.edge.ts",
      );
      registerSiblingEdgeSwap(
        build,
        /(?:^|[\\/])os-cron(?:\.[cm]?[jt]s)?$/,
        "os-cron.edge.ts",
      );

      // Under `target: "browser"`, Bun's built-in resolver stubs `node:async_hooks`
      // with an empty object before `external` applies; keep it an explicit ESM external
      // for Cloudflare Workers (`nodejs_compat`) and Deno Deploy.
      build.onResolve({ filter: /^node:async_hooks$/ }, (args) => ({
        path: args.path,
        external: true,
      }));

      build.onResolve({ filter: /^bun(?::.*)?$/ }, (args) => ({
        path: args.path,
        namespace: "bunest-edge-stub",
      }));

      build.onLoad({ filter: /.*/, namespace: "bunest-edge-stub" }, (args) => {
        const mod = JSON.stringify(args.path);
        const contents = `function unsupportedEdgeBuiltin(api) {
  const err = new Error("BUNEST_E061: Bun builtin " + ${mod} + " (" + api + ") is not available on Edge runtimes (Cloudflare Workers / Deno Deploy). Use an Edge-compatible driver such as D1OrmDriver, HttpSqlOrmDriver, CloudflareKvCacheStore, UpstashRedisCacheStore, or CloudflareR2Disk.");
  err.code = "BUNEST_E061";
  throw err;
}
export class Database { constructor() { unsupportedEdgeBuiltin("Database"); } }
export class SQL { constructor() { unsupportedEdgeBuiltin("SQL"); } }
export class RedisClient { constructor() { unsupportedEdgeBuiltin("RedisClient"); } }
export class S3Client { constructor() { unsupportedEdgeBuiltin("S3Client"); } }
export function heapStats() { return {}; }
export function memoryUsage() { return {}; }
export default {};
`;
        return { contents, loader: "js" };
      });
    },
  };
}

export interface EdgeBundleAuditIssue {
  readonly pattern: string;
  readonly reason: string;
}

const FORBIDDEN_EDGE_IMPORT_PATTERNS: readonly {
  readonly regex: RegExp;
  readonly pattern: string;
  readonly reason: string;
}[] = [
  {
    regex: /(?:from\s+|import\s*\(|require\s*\()\s*["']node:fs(?:\/promises)?["']/,
    pattern: "node:fs",
    reason: "POSIX filesystem APIs (`node:fs`) are unavailable in Edge V8 isolates.",
  },
  {
    regex: /(?:from\s+|import\s*\(|require\s*\()\s*["']node:child_process["']/,
    pattern: "node:child_process",
    reason: "OS subprocesses (`node:child_process`) are unavailable in Edge V8 isolates.",
  },
];

/**
 * Post-build static audit verifying an Edge bundle contains zero forbidden
 * `node:fs`, `node:child_process`, or `Bun.serve()` references (ADR-021).
 * Uses Bunest's native lexer for token-exact call detection (zero false
 * positives on error messages, comments, or regex literals).
 */
export function auditEdgeBundle(code: string): EdgeBundleAuditIssue[] {
  const issues: EdgeBundleAuditIssue[] = [];
  for (const check of FORBIDDEN_EDGE_IMPORT_PATTERNS) {
    if (check.regex.test(code)) {
      issues.push({ pattern: check.pattern, reason: check.reason });
    }
  }
  const { tokens } = lexTypeScript(code);
  for (let i = 0; i + 3 < tokens.length; i++) {
    if (
      tokens[i]!.kind === SyntaxKind.Identifier &&
      tokens[i]!.text === "Bun" &&
      tokens[i + 1]!.kind === SyntaxKind.DotToken &&
      tokens[i + 2]!.kind === SyntaxKind.Identifier &&
      tokens[i + 2]!.text === "serve" &&
      tokens[i + 3]!.kind === SyntaxKind.OpenParenToken
    ) {
      issues.push({
        pattern: "Bun.serve()",
        reason:
          "Raw TCP listeners (`Bun.serve()`) cannot bind sockets in Edge isolates; export a Web Fetch handler instead.",
      });
      break;
    }
  }
  return issues;
}

const CRON_DECORATOR_RE = /@Cron\(\s*["'`]([^"'`]+)["'`]/g;

/**
 * Statically scans `sourceRootDir` for `@Cron("<expr>")` decorators so
 * `wrangler.toml` and Vercel Build Output v3 `config.json` automatically sync
 * cron trigger schedules without executing user code.
 */
export async function discoverCronExpressions(
  sourceRootDir: string,
): Promise<string[]> {
  if (!existsSyncPath(sourceRootDir)) {
    return [];
  }
  const found = new Set<string>();
  const glob = new Bun.Glob("**/*.{ts,tsx,mts,js,mjs}");
  for await (const rel of glob.scan({ cwd: sourceRootDir, onlyFiles: true })) {
    if (rel.endsWith(".d.ts") || rel.includes(".spec.") || rel.includes(".test.")) {
      continue;
    }
    try {
      const content = readTextSync(join(sourceRootDir, rel));
      let match: RegExpExecArray | null;
      CRON_DECORATOR_RE.lastIndex = 0;
      while ((match = CRON_DECORATOR_RE.exec(content)) !== null) {
        if (match[1]) {
          found.add(match[1].trim());
        }
      }
    } catch {
      // ignore unreadable file
    }
  }
  return [...found].sort();
}

const RETURN_TYPE_CONSUMER_IMPORT_RE =
  /from\s+["']@bunest\/(?:swagger|graphql)(?:\/|["'])/;

/**
 * Detects whether the project depends on or imports `@bunest/swagger` or `@bunest/graphql`
 * (the only runtime consumers of `design:returntype` across `@bunest/*`), so build-time
 * `design:returntype` stripping auto-disables cleanly when Swagger/GraphQL is used.
 */
export async function detectReturnTypeMetadataConsumer(
  cwd: string,
  sourceRootDir: string,
): Promise<boolean> {
  const pkgPath = join(cwd, "package.json");
  if (existsSyncPath(pkgPath)) {
    try {
      const parsed = JSON.parse(readTextSync(pkgPath)) as {
        dependencies?: Record<string, unknown>;
        peerDependencies?: Record<string, unknown>;
        optionalDependencies?: Record<string, unknown>;
      };
      for (const bag of [
        parsed.dependencies,
        parsed.peerDependencies,
        parsed.optionalDependencies,
      ]) {
        if (bag && ("@bunest/swagger" in bag || "@bunest/graphql" in bag)) {
          return true;
        }
      }
    } catch {
      // ignore malformed package.json
    }
  }
  if (!existsSyncPath(sourceRootDir)) {
    return false;
  }
  const glob = new Bun.Glob("**/*.{ts,tsx,mts,js,mjs}");
  for await (const rel of glob.scan({ cwd: sourceRootDir, onlyFiles: true })) {
    if (
      rel.endsWith(".d.ts") ||
      rel.includes(".spec.") ||
      rel.includes(".test.")
    ) {
      continue;
    }
    try {
      if (RETURN_TYPE_CONSUMER_IMPORT_RE.test(readTextSync(join(sourceRootDir, rel)))) {
        return true;
      }
    } catch {
      // ignore unreadable file
    }
  }
  return false;
}

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export interface ServerlessBundleBudgetEvaluation {
  readonly outputs: readonly BuildArtifactSummary[];
  readonly totalEntryBytes: number;
  readonly totalEntryGzipBytes: number;
  readonly summaryText: string;
  readonly warnings: readonly string[];
  readonly errors: readonly string[];
}

/**
 * Computes raw and `Bun.gzipSync` compressed sizes for built serverless JS outputs
 * and enforces Cloudflare Workers compressed limits (1 MB WARN, 10 MB FAIL) plus
 * optional `--max-bundle-size <kb>` budget across all serverless presets.
 */
export async function evaluateServerlessBundleBudget(params: {
  readonly preset: ServerlessBuildPreset;
  readonly cwd: string;
  readonly buildOutputs: readonly {
    readonly path: string;
    readonly size: number;
    readonly kind: string;
  }[];
  readonly maxBundleSizeKb?: number;
}): Promise<ServerlessBundleBudgetEvaluation> {
  const { preset, cwd, buildOutputs, maxBundleSizeKb } = params;
  const outputs: BuildArtifactSummary[] = [];
  let totalEntryBytes = 0;
  let totalEntryGzipBytes = 0;
  let hasEntryPoint = false;
  const artifactLabels: string[] = [];

  for (const a of buildOutputs) {
    const relPath = relative(cwd, a.path).replace(/\\/g, "/");
    let gzipSize: number | undefined;
    if (/\.[cm]?js$/i.test(a.path) && existsSyncPath(a.path)) {
      const bytes = await Bun.file(a.path).bytes();
      gzipSize = Bun.gzipSync(bytes).byteLength;
      if (a.kind === "entry-point") {
        hasEntryPoint = true;
        totalEntryBytes += bytes.byteLength;
        totalEntryGzipBytes += gzipSize;
      }
      artifactLabels.push(
        `${relPath}: ${formatKb(bytes.byteLength)}, ${formatKb(gzipSize)} gzip`,
      );
    }
    outputs.push({
      path: a.path,
      relativePath: relPath,
      size: a.size,
      ...(gzipSize !== undefined ? { gzipSize } : {}),
      kind: a.kind,
    });
  }

  if (!hasEntryPoint) {
    for (const o of outputs) {
      if (o.gzipSize !== undefined) {
        totalEntryBytes += o.size;
        totalEntryGzipBytes += o.gzipSize;
      }
    }
  }

  const gzipKb = totalEntryGzipBytes / 1024;
  const warnings: string[] = [];
  const errors: string[] = [];

  if (preset === "cloudflare") {
    if (gzipKb > CLOUDFLARE_PAID_MAX_GZIP_KB) {
      errors.push(
        `[error] Cloudflare Worker compressed bundle size (${gzipKb.toFixed(1)} KB gzipped) exceeds the 10 MB (${CLOUDFLARE_PAID_MAX_GZIP_KB} KB) Cloudflare Workers Paid hard limit. Ensure --minify is enabled, use subpath driver imports (e.g. @bunest/orm/d1, @bunest/cache/cloudflare-kv, @bunest/storage/r2), and avoid importing full server barrels.`,
      );
    } else if (gzipKb > CLOUDFLARE_FREE_WARN_GZIP_KB) {
      warnings.push(
        `[warn] Cloudflare Worker compressed bundle size (${gzipKb.toFixed(1)} KB gzipped) exceeds 1 MB (${CLOUDFLARE_FREE_WARN_GZIP_KB} KB). Consider ensuring --minify is enabled, using subpath driver imports (@bunest/orm/d1, @bunest/cache/cloudflare-kv, @bunest/storage/r2), and keeping --slim-reflect enabled for fast cold starts.`,
      );
    }
  }

  if (maxBundleSizeKb !== undefined && gzipKb > maxBundleSizeKb) {
    errors.push(
      `[error] Serverless ${preset} compressed bundle size (${gzipKb.toFixed(1)} KB gzipped) exceeds configured --max-bundle-size budget (${maxBundleSizeKb} KB gzipped).`,
    );
  }

  const summaryText =
    artifactLabels.length > 0
      ? artifactLabels.join("; ")
      : `${outputs.length} artifact(s)`;

  return {
    outputs,
    totalEntryBytes,
    totalEntryGzipBytes,
    summaryText,
    warnings,
    errors,
  };
}

function readPackageName(cwd: string): string {
  const pkgPath = join(cwd, "package.json");
  if (!existsSyncPath(pkgPath)) return "bunest-serverless-app";
  try {
    const parsed = JSON.parse(readTextSync(pkgPath)) as { name?: string };
    const raw = (parsed.name ?? "bunest-serverless-app")
      .replace(/^@[^/]+\//, "")
      .replace(/[^a-zA-Z0-9-_]/g, "-")
      .toLowerCase();
    return raw || "bunest-serverless-app";
  } catch {
    return "bunest-serverless-app";
  }
}

export interface ExecuteServerlessBuildInput {
  readonly preset: ServerlessBuildPreset;
  readonly entry: string;
  readonly outdir: string;
  readonly cwd: string;
  readonly sourceRootDir: string;
  readonly minify: boolean;
  readonly sourcemap: "none" | "linked" | "inline" | "external";
  readonly codeGenPolicy?: ResolvedCodeGenPolicy;
  readonly resolvedTsconfigPath?: string;
  readonly bunestConfig?: BunestConfigLike;
  readonly options: BuildProjectOptions;
  readonly spawn: SpawnFn;
  readonly io?: CliIO;
}

/**
 * Executes a platform-specific serverless build preset (`aws-lambda`, `vercel`,
 * `cloudflare`, `deno-deploy`, or `container`) with AOT DI/AutoModule metadata.
 */
export async function executeServerlessBuild(
  input: ExecuteServerlessBuildInput,
): Promise<BuildProjectResult> {
  const {
    preset,
    entry,
    outdir,
    cwd,
    sourceRootDir,
    minify,
    sourcemap,
    codeGenPolicy = "off",
    resolvedTsconfigPath,
    bunestConfig,
    options,
    spawn,
    io,
  } = input;
  const silent = options.silent ?? false;
  const startMs = performance.now();
  const appName = readPackageName(cwd);
  const discoveredCrons = await discoverCronExpressions(sourceRootDir);
  const slimReflectShim =
    options.slimReflectShim ?? bunestConfig?.plugin?.slimReflectShim ?? true;
  const maxBundleSizeKb =
    options.maxBundleSizeKb ?? bunestConfig?.plugin?.maxBundleSizeKb;

  const rawCompactMetadata =
    options.compactMetadata ?? bunestConfig?.plugin?.compactMetadata ?? true;
  const needsReturnType =
    rawCompactMetadata === false
      ? false
      : await detectReturnTypeMetadataConsumer(cwd, sourceRootDir);
  const effectiveCompactMetadata =
    rawCompactMetadata === false
      ? false
      : typeof rawCompactMetadata === "object" && rawCompactMetadata !== null
        ? {
            ...rawCompactMetadata,
            stripReturnType:
              rawCompactMetadata.stripReturnType ?? !needsReturnType,
          }
        : {
            compactTdz: true,
            stripReturnType: !needsReturnType,
            stripMethodDesignType: true,
            skipRedundantAotDi: true,
          };

  const aotPlugin = createBunestPlugin({
    config: bunestConfig,
    classMacros: bunestConfig?.plugin?.classMacros ?? false,
    aotDiMetadata: bunestConfig?.plugin?.aotDiMetadata ?? true,
    autoModuleManifest: bunestConfig?.plugin?.autoModuleManifest ?? true,
    expandAutoModuleGlobs: true,
    compactMetadata: effectiveCompactMetadata,
  });

  const bunServerlessPlugins: BunPlugin[] =
    options.serverlessSlim !== false
      ? [
          createServerlessSlimPlugin({
            osCron: !(options.crons && options.crons.length > 0),
            workerPool: !(options.workers && options.workers.length > 0),
          }),
          aotPlugin,
        ]
      : [aotPlugin];

  // ==========================================================================
  // 1. Cloudflare Workers & Deno Deploy (Tier-2 WinterTC Edge Bundles)
  // ==========================================================================
  if (preset === "cloudflare" || preset === "deno-deploy") {
    const targetOutDir =
      preset === "cloudflare" ? outdir : join(outdir, "deno");
    await ensureDir(targetOutDir);
    const outFileName = preset === "cloudflare" ? "worker.js" : "mod.js";
    const external = [
      "node:async_hooks",
      ...(preset === "cloudflare" ? ["cloudflare:*"] : []),
      ...(options.external ?? []),
    ];

    let buildRes: Awaited<ReturnType<typeof Bun.build>>;
    let caughtErrors: unknown[] | undefined;
    try {
      buildRes = await Bun.build({
        entrypoints: [entry],
        outdir: targetOutDir,
        naming: outFileName,
        target: "browser",
        conditions: ["bun", "browser", "import", "default"],
        format: "esm",
        minify,
        sourcemap,
        tsconfig: resolvedTsconfigPath,
        external,
        plugins: [createEdgeResolvePlugin({ slimReflectShim }), aotPlugin],
      });
    } catch (err) {
      caughtErrors =
        err instanceof AggregateError && Array.isArray(err.errors)
          ? err.errors
          : [err];
      buildRes = { success: false, outputs: [], logs: [] };
    }

    const durationMs = Math.round((performance.now() - startMs) * 100) / 100;
    const logs = [
      ...buildRes.logs.map((l) => `[${l.level}] ${l.message}`),
      ...(caughtErrors ?? []).map((e) =>
        `[error] ${e instanceof Error ? e.message : String(e)}`,
      ),
    ];
    if (!buildRes.success) {
      if (io && !silent) {
        io.stderr(`Serverless ${preset} build failed:\n  ${logs.join("\n  ")}`);
      }
      return {
        success: false,
        entry,
        outdir: targetOutDir,
        outputs: [],
        durationMs,
        logs,
        preset,
      };
    }

    const bundlePath = join(targetOutDir, outFileName);
    const bundleCode = existsSyncPath(bundlePath)
      ? readTextSync(bundlePath)
      : "";
    const auditIssues = auditEdgeBundle(bundleCode);
    if (auditIssues.length > 0) {
      const auditLogs = auditIssues.map(
        (i) =>
          `[error] [BUNEST_E061] Edge bundle safety audit failed for "${i.pattern}": ${i.reason}`,
      );
      if (io && !silent) {
        io.stderr(auditLogs.join("\n"));
      }
      return {
        success: false,
        entry,
        outdir: targetOutDir,
        outputs: [],
        durationMs,
        logs: [...logs, ...auditLogs],
        preset,
      };
    }

    const generatedConfigs: string[] = [];
    if (preset === "cloudflare") {
      const wranglerTarget = existsSyncPath(join(cwd, "wrangler.toml"))
        ? join(targetOutDir, "wrangler.generated.toml")
        : join(targetOutDir, "wrangler.toml");
      const mainRel = relative(dirname(wranglerTarget), bundlePath).replace(
        /\\/g,
        "/",
      );
      const cronBlock =
        discoveredCrons.length > 0
          ? `\n[triggers]\ncrons = [${discoveredCrons.map((c) => JSON.stringify(c)).join(", ")}]\n`
          : "";
      const wranglerToml =
        `name = ${JSON.stringify(appName)}\n` +
        `main = ${JSON.stringify(mainRel)}\n` +
        `compatibility_date = "2026-01-01"\n` +
        `compatibility_flags = ["nodejs_compat"]\n` +
        cronBlock;
      writeTextSync(wranglerTarget, wranglerToml);
      generatedConfigs.push(wranglerTarget);
    } else {
      const denoJsonPath = join(targetOutDir, "deno.json");
      writeTextSync(
        denoJsonPath,
        `${JSON.stringify(
          {
            name: appName,
            tasks: { start: `deno run --allow-net --allow-env ${outFileName}` },
          },
          null,
          2,
        )}\n`,
      );
      generatedConfigs.push(denoJsonPath);
    }

    const budget = await evaluateServerlessBundleBudget({
      preset,
      cwd,
      buildOutputs: buildRes.outputs,
      maxBundleSizeKb,
    });
    const allLogs = [...logs, ...budget.warnings, ...budget.errors];
    if (io && !silent) {
      for (const warn of budget.warnings) {
        io.stderr(warn);
      }
    }
    if (budget.errors.length > 0) {
      if (io && !silent) {
        io.stderr(budget.errors.join("\n"));
      }
      return {
        success: false,
        entry,
        outdir: targetOutDir,
        outputs: budget.outputs,
        durationMs,
        logs: allLogs,
        preset,
        generatedConfigs,
      };
    }

    if (io && !silent) {
      io.stdout(
        `Built Bunest ${preset} Edge bundle in ${durationMs.toFixed(1)}ms (${budget.summaryText}, Edge safety audit PASS).`,
      );
    }

    return {
      success: true,
      entry,
      outdir: targetOutDir,
      outputs: budget.outputs,
      durationMs,
      logs: allLogs,
      preset,
      generatedConfigs,
    };
  }

  // ==========================================================================
  // 2. Vercel Functions (Build Output API v3 + Bun 1.x Runtime)
  // ==========================================================================
  if (preset === "vercel") {
    const vercelOutDir = join(cwd, ".vercel", "output");
    const funcDir = join(vercelOutDir, "functions", "index.func");
    await ensureDir(funcDir);

    const buildRes = await Bun.build({
      entrypoints: [entry],
      outdir: funcDir,
      naming: "index.mjs",
      target: "bun",
      format: "esm",
      minify,
      sourcemap,
      tsconfig: resolvedTsconfigPath,
      external: options.external ? [...options.external] : undefined,
      plugins: bunServerlessPlugins,
    });

    const durationMs = Math.round((performance.now() - startMs) * 100) / 100;
    const logs = buildRes.logs.map((l) => `[${l.level}] ${l.message}`);
    if (!buildRes.success) {
      if (io && !silent) {
        io.stderr(`Serverless vercel build failed:\n  ${logs.join("\n  ")}`);
      }
      return {
        success: false,
        entry,
        outdir: vercelOutDir,
        outputs: [],
        durationMs,
        logs,
        preset,
      };
    }

    const vcConfigPath = join(funcDir, ".vc-config.json");
    writeTextSync(
      vcConfigPath,
      `${JSON.stringify(
        {
          runtime: "bun1.x",
          handler: "index.mjs",
          launcherType: "Nodejs",
          supportsResponseStreaming: true,
        },
        null,
        2,
      )}\n`,
    );

    const outputConfigPath = join(vercelOutDir, "config.json");
    const vercelConfig: Record<string, unknown> = {
      version: 3,
      routes: [
        { handle: "filesystem" },
        { src: "/(.*)", dest: "/index" },
      ],
      ...(discoveredCrons.length > 0
        ? {
            crons: discoveredCrons.map((schedule, idx) => ({
              path: `/api/cron?job=${encodeURIComponent(schedule)}&idx=${idx}`,
              schedule,
            })),
          }
        : {}),
    };
    writeTextSync(outputConfigPath, `${JSON.stringify(vercelConfig, null, 2)}\n`);

    const budget = await evaluateServerlessBundleBudget({
      preset,
      cwd,
      buildOutputs: buildRes.outputs,
      maxBundleSizeKb,
    });
    const allLogs = [...logs, ...budget.warnings, ...budget.errors];
    if (budget.errors.length > 0) {
      if (io && !silent) {
        io.stderr(budget.errors.join("\n"));
      }
      return {
        success: false,
        entry,
        outdir: vercelOutDir,
        outputs: budget.outputs,
        durationMs,
        logs: allLogs,
        preset,
        generatedConfigs: [outputConfigPath, vcConfigPath],
      };
    }

    if (io && !silent) {
      io.stdout(
        `Built Vercel Build Output API v3 (bun1.x) in ${durationMs.toFixed(1)}ms (${budget.summaryText}) -> .vercel/output`,
      );
    }

    return {
      success: true,
      entry,
      outdir: vercelOutDir,
      outputs: budget.outputs,
      durationMs,
      logs: allLogs,
      preset,
      generatedConfigs: [outputConfigPath, vcConfigPath],
    };
  }

  // ==========================================================================
  // 3. AWS Lambda (Layer ESM OR Native Compiled Linux `bootstrap` Binary)
  // ==========================================================================
  if (preset === "aws-lambda") {
    const lambdaOutDir = join(outdir, "lambda");
    await ensureDir(lambdaOutDir);
    const arch = options.arch ?? "arm64";
    const lambdaMode = options.lambdaMode ?? (options.compile ? "binary" : "layer");
    const generatedConfigs: string[] = [];

    const samTemplatePath = join(lambdaOutDir, "template.yaml");
    const samTemplate =
      `AWSTemplateFormatVersion: '2010-09-09'\n` +
      `Transform: AWS::Serverless-2016-10-31\n` +
      `Resources:\n` +
      `  BunestFunction:\n` +
      `    Type: AWS::Serverless::Function\n` +
      `    Properties:\n` +
      `      FunctionName: ${appName}\n` +
      `      CodeUri: .\n` +
      `      Handler: ${lambdaMode === "binary" ? "bootstrap" : "index.handler"}\n` +
      `      Runtime: provided.al2023\n` +
      `      Architectures:\n` +
      `        - ${arch === "x64" ? "x86_64" : "arm64"}\n` +
      `      Timeout: 30\n` +
      `      MemorySize: 512\n` +
      `      FunctionUrlConfig:\n` +
      `        AuthType: NONE\n` +
      `        InvokeMode: ${options.streaming ? "RESPONSE_STREAM" : "BUFFERED"}\n`;
    writeTextSync(samTemplatePath, samTemplate);
    generatedConfigs.push(samTemplatePath);

    if (lambdaMode === "binary") {
      const bootstrapPath = join(lambdaOutDir, "bootstrap");
      const tmpWrapperDir = join(lambdaOutDir, ".bunest-lambda-tmp");
      await ensureDir(tmpWrapperDir);
      const preRes = await Bun.build({
        entrypoints: [entry],
        outdir: tmpWrapperDir,
        naming: "handler.mjs",
        target: "bun",
        format: "esm",
        minify,
        tsconfig: resolvedTsconfigPath,
        plugins: bunServerlessPlugins,
      });
      if (!preRes.success) {
        await removePath(tmpWrapperDir, { recursive: true, force: true });
        const logs = preRes.logs.map((l) => `[${l.level}] ${l.message}`);
        return {
          success: false,
          entry,
          outdir: lambdaOutDir,
          outputs: [],
          durationMs: Math.round((performance.now() - startMs) * 100) / 100,
          logs,
          preset,
        };
      }

      const compileTarget =
        arch === "x64" ? "bun-linux-x64" : "bun-linux-arm64";
      const hardeningArgs = buildCompileHardeningArgs(codeGenPolicy);
      const compileArgs = [
        process.execPath,
        "build",
        "--compile",
        ...(options.bytecode !== false ? ["--bytecode"] : []),
        ...(minify ? ["--minify"] : []),
        ...hardeningArgs,
        "--target",
        compileTarget,
        join(tmpWrapperDir, "handler.mjs"),
        "--outfile",
        bootstrapPath,
      ];
      let exitCode: number;
      try {
        ({ exitCode } = await spawn(compileArgs, { cwd, env: Bun.env }));
      } finally {
        await removePath(tmpWrapperDir, { recursive: true, force: true });
      }
      const durationMs = Math.round((performance.now() - startMs) * 100) / 100;
      if (exitCode !== 0) {
        return {
          success: false,
          entry,
          outdir: lambdaOutDir,
          outputs: [],
          durationMs,
          logs: [`[error] bun build --compile for aws-lambda exited with code ${exitCode}`],
          preset,
        };
      }

      let size = 0;
      try {
        size = (await statPath(bootstrapPath)).size;
      } catch {
        // mocked spawn in tests
      }

      if (io && !silent) {
        const hardenedSuffix =
          codeGenPolicy !== "off" ? ` [hardened=${codeGenPolicy}]` : "";
        io.stdout(
          `Compiled AWS Lambda bootstrap (${compileTarget})${hardenedSuffix} in ${durationMs.toFixed(1)}ms -> ${relative(cwd, bootstrapPath).replace(/\\/g, "/")}`,
        );
      }

      return {
        success: true,
        entry,
        outdir: lambdaOutDir,
        outputs: [
          {
            path: bootstrapPath,
            relativePath: relative(cwd, bootstrapPath).replace(/\\/g, "/"),
            size,
            kind: "executable",
          },
        ],
        durationMs,
        logs: [],
        compiledExecutable: bootstrapPath,
        preset,
        generatedConfigs,
        ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
      };
    }

    // Layer / ESM mode
    const buildRes = await Bun.build({
      entrypoints: [entry],
      outdir: lambdaOutDir,
      naming: "index.mjs",
      target: "bun",
      format: "esm",
      minify,
      sourcemap,
      tsconfig: resolvedTsconfigPath,
      external: options.external ? [...options.external] : undefined,
      plugins: bunServerlessPlugins,
    });
    const durationMs = Math.round((performance.now() - startMs) * 100) / 100;
    const logs = buildRes.logs.map((l) => `[${l.level}] ${l.message}`);
    if (!buildRes.success) {
      return {
        success: false,
        entry,
        outdir: lambdaOutDir,
        outputs: [],
        durationMs,
        logs,
        preset,
      };
    }

    const budget = await evaluateServerlessBundleBudget({
      preset,
      cwd,
      buildOutputs: buildRes.outputs,
      maxBundleSizeKb,
    });
    const allLogs = [...logs, ...budget.warnings, ...budget.errors];
    if (budget.errors.length > 0) {
      if (io && !silent) {
        io.stderr(budget.errors.join("\n"));
      }
      return {
        success: false,
        entry,
        outdir: lambdaOutDir,
        outputs: budget.outputs,
        durationMs,
        logs: allLogs,
        preset,
        generatedConfigs,
      };
    }

    if (io && !silent) {
      io.stdout(
        `Built AWS Lambda ESM bundle in ${durationMs.toFixed(1)}ms (${budget.summaryText}) -> ${relative(cwd, lambdaOutDir).replace(/\\/g, "/")}`,
      );
    }

    return {
      success: true,
      entry,
      outdir: lambdaOutDir,
      outputs: budget.outputs,
      durationMs,
      logs: allLogs,
      preset,
      generatedConfigs,
    };
  }

  // ==========================================================================
  // 4. Scale-to-Zero Serverless Container (Cloud Run, Fly.io, Railway, Render)
  // ==========================================================================
  await ensureDir(outdir);
  const buildRes = await Bun.build({
    entrypoints: [entry],
    outdir,
    naming: "server.js",
    target: "bun",
    format: "esm",
    minify,
    sourcemap,
    tsconfig: resolvedTsconfigPath,
    external: options.external ? [...options.external] : undefined,
    plugins: [aotPlugin],
  });

  const durationMs = Math.round((performance.now() - startMs) * 100) / 100;
  const logs = buildRes.logs.map((l) => `[${l.level}] ${l.message}`);
  if (!buildRes.success) {
    return {
      success: false,
      entry,
      outdir,
      outputs: [],
      durationMs,
      logs,
      preset,
    };
  }

  const dockerfilePath = join(outdir, "Dockerfile");
  const containerCodeGenFlag = formatBunCodeGenFlag(codeGenPolicy);
  const cmdArray = containerCodeGenFlag
    ? ["bun", containerCodeGenFlag, "run", "server.js"]
    : ["bun", "run", "server.js"];
  const dockerfile =
    `FROM oven/bun:1.4.5-alpine AS runner\n` +
    `WORKDIR /app\n` +
    `ENV NODE_ENV=production\n` +
    `ENV PORT=8080\n` +
    `COPY server.js ./server.js\n` +
    `USER bun\n` +
    `EXPOSE 8080\n` +
    `HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \\\n` +
    `  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/_healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"\n` +
    `CMD ${JSON.stringify(cmdArray)}\n`;
  writeTextSync(dockerfilePath, dockerfile);

  const budget = await evaluateServerlessBundleBudget({
    preset,
    cwd,
    buildOutputs: buildRes.outputs,
    maxBundleSizeKb,
  });
  const allLogs = [...logs, ...budget.warnings, ...budget.errors];
  if (budget.errors.length > 0) {
    if (io && !silent) {
      io.stderr(budget.errors.join("\n"));
    }
    return {
      success: false,
      entry,
      outdir,
      outputs: budget.outputs,
      durationMs,
      logs: allLogs,
      preset,
      generatedConfigs: [dockerfilePath],
      ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
    };
  }

  if (io && !silent) {
    const hardenedSuffix =
      codeGenPolicy !== "off" ? ` [hardened=${codeGenPolicy}]` : "";
    io.stdout(
      `Built Serverless Container bundle + Dockerfile${hardenedSuffix} in ${durationMs.toFixed(1)}ms (${budget.summaryText}) -> ${relative(cwd, outdir).replace(/\\/g, "/")}`,
    );
  }

  return {
    success: true,
    entry,
    outdir,
    outputs: budget.outputs,
    durationMs,
    logs: allLogs,
    preset,
    generatedConfigs: [dockerfilePath],
    ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
  };
}
