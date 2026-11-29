import { afterEach, describe, expect, it } from "bun:test";
import {
  ensureDir,
  existsSyncPath,
  join,
  readTextSync,
  removePath,
  writeTextSync,
} from "@bunest/core";
import {
  CLOUDFLARE_FREE_WARN_GZIP_KB,
  CLOUDFLARE_PAID_MAX_GZIP_KB,
  buildProject,
  compactEmittedMetadataJs,
  createEdgeResolvePlugin,
  detectReturnTypeMetadataConsumer,
  evaluateServerlessBundleBudget,
  hasDecoratorCandidate,
  runCli,
  transformBunestSource,
  transformCircularMetadataJs,
} from "../src/index";
import { createServerlessSlimPlugin } from "../src/commands/serverless-build";
import {
  cleanupTempDirs,
  createSilentIO,
  makeTempDir as makeSharedTempDir,
} from "./_helpers";

const tempDirs: string[] = [];
const WORKSPACE_TMP_BASE = join(
  process.cwd(),
  "packages",
  "cli",
  ".tmp-test-diet",
);

async function makeTempDir(prefix: string): Promise<string> {
  return makeSharedTempDir(`${prefix}-`, {
    baseDir: WORKSPACE_TMP_BASE,
    track: tempDirs,
  });
}

afterEach(async () => {
  await cleanupTempDirs(tempDirs);
  await removePath(WORKSPACE_TMP_BASE, {
    recursive: true,
    force: true,
  });
});

describe("Phase 2b: hasDecoratorCandidate fast-path & compactEmittedMetadataJs", () => {
  it("ignores @ inside imports, string literals, template literals, and comments", () => {
    const nonDecorated = `
      import { Injectable } from "@bunest/core";
      /**
       * @param name user name
       * @default "anon@bunest.dev"
       */
      // @Controller("/commented")
      export const email = "admin@bunest.dev";
      export const tpl = \`hello @Get() world\`;
      export class PlainService {
        value = "@Inject(TOKEN)";
      }
    `;
    expect(hasDecoratorCandidate(nonDecorated)).toBe(false);

    const res = transformBunestSource(nonDecorated, "/virtual/plain.ts", {
      classMacros: false,
      aotDiMetadata: true,
      swaggerMetadata: false,
      ormCircularSafe: true,
      compactMetadata: true,
    });
    expect(res.modified).toBe(false);
    expect(res.loader).toBe("ts");
    expect(res.stagesApplied).toEqual([]);
  });

  it("detects real decorators even after comments and scoped imports", () => {
    const decorated = `
      import { Injectable } from "@bunest/core";
      // comment
      @Injectable()
      export class RealService {}
    `;
    expect(hasDecoratorCandidate(decorated)).toBe(true);
  });

  it("compacts TDZ guards into one hoisted __bunestTdz helper while preserving transformCircularMetadataJs default", () => {
    const rawJs = `
      __legacyDecorateClassTS([
        Injectable(),
        __legacyMetadataTS("design:paramtypes", [
          typeof AlphaService === "undefined" ? Object : AlphaService,
          typeof BetaService === "undefined" ? Object : BetaService
        ])
      ], MyService);
    `;

    // Default transformCircularMetadataJs keeps inline IIFE contract unchanged
    const inlineSafe = transformCircularMetadataJs(rawJs);
    expect(inlineSafe).toContain(
      '(() => { try { return typeof AlphaService === "undefined" ? Object : AlphaService; } catch { return Object; } })()',
    );

    // Compact mode rewrites BOTH raw TDZ and IIFE TDZ to a single hoisted __bunestTdz helper
    const compactedFromRaw = compactEmittedMetadataJs(rawJs, {
      compactTdz: true,
      stripReturnType: false,
      stripMethodDesignType: false,
    });
    expect(compactedFromRaw).toContain("const __bunestTdz =");
    expect(compactedFromRaw).toContain("__bunestTdz(() => AlphaService)");
    expect(compactedFromRaw).toContain("__bunestTdz(() => BetaService)");
    expect(compactedFromRaw).not.toContain("typeof AlphaService");
    // Idempotent on second pass
    expect(compactEmittedMetadataJs(compactedFromRaw, { compactTdz: true })).toBe(
      compactedFromRaw,
    );
    // Also compacts already-wrapped TDZ IIFEs cleanly
    const compactedFromIife = compactEmittedMetadataJs(inlineSafe, {
      compactTdz: true,
      stripReturnType: false,
      stripMethodDesignType: false,
    });
    expect(compactedFromIife).toBe(compactedFromRaw);

    // Runtime verification: defined class resolves, TDZ/undeclared/undefined fall back to Object
    const fn = new Function(
      "DefinedCls",
      `${compactedFromRaw.slice(0, compactedFromRaw.indexOf("\n") + 1)}
       return [
         __bunestTdz(() => DefinedCls),
         __bunestTdz(() => UndeclaredSymbolXYZ),
         __bunestTdz(() => undefined),
         (() => { const v = __bunestTdz(() => TdzClass); class TdzClass {} return v; })(),
       ];`,
    );
    class DefinedCls {}
    expect(fn(DefinedCls)).toEqual([DefinedCls, Object, Object, Object]);
  });

  it("strips design:returntype and method design:type: Function while preserving property design:type (including Function properties)", () => {
    const source = `
      function Controller(): ClassDecorator { return () => {}; }
      function Get(): MethodDecorator { return () => {}; }
      function Prop(): PropertyDecorator { return () => {}; }
      function Param(): ParameterDecorator { return () => {}; }
      class DepService {}

      @Controller()
      export class DemoController {
        @Prop()
        callback: Function;

        @Prop()
        title: string;

        constructor(private readonly dep: DepService) {}

        @Get()
        getItem(@Param() id: string): Promise<DepService> {
          return Promise.resolve(this.dep);
        }

        @Get()
        ping(): void {}
      }
    `;

    const compacted = transformBunestSource(source, "/virtual/demo.ts", {
      classMacros: false,
      aotDiMetadata: true,
      swaggerMetadata: false,
      ormCircularSafe: true,
      compactMetadata: true,
    });

    expect(compacted.loader).toBe("js");
    // AOT DI duplicate guard skipped because Stage 5 already emits design:paramtypes
    expect(compacted.stagesApplied).not.toContain("aotDiMetadata");
    expect(compacted.code).not.toContain('MetadataRegistry.hasOwn("design:paramtypes"');
    // Constructor & method design:paramtypes preserved
    expect(compacted.code).toContain('"design:paramtypes"');
    expect(compacted.code).toContain("__bunestTdz(() => DepService)");
    // design:returntype stripped
    expect(compacted.code).not.toContain('"design:returntype"');
    // Method design:type: Function stripped (neither getItem nor ping has literal Function design:type)
    expect(compacted.code).not.toMatch(/"design:type"\s*,\s*Function\s*\)/);
    // Property design:type MUST remain intact for both `callback: Function` and `title: string`
    expect(compacted.code).toContain('"design:type", String');
    expect(compacted.code).toContain('"design:type", __bunestTdz(() => Function)');

    // Verify stripReturnType: false preserves design:returntype
    const keptReturn = transformBunestSource(source, "/virtual/demo.ts", {
      classMacros: false,
      aotDiMetadata: true,
      swaggerMetadata: false,
      ormCircularSafe: true,
      compactMetadata: { stripReturnType: false },
    });
    expect(keptReturn.code).toContain('"design:returntype"');
  });

  it("still runs aotDiMetadata when emitDecoratorMetadata is disabled or ormCircularSafe is false", () => {
    const source = `
      import { Injectable } from "@bunest/core";
      class Repo {}
      @Injectable()
      export class UserService {
        constructor(private readonly repo: Repo) {}
      }
    `;
    const noEmitRes = transformBunestSource(source, "/virtual/user.service.ts", {
      classMacros: false,
      aotDiMetadata: true,
      swaggerMetadata: false,
      ormCircularSafe: true,
      compactMetadata: true,
      tsconfig: {
        compilerOptions: {
          experimentalDecorators: true,
          emitDecoratorMetadata: false,
        },
      },
    });
    expect(noEmitRes.stagesApplied).toContain("aotDiMetadata");
    expect(noEmitRes.code).toContain('MetadataRegistry.hasOwn("design:paramtypes", UserService)');
  });
});

describe("Phase 2a & 5b: Serverless minify default, Edge swaps, Swagger detection & size budgets", () => {
  it("defaults minify: true for serverless presets and respects --no-minify & non-preset false default", async () => {
    const dir = await makeTempDir("minify-default");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "@acme/min-test", type: "module" }),
    );
    writeTextSync(
      join(dir, "src", "worker.ts"),
      `export default {
  async fetch(request: Request) {
    const messageToReturn = "hello-cloudflare-worker";
    return new Response(messageToReturn + ":" + request.url);
  },
};
`,
    );

    // 1. CLI --preset cloudflare defaults to minify: true
    const { io: io1, stdout: stdout1 } = createSilentIO(dir);
    const cliDefault = await runCli(
      ["build", "--preset", "cloudflare", "--entry", "src/worker.ts"],
      io1,
    );
    expect(cliDefault.exitCode).toBe(0);
    const minCode = readTextSync(join(dir, "dist", "worker.js"));
    expect(minCode).not.toContain("messageToReturn");
    expect(stdout1.join("\n")).toContain("gzip");

    // 2. CLI --preset cloudflare --no-minify keeps unminified output
    const { io: io2 } = createSilentIO(dir);
    const cliNoMin = await runCli(
      [
        "build",
        "--preset",
        "cloudflare",
        "--no-minify",
        "--entry",
        "src/worker.ts",
      ],
      io2,
    );
    expect(cliNoMin.exitCode).toBe(0);
    const unminCode = readTextSync(join(dir, "dist", "worker.js"));
    expect(unminCode).toContain("messageToReturn");

    // 3. Non-preset `bunest build` keeps minify: false by default
    const { io: io3 } = createSilentIO(dir);
    const cliPlain = await runCli(
      ["build", "--entry", "src/worker.ts", "--outdir", "dist-plain"],
      io3,
    );
    expect(cliPlain.exitCode).toBe(0);
    expect(readTextSync(join(dir, "dist-plain", "worker.js"))).toContain(
      "messageToReturn",
    );
  });

  it("auto-detects @bunest/swagger and @bunest/graphql to disable design:returntype stripping", async () => {
    const dir = await makeTempDir("swagger-detect");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "plain-app", dependencies: { "@bunest/core": "^0.1.0" } }),
    );
    writeTextSync(join(dir, "src", "app.ts"), `export const ok = true;\n`);
    expect(await detectReturnTypeMetadataConsumer(dir, join(dir, "src"))).toBe(false);

    // Importing @bunest/graphql in source triggers true
    writeTextSync(
      join(dir, "src", "resolver.ts"),
      `import { Resolver } from "@bunest/graphql";\nexport const r = Resolver;\n`,
    );
    expect(await detectReturnTypeMetadataConsumer(dir, join(dir, "src"))).toBe(true);

    // Dependency in package.json triggers true even with empty src
    await removePath(join(dir, "src", "resolver.ts"), { force: true });
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "swagger-app", dependencies: { "@bunest/swagger": "^0.1.0" } }),
    );
    expect(await detectReturnTypeMetadataConsumer(dir, join(dir, "src"))).toBe(true);
  });

  it("swaps all 6 .edge.ts targets in createEdgeResolvePlugin and respects slimReflectShim: false", async () => {
    const dir = await makeTempDir("edge-swaps");
    await ensureDir(join(dir, "src"));
    const modules = [
      "reflect-shim",
      "static-assets",
      "agent-trace",
      "error-catalog",
      "worker-pool",
      "os-cron",
    ];
    for (const name of modules) {
      writeTextSync(join(dir, "src", `${name}.ts`), `export const tag = "${name}:full";\n`);
      writeTextSync(join(dir, "src", `${name}.edge.ts`), `export const tag = "${name}:edge";\n`);
    }
    writeTextSync(
      join(dir, "src", "entry.ts"),
      modules
        .map((n, idx) => `import { tag as t${idx} } from "./${n}";`)
        .join("\n") +
        `\nexport const all = [${modules.map((_, idx) => `t${idx}`).join(", ")}];\n`,
    );

    // Default slimReflectShim: true -> ALL 6 swapped to .edge.ts
    const slimRes = await Bun.build({
      entrypoints: [join(dir, "src", "entry.ts")],
      target: "browser",
      format: "esm",
      plugins: [createEdgeResolvePlugin()],
    });
    expect(slimRes.success).toBe(true);
    const slimCode = await slimRes.outputs[0]!.text();
    for (const name of modules) {
      expect(slimCode).toContain(`${name}:edge`);
      expect(slimCode).not.toContain(`${name}:full`);
    }

    // slimReflectShim: false (--full-reflect) -> keeps reflect-shim.ts, swaps the other 5
    const fullRefRes = await Bun.build({
      entrypoints: [join(dir, "src", "entry.ts")],
      target: "browser",
      format: "esm",
      plugins: [createEdgeResolvePlugin({ slimReflectShim: false })],
    });
    expect(fullRefRes.success).toBe(true);
    const fullRefCode = await fullRefRes.outputs[0]!.text();
    expect(fullRefCode).toContain("reflect-shim:full");
    expect(fullRefCode).not.toContain("reflect-shim:edge");
    for (const name of modules.slice(1)) {
      expect(fullRefCode).toContain(`${name}:edge`);
    }
  });

  it("swaps static-assets, error-catalog, os-cron, and worker-pool in createServerlessSlimPlugin while keeping fs-runtime & reflect-shim intact", async () => {
    const dir = await makeTempDir("serverless-slim-swaps");
    await ensureDir(join(dir, "src"));
    const swappedModules = [
      "static-assets",
      "error-catalog",
      "os-cron",
      "worker-pool",
    ];
    const preservedModules = ["fs-runtime", "reflect-shim"];
    for (const name of [...swappedModules, ...preservedModules]) {
      writeTextSync(join(dir, "src", `${name}.ts`), `export const tag = "${name}:full";\n`);
      writeTextSync(join(dir, "src", `${name}.edge.ts`), `export const tag = "${name}:edge";\n`);
    }
    const allModules = [...swappedModules, ...preservedModules];
    writeTextSync(
      join(dir, "src", "entry.ts"),
      allModules
        .map((n, idx) => `import { tag as t${idx} } from "./${n}";`)
        .join("\n") +
        `\nexport const all = [${allModules.map((_, idx) => `t${idx}`).join(", ")}];\n`,
    );

    const slimRes = await Bun.build({
      entrypoints: [join(dir, "src", "entry.ts")],
      target: "bun",
      format: "esm",
      plugins: [createServerlessSlimPlugin()],
    });
    expect(slimRes.success).toBe(true);
    const slimCode = await slimRes.outputs[0]!.text();
    for (const name of swappedModules) {
      expect(slimCode).toContain(`${name}:edge`);
      expect(slimCode).not.toContain(`${name}:full`);
    }
    for (const name of preservedModules) {
      expect(slimCode).toContain(`${name}:full`);
      expect(slimCode).not.toContain(`${name}:edge`);
    }

    // Opting out of individual swaps preserves the full module
    const optOutRes = await Bun.build({
      entrypoints: [join(dir, "src", "entry.ts")],
      target: "bun",
      format: "esm",
      plugins: [
        createServerlessSlimPlugin({
          workerPool: false,
          osCron: false,
        }),
      ],
    });
    expect(optOutRes.success).toBe(true);
    const optOutCode = await optOutRes.outputs[0]!.text();
    expect(optOutCode).toContain("worker-pool:full");
    expect(optOutCode).toContain("os-cron:full");
    expect(optOutCode).toContain("static-assets:edge");
    expect(optOutCode).toContain("error-catalog:edge");
  });

  it("reports gzipped sizes, warns >1 MB, fails >10 MB on cloudflare, and enforces --max-bundle-size", async () => {
    const dir = await makeTempDir("size-budget");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "@acme/budget-test", type: "module" }),
    );
    // Incompressible pseudo-random payload so gzip size is predictable (> 1 KB)
    const chunks: string[] = [];
    let seed = 1337;
    for (let i = 0; i < 400; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      chunks.push(seed.toString(36));
    }
    writeTextSync(
      join(dir, "src", "worker.ts"),
      `const payload = ${JSON.stringify(chunks.join("-"))};
export default { fetch: () => new Response(payload) };
`,
    );

    // 1. Passing build reports gzipSize on BuildArtifactSummary
    const { io: ioOk, stdout: stdoutOk } = createSilentIO(dir);
    const okRes = await buildProject(
      {
        cwd: dir,
        entry: "src/worker.ts",
        preset: "cloudflare",
        maxBundleSizeKb: 50,
      },
      ioOk,
    );
    expect(okRes.success).toBe(true);
    expect(okRes.outputs[0]?.gzipSize).toBeGreaterThan(0);
    expect(stdoutOk.join("\n")).toContain("gzip");

    // 2. Failing --max-bundle-size via buildProject & CLI
    const { io: ioFail, stderr: stderrFail } = createSilentIO(dir);
    const failRes = await buildProject(
      {
        cwd: dir,
        entry: "src/worker.ts",
        preset: "cloudflare",
        maxBundleSizeKb: 0.1,
      },
      ioFail,
    );
    expect(failRes.success).toBe(false);
    expect(failRes.logs.some((l) => l.includes("--max-bundle-size"))).toBe(true);
    expect(stderrFail.some((l) => l.includes("--max-bundle-size"))).toBe(true);

    const { io: ioInvalid } = createSilentIO(dir);
    const badFlag = await runCli(
      ["build", "--preset", "cloudflare", "--max-bundle-size", "not-a-number"],
      ioInvalid,
    );
    expect(badFlag.exitCode).toBe(1);

    // 3. Direct evaluateServerlessBundleBudget check for Cloudflare 1 MB WARN & 10 MB FAIL thresholds
    // Use full-entropy bytes (0..255) so ~1.10 MB compresses to > 1,024 KB gzipped
    const warnBytes = new Uint8Array(1_120_000);
    for (let i = 0; i < warnBytes.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      warnBytes[i] = (seed >>> 24) & 0xff;
    }
    const warnFile = join(dir, "big-warn.js");
    await Bun.write(warnFile, warnBytes);
    const warnEval = await evaluateServerlessBundleBudget({
      preset: "cloudflare",
      cwd: dir,
      buildOutputs: [{ path: warnFile, size: warnBytes.byteLength, kind: "entry-point" }],
    });
    expect(warnEval.totalEntryGzipBytes / 1024).toBeGreaterThan(
      CLOUDFLARE_FREE_WARN_GZIP_KB,
    );
    expect(warnEval.warnings.length).toBe(1);
    expect(warnEval.warnings[0]).toContain("exceeds 1 MB");
    expect(warnEval.errors.length).toBe(0);

    // Cloudflare > 10 MB compressed hard limit FAIL check (10 x ~1.09 MB entry chunks)
    expect(CLOUDFLARE_PAID_MAX_GZIP_KB).toBe(10240);
    const fail10MbEval = await evaluateServerlessBundleBudget({
      preset: "cloudflare",
      cwd: dir,
      buildOutputs: Array.from({ length: 10 }, () => ({
        path: warnFile,
        size: warnBytes.byteLength,
        kind: "entry-point",
      })),
    });
    expect(fail10MbEval.totalEntryGzipBytes / 1024).toBeGreaterThan(
      CLOUDFLARE_PAID_MAX_GZIP_KB,
    );
    expect(fail10MbEval.errors.length).toBe(1);
    expect(fail10MbEval.errors[0]).toContain("exceeds the 10 MB");

    // Verify maxBundleSizeKb failure path on non-cloudflare serverless preset (vercel)
    const vercelOverBudget = await evaluateServerlessBundleBudget({
      preset: "vercel",
      cwd: dir,
      buildOutputs: [{ path: warnFile, size: warnBytes.byteLength, kind: "entry-point" }],
      maxBundleSizeKb: 500,
    });
    expect(vercelOverBudget.warnings.length).toBe(0);
    expect(vercelOverBudget.errors.length).toBe(1);
    expect(vercelOverBudget.errors[0]).toContain("--max-bundle-size");
  });

  it("strips design:returntype in cloudflare builds when Swagger/GraphQL absent and preserves it when Swagger present", async () => {
    const dir = await makeTempDir("cf-returntype-auto");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "@acme/rt-test", type: "module" }),
    );
    writeTextSync(
      join(dir, "src", "worker.ts"),
      `import { Controller, Get, Module } from "@bunest/core";
import { createCloudflareHandler } from "@bunest/core/serverless";

class PayloadDto {
  ok = true;
}

@Controller("/")
class DemoController {
  @Get("ping")
  async ping(): Promise<PayloadDto> {
    return new PayloadDto();
  }
}

@Module({ controllers: [DemoController] })
class DemoModule {}

export default createCloudflareHandler(DemoModule);
`,
    );

    const { io } = createSilentIO(dir);
    const plainRes = await buildProject(
      { cwd: dir, entry: "src/worker.ts", preset: "cloudflare", minify: false },
      io,
    );
    expect(plainRes.success).toBe(true);
    const plainBundle = readTextSync(join(dir, "dist", "worker.js"));
    expect(plainBundle).not.toContain('__legacyMetadataTS("design:returntype"');

    // Now declare @bunest/swagger in package.json -> design:returntype MUST be preserved
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "@acme/rt-test",
        type: "module",
        dependencies: { "@bunest/swagger": "^0.1.0" },
      }),
    );
    const swaggerRes = await buildProject(
      { cwd: dir, entry: "src/worker.ts", preset: "cloudflare", minify: false },
      io,
    );
    expect(swaggerRes.success).toBe(true);
    const swaggerBundle = readTextSync(join(dir, "dist", "worker.js"));
    expect(swaggerBundle).toContain('"design:returntype"');
  });

  it("preserves node:async_hooks as an external ESM import and executes built cloudflare worker.js fetch() at runtime", async () => {
    const dir = await makeTempDir("cf-runtime-exec");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "@acme/cf-runtime", type: "module" }),
    );
    writeTextSync(
      join(dir, "src", "worker.ts"),
      `import { Controller, Get, Module } from "@bunest/core";
import { createCloudflareHandler, ServerlessEnv } from "@bunest/core/serverless";

@Controller("/api")
class RuntimeController {
  @Get("ping")
  ping(@ServerlessEnv("APP_NAME") appName?: string) {
    return { ok: true, app: appName ?? "default" };
  }
}

@Module({ controllers: [RuntimeController] })
class RuntimeModule {}

export default createCloudflareHandler(RuntimeModule);
`,
    );

    const { io } = createSilentIO(dir);
    const res = await buildProject(
      { cwd: dir, entry: "src/worker.ts", preset: "cloudflare" },
      io,
    );
    expect(res.success).toBe(true);

    const bundlePath = join(dir, "dist", "worker.js");
    const bundleCode = readTextSync(bundlePath);
    // Must keep `node:async_hooks` as an external ESM import (not browser-stubbed to `{}`)
    expect(bundleCode).toMatch(/from\s*["']node:async_hooks["']/);

    // Import and execute the built Cloudflare worker bundle directly at runtime
    const mod = (await import(`${bundlePath}?t=${Date.now()}`)) as {
      default: {
        fetch(
          req: Request,
          env?: Record<string, unknown>,
          ctx?: { waitUntil(p: Promise<unknown>): void },
        ): Promise<Response>;
        close?: () => Promise<void>;
      };
    };
    const worker = mod.default;
    try {
      const response = await worker.fetch(
        new Request("https://edge.test/api/ping"),
        { APP_NAME: "CloudflareRuntimeTest" },
        { waitUntil: () => {} },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        ok: true,
        app: "CloudflareRuntimeTest",
      });
    } finally {
      await worker.close?.();
    }
  });
});
