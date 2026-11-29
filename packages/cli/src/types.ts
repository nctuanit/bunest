import type { TypegenIncludeTarget, TypegenResult } from "./typegen/types";

export interface CliIO {
  stdout(message: string): void;
  stderr(message: string): void;
  cwd?: string;
}

export type CliFlagValue = string | boolean | readonly string[];

export interface ParsedCliArgs {
  readonly command?: string;
  readonly positionals: readonly string[];
  readonly flags: Readonly<Record<string, CliFlagValue>>;
}

export interface CliResult<T = unknown> {
  readonly exitCode: number;
  readonly output?: T;
}

export type SchematicType =
  | "application"
  | "class"
  | "configuration"
  | "controller"
  | "cron"
  | "decorator"
  | "dto"
  | "endpoint"
  | "filter"
  | "gateway"
  | "guard"
  | "interceptor"
  | "interface"
  | "library"
  | "middleware"
  | "module"
  | "pipe"
  | "provider"
  | "resolver"
  | "resource"
  | "service"
  | "sub-app"
  | "worker";

export interface GeneratedFile {
  readonly path: string;
  readonly relativePath: string;
  readonly content: string;
  readonly action: "create" | "overwrite" | "dry-run";
}

export interface SpawnResult {
  readonly exitCode: number;
}

export type SpawnFn = (
  cmd: string[],
  options: { cwd: string; env?: Record<string, string | undefined> },
) => Promise<SpawnResult>;

export type ServerlessBuildPreset =
  | "aws-lambda"
  | "vercel"
  | "cloudflare"
  | "deno-deploy"
  | "container";

/**
 * Controls Bun's `--disallow-code-generation-from-strings` runtime hardening flag:
 * - `true` / `"standard"`: disables `eval()` and `new Function()` (`EvalError`)
 * - `"strict"`: blocks all runtime string-to-code paths (`eval`, `Function`, `node:vm`,
 *   dynamic `data:` URL imports, `blob:` Workers, runtime `Bun.plugin()` raw source)
 * - `false`: explicitly disables hardening (overrides `bunest.json`)
 */
export type DisallowCodeGenMode = boolean | "standard" | "strict";

export type ResolvedCodeGenPolicy = "off" | "standard" | "strict";

export type ProjectPreset = "default" | "rest-sqlite" | "serverless";

export interface CreateProjectOptions {
  readonly projectName: string;
  readonly dir?: string;
  readonly cwd?: string;
  readonly preset?: ProjectPreset;
  /**
   * Target serverless platform when `preset === "serverless"`.
   * @default "cloudflare"
   */
  readonly platform?: ServerlessBuildPreset;
  readonly skipInstall?: boolean;
  readonly skipGit?: boolean;
  readonly strict?: boolean;
  readonly packageManager?: "bun" | "npm" | "yarn" | "pnpm" | string;
  readonly dryRun?: boolean;
  readonly force?: boolean;
  readonly spawn?: SpawnFn;
}

export interface CreateProjectResult {
  readonly projectName: string;
  readonly targetDir: string;
  readonly preset?: ProjectPreset;
  readonly platform?: ServerlessBuildPreset;
  readonly files: readonly GeneratedFile[];
  readonly installed: boolean;
  readonly gitInitialized?: boolean;
  readonly packageManager?: string;
  readonly dryRun: boolean;
}

export type ResourceTransportType =
  | "rest"
  | "microservice"
  | "ws"
  | "graphql-code-first"
  | "graphql-schema-first";

export interface GenerateSchematicOptions {
  readonly schematic: string;
  readonly name: string;
  readonly dir?: string;
  readonly directory?: string;
  readonly sourceRoot?: string;
  readonly project?: string;
  readonly config?: string;
  readonly specFileSuffix?: string;
  readonly language?: string;
  readonly collection?: string;
  readonly strict?: boolean;
  readonly packageManager?: string;
  readonly minimal?: boolean;
  readonly type?: ResourceTransportType;
  readonly crud?: boolean;
  readonly rootDir?: string;
  readonly prefix?: string;
  readonly skipImport?: boolean;
  readonly module?: string;
  readonly cwd?: string;
  readonly flat?: boolean;
  readonly spec?: boolean;
  readonly withScenario?: boolean;
  readonly dryRun?: boolean;
  readonly force?: boolean;
}

export interface GenerateSchematicResult {
  readonly schematic: SchematicType;
  readonly name: string;
  readonly targetDir: string;
  readonly files: readonly GeneratedFile[];
  readonly plannedUpdates?: readonly string[];
  readonly dryRun: boolean;
}

export interface BuildArtifactSummary {
  readonly path: string;
  readonly relativePath: string;
  readonly size: number;
  readonly gzipSize?: number;
  readonly kind: string;
}

export interface CompactMetadataOptions {
  /**
   * Replace inline TDZ IIFEs with a hoisted 1-line helper `__bunestTdz(() => Ident)`.
   * @default true
   */
  readonly compactTdz?: boolean;
  /**
   * Strip `__legacyMetadataTS("design:returntype", ...)` calls.
   * Auto-disabled by serverless builds when `@bunest/swagger` or `@bunest/graphql` is detected.
   * @default true
   */
  readonly stripReturnType?: boolean;
  /**
   * Strip redundant `__legacyMetadataTS("design:type", Function)` inside method decorator arrays.
   * Never strips property `design:type` metadata.
   * @default true
   */
  readonly stripMethodDesignType?: boolean;
  /**
   * Skip duplicate `runAotDiMetadataStage` emission when Stage 5 `ormCircularSafe` already
   * transpiles the file with `emitDecoratorMetadata: true`.
   * @default true
   */
  readonly skipRedundantAotDi?: boolean;
}

export interface BuildProjectOptions {
  readonly entry?: string;
  readonly entryFile?: string;
  readonly sourceRoot?: string;
  readonly project?: string;
  readonly outdir?: string;
  readonly config?: string;
  readonly path?: string;
  readonly cwd?: string;
  readonly target?: "bun" | "browser" | "node";
  readonly minify?: boolean;
  readonly sourcemap?: "none" | "linked" | "inline" | "external" | boolean;
  readonly external?: readonly string[];
  readonly watch?: boolean;
  readonly watchAssets?: boolean;
  readonly deleteOutDir?: boolean;
  readonly emitDeclarations?: boolean;
  readonly compile?: boolean;
  /**
   * Emit Bun bytecode snapshot (`--bytecode`) alongside `--compile` standalone
   * executables for faster cold-start execution.
   */
  readonly bytecode?: boolean;
  /**
   * Pack the build output directory into a `.tar.gz` archive via `Bun.Archive`.
   * Pass `true` for `<outdir>/../<outdir-basename>.tar.gz` or an explicit file path.
   */
  readonly archive?: boolean | string;
  /**
   * Additional Bun Worker entrypoints (file paths or globs relative to `cwd` / `sourceRoot`)
   * bundled alongside the main entrypoint (and embedded in `bun build --compile`).
   */
  readonly workers?: readonly string[];
  /**
   * Automatically include `**\/*.worker.{ts,js,mts,mjs}` files under `sourceRoot`
   * when bundling or compiling.
   * @default true
   */
  readonly autoDiscoverWorkers?: boolean;
  /**
   * Additional OS-level Bun Cron entrypoints (file paths or globs relative to `cwd` / `sourceRoot`)
   * bundled alongside the main entrypoint.
   */
  readonly crons?: readonly string[];
  /**
   * Automatically include `**\/*.cron.{ts,js,mts,mjs}` files under `sourceRoot`
   * when bundling or compiling.
   * @default true
   */
  readonly autoDiscoverCrons?: boolean;
  /**
   * Serverless platform build preset (ADR-021):
   * - `cloudflare`: Edge ESM bundle (`dist/worker.js`) + `wrangler.toml` + Edge audit
   * - `deno-deploy`: Edge ESM bundle (`dist/deno/mod.js`) + `deno.json` + Edge audit
   * - `vercel`: Build Output API v3 (`.vercel/output`, `bun1.x` runtime)
   * - `aws-lambda`: Native Linux `bootstrap` binary OR Layer ESM bundle + `template.yaml`
   * - `container`: Scale-to-zero Bun server bundle + Alpine `Dockerfile`
   */
  readonly preset?: ServerlessBuildPreset;
  /**
   * Target CPU architecture for `preset: "aws-lambda"` binary compilation.
   * @default "arm64"
   */
  readonly arch?: "x64" | "arm64";
  /**
   * Packaging mode for `preset: "aws-lambda"` (`"binary"` compiled bootstrap vs `"layer"` ESM).
   */
  readonly lambdaMode?: "binary" | "layer";
  /**
   * Enables AWS Lambda Function URL `RESPONSE_STREAM` mode in generated `template.yaml`.
   */
  readonly streaming?: boolean;
  /**
   * Opt-in production hardening (`--hardened` / `--no-hardened`).
   * Bakes `--disallow-code-generation-from-strings=strict` (plus `--no-compile-autoload-bunfig`)
   * into compiled binaries and generated container `Dockerfile` commands.
   */
  readonly hardened?: boolean;
  /**
   * Explicit Bun `--disallow-code-generation-from-strings` policy (`true` | `"standard"` | `"strict"` | `false`).
   */
  readonly disallowCodeGen?: DisallowCodeGenMode;
  /**
   * Swap `reflect-shim.ts` to the slim 8-method `reflect-shim.edge.ts` on Edge presets
   * (`cloudflare`, `deno-deploy`). Defaults to `true` on Edge presets; pass `false` (`--full-reflect`)
   * to keep the full 10-method shim.
   */
  readonly slimReflectShim?: boolean;
  /**
   * Swap server-only modules (`static-assets`, `error-catalog`, `os-cron`, `worker-pool`)
   * to their slim `.edge.ts` stubs on Bun serverless presets (`vercel`, `aws-lambda`).
   * @default true
   */
  readonly serverlessSlim?: boolean;
  /**
   * Maximum compressed (gzipped) bundle size budget in KB for serverless builds (`--max-bundle-size <kb>`).
   */
  readonly maxBundleSizeKb?: number;
  /**
   * Build-time decorator metadata compaction options (TDZ helper hoisting, AOT DI dedup,
   * conditional `design:returntype` & method `design:type: Function` stripping).
   */
  readonly compactMetadata?: boolean | CompactMetadataOptions;
  readonly silent?: boolean;
  readonly spawn?: SpawnFn;
}

export interface BuildProjectResult {
  readonly success: boolean;
  readonly entry: string;
  readonly outdir: string;
  readonly outputs: readonly BuildArtifactSummary[];
  readonly durationMs: number;
  readonly logs: readonly string[];
  readonly compiledExecutable?: string;
  readonly archivePath?: string;
  readonly workerEntries?: readonly string[];
  readonly cronEntries?: readonly string[];
  readonly preset?: ServerlessBuildPreset;
  readonly generatedConfigs?: readonly string[];
  readonly codeGenPolicy?: ResolvedCodeGenPolicy;
}

export interface DevServerOptions {
  readonly entry?: string;
  readonly sourceRoot?: string;
  readonly config?: string;
  readonly port?: number;
  readonly cwd?: string;
  readonly typegen?: boolean;
  readonly typegenOutDir?: string;
  readonly clientTypes?: string;
  readonly silent?: boolean;
  readonly spawn?: SpawnFn;
}

export interface DevServerResult {
  readonly exitCode: number;
  readonly command: readonly string[];
  readonly entry: string;
  readonly port?: number;
  readonly typegen?: TypegenResult;
}

export interface StartCommandOptions {
  readonly entry?: string;
  readonly entryFile?: string;
  readonly sourceRoot?: string;
  readonly project?: string;
  readonly config?: string;
  readonly path?: string;
  readonly watch?: boolean;
  readonly debug?: boolean | string;
  readonly envFile?: string | readonly string[];
  readonly preserveWatchOutput?: boolean;
  readonly silent?: boolean;
  readonly exec?: string;
  readonly port?: number;
  readonly cwd?: string;
  readonly typegen?: boolean;
  readonly typegenOutDir?: string;
  readonly clientTypes?: string;
  readonly hardened?: boolean;
  readonly disallowCodeGen?: DisallowCodeGenMode;
  readonly spawn?: SpawnFn;
}

export interface StartCommandResult {
  readonly exitCode: number;
  readonly command: readonly string[];
  readonly entry: string;
  readonly watch: boolean;
  readonly debug?: boolean | string;
  readonly envFiles: readonly string[];
  readonly typegen?: TypegenResult;
  readonly codeGenPolicy?: ResolvedCodeGenPolicy;
}

export interface TypegenCommandOptions {
  readonly cwd?: string;
  readonly sourceRoot?: string;
  readonly outdir?: string;
  readonly fileName?: string;
  readonly tsconfig?: string;
  readonly config?: string;
  readonly envFile?: string | readonly string[];
  readonly include?: readonly TypegenIncludeTarget[];
  readonly includeGlobalNamespace?: boolean;
  readonly watch?: boolean;
  readonly check?: boolean;
  readonly dryRun?: boolean;
  readonly silent?: boolean;
  readonly debounceMs?: number;
  readonly signal?: AbortSignal;
}

export interface TypegenCommandResult {
  readonly exitCode: number;
  readonly watch: boolean;
  readonly result: TypegenResult;
}

export interface AddLibraryOptions {
  readonly library: string;
  readonly dryRun?: boolean;
  readonly skipInstall?: boolean;
  readonly project?: string;
  readonly cwd?: string;
  readonly spawn?: SpawnFn;
}

export interface AddLibraryResult {
  readonly library: string;
  readonly installed: boolean;
  readonly dryRun: boolean;
  readonly command: readonly string[];
  readonly exitCode: number;
}

export interface UpgradeProjectOptions {
  readonly dryRun?: boolean;
  readonly skipInstall?: boolean;
  readonly tag?: string;
  readonly observe?: boolean;
  readonly collection?: string;
  readonly cwd?: string;
  readonly spawn?: SpawnFn;
}

export interface UpgradeProjectResult {
  readonly packages: readonly string[];
  readonly upgraded: boolean;
  readonly dryRun: boolean;
  readonly command: readonly string[];
  readonly exitCode: number;
}

export interface DeployProjectOptions {
  readonly entry?: string;
  readonly entryFile?: string;
  readonly outdir?: string;
  readonly config?: string;
  /**
   * Optional serverless deployment target (`aws-lambda`, `vercel`, `cloudflare`,
   * `deno-deploy`, `container`). Falls back to `bunest.json#serverless.preset`.
   */
  readonly target?: ServerlessBuildPreset;
  readonly arch?: "x64" | "arm64";
  readonly lambdaMode?: "binary" | "layer";
  readonly streaming?: boolean;
  readonly compile?: boolean;
  /**
   * Emit Bun bytecode snapshot (`--bytecode`) alongside `--compile` standalone
   * executables for faster cold-start execution.
   */
  readonly bytecode?: boolean;
  /**
   * Pack the build output directory into a `.tar.gz` archive via `Bun.Archive`.
   * Pass `true` for `<outdir>/../<outdir-basename>.tar.gz` or an explicit file path.
   */
  readonly archive?: boolean | string;
  readonly hardened?: boolean;
  readonly disallowCodeGen?: DisallowCodeGenMode;
  readonly dryRun?: boolean;
  readonly silent?: boolean;
  readonly cwd?: string;
  readonly spawn?: SpawnFn;
}

export interface DeployProjectResult {
  readonly success: boolean;
  readonly dryRun: boolean;
  readonly target: "bundle" | "compile" | "custom" | ServerlessBuildPreset;
  readonly command?: readonly string[];
  readonly outdir: string;
  readonly archivePath?: string;
  readonly generatedConfigs?: readonly string[];
  readonly codeGenPolicy?: ResolvedCodeGenPolicy;
  readonly exitCode: number;
}

export interface ReplCommandOptions {
  readonly entry?: string;
  readonly cwd?: string;
  readonly spawn?: SpawnFn;
}

export interface ReplCommandResult {
  readonly exitCode: number;
  readonly command: readonly string[];
  readonly entry: string;
}

export interface EnvironmentInfo {
  readonly bunestVersion: string;
  readonly bunVersion: string;
  readonly bunRevision: string;
  readonly platform: NodeJS.Platform;
  readonly osRelease: string;
  readonly arch: string;
  readonly cpuModel: string;
  readonly cpuCores: number;
  readonly totalMemoryBytes: number;
  readonly freeMemoryBytes: number;
  readonly packages?: Readonly<Record<string, string>>;
}
