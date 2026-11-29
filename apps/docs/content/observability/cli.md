# CLI

**`@bunest/cli`** is Bunest's zero-dependency command-line interface for scaffolding projects, generating NestJS-style schematics, running watch-mode dev servers, bundling production builds with `Bun.build()`, launching the interactive DI REPL, and inspecting your environment.

## Installation

```bash
bun add -d @bunest/cli
# or run directly with bunx:
bunx @bunest/cli --help
```

## Commands

| Command                                    | Description                                                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `bunest new <name>`                        | Scaffold a new Bunest TypeScript project (`--preset default\|rest-sqlite\|serverless`, `--platform cloudflare\|aws-lambda\|vercel\|deno-deploy\|container`) with `tsconfig.json`, `@bunest/validation`, and `bun:test` |
| `bunest generate <schematic> <name>` (`g`) | Generate controllers, services, modules, repositories, workers (`worker`/`w`), DTOs, guards, pipes, interceptors, filters, middleware, endpoints, or CRUD resources (`--with-scenario`) |
| `bunest start`                             | Run a Bunest application (`-w`/`--watch`, `-d`/`--debug`, `--entry`, `--env-file`, `--hardened`/`--no-hardened`, `--disallow-code-gen [standard\|strict]`) |
| `bunest dev`                               | Run your application in Bun watch mode (`--port`, `--entry`, `--client-types <path>`) with live `.d.ts` typegen                    |
| `bunest typegen` (`tg`)                    | Scan routes, DI tokens, and ecosystem registries into `.bunest/types/bunest.d.ts` (`-w`/`--watch`, `--check`, `--client-types <path>`, `--no-global`) |
| `bunest graph`                             | Render the static module/provider/controller DI graph offline (`--format mermaid\|dot\|json\|html`, `--module <Name>`, `--cycles-only`, `--cwd`) |
| `bunest check` (`doctor`)                  | Run static DI (`BUNEST001–011`), ORM derived-query, Edge, and custom architecture diagnostics (`BUNEST_ARCH*`); supports `--fix`, `--strict`, `--format pretty\|json`, `--dry-run` |
| `bunest verify [test-filter...]`           | Run `typecheck -> static check -> test` in one compact report (`--reporter=agent\|pretty\|json`, `--affected`, `--require-tests`, `--strict`) |
| `bunest explain <route\|error>`            | Trace a route's module, pipeline, and DI graph (`explain route --open` via `Bun.openInEditor`), or look up any `BUNEST_E*` code (`explain error --format ansi` via `Bun.markdown.ansi`) |
| `bunest routes [snapshot\|diff]`           | List HTTP routes, emit route/DTO body contract snapshots (`--body`), and diff breaking changes (`diff --base`, `--evidence`)       |
| `bunest test-from-request <file>`          | Generate sanitized regression tests from `.http` or scenario JSON files                                                            |
| `bunest delombok <target>` (`expand`)      | Expand legacy Class Macro decorators (`@Data`/`@Builder`/`@WithLogger`/...) into explicit TypeScript (`--decorator`, `--class`, `--dry-run`) |
| `bunest codemod <action> <file>`           | Run surgical AST codemods (`derived-to-query\|collapse-logger\|sync-di\|add-provider`; supports `--method`, `--class`, `--module`, `--symbol`, `--kind`, `--from`, `--dry-run`) |
| `bunest build`                             | Bundle your application (`Bun.build()` ESM, `--preset aws-lambda\|vercel\|cloudflare\|deno-deploy\|container`, `--compile [--bytecode]`, `--hardened`, `--disallow-code-gen`, `--archive` `.tar.gz`, `--target`, `--sourcemap`, `--minify`, `--deleteOutDir`) |
| `bunest add <library>`                     | Install a `@bunest/*` or ecosystem package (`-d`/`--dry-run`, `-s`/`--skip-install`, `-p`/`--project`)                             |
| `bunest upgrade` (`update`)                | Upgrade `@bunest/*` project dependencies (`-d`/`--dry-run`, `-s`/`--skip-install`, `-t`/`--tag <tag>`)                             |
| `bunest deploy`                            | Package and deploy your build output (`--target aws-lambda\|vercel\|cloudflare\|deno-deploy\|container`, `--lambda-mode binary\|layer`, `--streaming`, `--compile`, `--bytecode`, `--hardened`, `--disallow-code-gen`, `--archive`, `--dry-run`) |
| `bunest cron <parse\|register\|remove\|run>` | Preview schedules via `Bun.cron.parse()`, register/remove OS cron jobs (`Bun.cron`), or execute a scheduled module locally         |
| `bunest mcp`                               | Start a zero-dependency stdio MCP server exposing `bunest_verify`, `bunest_explain_error`, `bunest_recent_errors`, and diagnostics |
| `bunest repl`                              | Start an interactive DI REPL against your compiled `AppModule`                                                                     |
| `bunest info`                              | Print Bunest, Bun runtime (`Bun.semver` `engines.bun` check), resolved `@bunest/*` versions (`--format table` via `Bun.inspect.table`), and OS environment diagnostics |

## Build Modes (`bunest build`)

| Mode | Command | Output |
| --- | --- | --- |
| **ESM Bundle (default)** | `bunest build --target bun\|node\|browser --sourcemap none\|linked\|inline\|external --minify` | Bundles `dist/*.js` via `Bun.build({ format: "esm" })`, copies configured `assets`, and optionally emits `.d.ts` declarations |
| **Serverless & Edge Presets** | `bunest build --preset cloudflare\|aws-lambda\|vercel\|deno-deploy\|container [--lambda-mode binary\|layer] [--arch arm64\|x64] [--streaming] [--slim-reflect\|--full-reflect] [--max-bundle-size <kb>]` | Emits platform-ready bundles/manifests per [ADR-021](/architecture/adrs), swaps Edge-safe shims (`--slim-reflect` default on Edge, `--full-reflect` opt-out), and enforces gzipped size budgets (`--max-bundle-size`). See [Serverless & Edge](/recipes/serverless) |
| **Standalone Native Binary** | `bunest build --compile --minify --bytecode [--hardened \| --disallow-code-gen strict]` | Compiles a single self-contained executable (`dist/main` or `dist/main.exe`) via `bun build --compile` with optional `--bytecode` pre-compilation and runtime code-gen hardening (`--hardened` / `--disallow-code-gen standard\|strict`) |
| **Release Archive (`.tar.gz`)** | `bunest build --archive` (or `bunest deploy --archive`) | Packs the built output directory into a zero-dep `.tar.gz` archive via `Bun.Archive` |
| **Watch Mode** | `bunest build --watch` | Rebuilds automatically on source changes |

`--compile` names the executable after the entry point and adds `.exe` on Windows. Use `--outdir` to change the directory. The `--target bun|node|browser` option applies to ESM bundles, while `--hardened` (or `--disallow-code-gen strict`) bakes Bun's `--disallow-code-generation-from-strings` policy into compiled binaries, containers, and `bunest start`. The CLI currently uses the build host for standalone executable compilation (except `--preset aws-lambda --lambda-mode binary --arch arm64|x64`). See [Deployment](/recipes/deployment) and [Serverless & Edge](/recipes/serverless).

## AI Agent Integration (`bunest mcp` & `bunest verify`)

Connect **Antigravity**, **Claude Code**, or **Cursor** directly to Bunest via the built-in stdio MCP server:

```bash
bunx @bunest/cli mcp --server-url http://127.0.0.1:3000
```

Available MCP tools:
- `bunest_verify` — runs typecheck, static diagnostics, and `bun test` with a compact agent report.
- `bunest_explain_error` — looks up any `BUNEST_E*` code with ordered fixes, examples, and docs link.
- `bunest_recent_errors` — reads recent runtime traces from `.bunest/errors.jsonl` or `GET /__bunest/errors`.
- `bunest_inspect_diagnostics` — inspects static diagnostics, compiled routes (`/__bunest/routes`), or DI module graph (`/__bunest/graph`).

## Quick Reference

```bash
# Scaffold a new API (or serverless app)
bunx @bunest/cli new my-api
bunx @bunest/cli new my-edge-api --preset serverless --platform cloudflare

# Generate a full CRUD resource (module + controller + service + DTOs + spec)
bunx @bunest/cli g resource users

# Generate a controller without spec file
bunx @bunest/cli g co orders --no-spec

# Generate typed ambient registries (.bunest/types/bunest.d.ts) and check freshness in CI
bunx @bunest/cli typegen
bunx @bunest/cli tg --check --client-types src/generated/routes.d.ts

# Run static project & custom architecture diagnostics (with safe auto-fixes)
bunx @bunest/cli check --fix

# Render offline DI graph (Mermaid, Graphviz DOT, JSON, or interactive HTML)
bunx @bunest/cli graph --format mermaid

# Run dev server
bunx @bunest/cli dev --port 3000

# Production bundle with Bun.build() or hardened compiled binary
bunx @bunest/cli build --minify
bunx @bunest/cli build --compile --bytecode --hardened
```

## Project Configuration (`bunest.config.ts`)

Introduced in **[ADR-018](/architecture/adrs)**, `defineBunestConfig()` (exported from `@bunest/core`) configures custom ORM query operators, AOP pointcuts, typegen plugins, architecture diagnostic rules, and unified `Bun.plugin` stages from a single typed `bunest.config.ts` file (loaded automatically by `@bunest/cli` via native Bun `import()`):

@@filename(bunest.config.ts)

```ts
import { defineBunestConfig } from "@bunest/core";
import {
  noRepositoryInControllerRule,
  requireGuardOnMutationsRule,
} from "@bunest/cli";

export default defineBunestConfig({
  orm: {
    defaultScopes: ["softDelete", "tenant"],
    queryOperators: [
      {
        suffix: "Matches",
        arity: 1,
        description: "Full-text match predicate",
      },
    ],
  },
  typegen: {
    enabled: true,
    outDir: ".bunest/types",
    fileName: "bunest.d.ts",
    include: ["routes", "i18n", "jobs", "workflows", "authz", "ai"],
  },
  diagnostics: {
    rules: [noRepositoryInControllerRule, requireGuardOnMutationsRule],
  },
  plugin: {
    autoModuleManifest: true,
    swaggerMetadata: true,
    ormCircularSafe: true,
  },
});
```

## Unified `Bun.plugin` Pipeline (`createBunestPlugin`)

`createBunestPlugin(options?)` and `registerBunestPlugin(options?)` replace separate conflicting `onLoad` plugins with **one composable 5-stage transform pipeline** usable in both `Bun.plugin(...)` runtime preloads and `Bun.build({ plugins: [createBunestPlugin()] })`:

| Stage | Option (default) | Responsibility |
| --- | --- | --- |
| **1. `classMacros`** | `classMacros: false` | Disable the legacy transform for applications migrating off class macros. |
| **2. `autoModuleManifest`** | `autoModuleManifest: true` | In build mode (`expandAutoModuleGlobs`), expands `@AutoModule({ scan })` via `Bun.Glob` into static `manifest: [() => import("./...")]` arrays for `bun build --compile` |
| **3. `swaggerMetadata`** | `swaggerMetadata: true` | Emits OpenAPI/DTO & controller reflection metadata (reusing `bunestMetadataPlugin` transforms) |
| **4. `userTransforms`** | `transforms: [...]` | Runs custom `{ name, filter?, transform(source, filePath) }` hooks from options or `bunest.config.ts` |
| **5. `ormCircularSafe`** | `ormCircularSafe: true` | Transpiles TypeScript via `Bun.Transpiler` (`experimentalDecorators`, `emitDecoratorMetadata`, `verbatimModuleSyntax`) with TDZ-safe circular-entity metadata rewriting |

@@filename(preload.ts)

```ts
import { registerBunestPlugin } from "@bunest/cli";

// Register in bunfig.toml (`preload = ["./preload.ts"]`) for runtime & tests:
registerBunestPlugin();
```

For programmatic testing or custom build scripts, `@bunest/cli` also exports `transformBunestSource(source, filePath, options?)`, `transformBunestSourceAsync(...)`, and the legacy standalone `bunestMetadataPlugin()`.

For older code using Lombok-style decorators, see [Migrating from class macros](/recipes/class-macros).

## Extensible Typegen Plugins (`defineTypegenPlugin`)

Extend `bunest typegen` with **`defineTypegenPlugin()`** (`{ name, target?, scan(ctx), emit(data, ctx) }`). In addition to core targets (`routes`, `tokens`, `events`, `config`, `cqrs`, `microservices`, `mongoose`), `@bunest/cli` ships **5 built-in ecosystem plugins**:

| Plugin Export | Target | Scans | Emitted Ambient Registry |
| --- | --- | --- | --- |
| `i18nTypegenPlugin` | `i18n` | `locales/**/*` & `i18n/**/*` (`.json`, `.jsonc`, `.json5`, `.yaml`, `.yml`, `.toml`) via `Bun.Glob` + `Bun.JSONC`/`Bun.JSON5`/`Bun.YAML`/`Bun.TOML` | `@bunest/core/i18n` → `BunestI18nRegistry` (dot-keys + `{{param}}` placeholders) |
| `jobsTypegenPlugin` | `jobs` | `@Processor`, `@Queue`, `@Process` decorators | `@bunest/jobs` → `BunestQueueRegistry` |
| `workflowsTypegenPlugin` | `workflows` | `@Workflow`, `defineWorkflow({ name })` | `@bunest/workflows` → `BunestWorkflowRegistry` |
| `authzTypegenPlugin` | `authz` | `@CheckPolicies` | `@bunest/security/authz` → `BunestPermissionRegistry` |
| `aiToolsTypegenPlugin` | `ai` (`ai-tools`) | `defineTool({ name })` | `@bunest/ai` → `BunestAiToolRegistry` |

@@filename(feature-flags.typegen.ts)

```ts
import { defineTypegenPlugin } from "@bunest/cli";

export const featureFlagsPlugin = defineTypegenPlugin({
  name: "feature-flags",
  target: "flags",
  async scan(ctx) {
    const file = Bun.file(`${ctx.cwd}/flags.json`);
    return (await file.exists()) ? ((await file.json()) as Record<string, boolean>) : {};
  },
  emit(flags) {
    const keys = Object.keys(flags);
    if (keys.length === 0) return "";
    return [
      'declare module "./flags" {',
      "  interface FeatureFlagRegistry {",
      ...keys.map((k) => `    ${JSON.stringify(k)}: boolean;`),
      "  }",
      "}",
    ];
  },
});
```

## Custom Architecture Diagnostic Rules (`defineDiagnosticRule`)

Enforce team-specific architecture boundaries inside `bunest check` and VS Code using **`defineDiagnosticRule()`** (with optional quick-fix text edits):

- **`noRepositoryInControllerRule` (`BUNEST_ARCH001`):** Flags `@Controller()` classes injecting `*Repository` dependencies directly instead of delegating through a Service layer.
- **`requireGuardOnMutationsRule` (`BUNEST_ARCH002`):** Flags `@Post`, `@Put`, `@Patch`, and `@Delete` handlers missing `@UseGuards(...)` or `@Public()`.

Enable built-in preset rules via `diagnostics.rules` or `diagnostics.presetRules: ["BUNEST_ARCH001", "BUNEST_ARCH002"]` in `bunest.config.ts`, or register custom rules:

@@filename(no-raw-fetch.rule.ts)

```ts
import { defineDiagnosticRule } from "@bunest/cli";

export const requireServiceSuffixRule = defineDiagnosticRule({
  code: "TEAM001",
  severity: "warning",
  description: "All @Injectable() domain services should end with Service.",
  check(ctx) {
    const hits = [];
    for (const sf of ctx.sourceFiles) {
      for (const cls of sf.getClasses()) {
        const name = cls.getName();
        const isInjectable = cls.getDecorators().some((d) => d.getName() === "Injectable");
        if (isInjectable && name && !/(Service|Repository|Guard|Pipe|Handler)$/.test(name)) {
          hits.push({
            message: `Injectable class "${name}" should use an explicit role suffix.`,
            location: {
              filePath: sf.getFilePath(),
              line: 1,
              column: 1,
              endLine: 1,
              endColumn: 1,
              start: cls.getStart(),
              end: cls.getEnd(),
            },
          });
        }
      }
    }
    return hits;
  },
});
```
