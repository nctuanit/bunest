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
  BunestStaticAnalyzer,
  auditEdgeBundle,
  buildProject,
  createProject,
  deployProject,
  runCli,
  type CliIO,
} from "../src/index";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = join(
    process.cwd(),
    "packages",
    "cli",
    ".tmp-test-serverless",
    `${prefix}-${crypto.randomUUID().slice(0, 8)}`,
  );
  await ensureDir(dir);
  tempDirs.push(dir);
  return dir;
}

function createSilentIO(cwd: string): {
  io: CliIO;
  stdout: string[];
  stderr: string[];
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      cwd,
      stdout: (msg) => stdout.push(msg),
      stderr: (msg) => stderr.push(msg),
    },
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await removePath(dir, { recursive: true, force: true });
  }
  await removePath(
    join(process.cwd(), "packages", "cli", ".tmp-test-serverless"),
    { recursive: true, force: true },
  );
});

async function writeMinimalServerlessProject(
  dir: string,
  entryName: string,
  entryCode: string,
  extraFiles: Record<string, string> = {},
): Promise<void> {
  await ensureDir(join(dir, "src"));
  writeTextSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "@acme/edge-demo", type: "module" }, null, 2),
  );
  writeTextSync(join(dir, "src", entryName), entryCode);
  for (const [rel, content] of Object.entries(extraFiles)) {
    const full = join(dir, rel);
    await ensureDir(join(full, ".."));
    writeTextSync(full, content);
  }
}

describe("@bunest/cli serverless presets & Edge diagnostics (ADR-021)", () => {
  it("builds cloudflare Edge bundle with zero node:fs/child_process/Bun.serve and synced cron triggers", async () => {
    const dir = await makeTempDir("cf-build");
    await writeMinimalServerlessProject(
      dir,
      "worker.ts",
      `import { Controller, Get, Module } from "@bunest/core";
import { createCloudflareHandler } from "@bunest/core/serverless";

@Controller("/")
class EdgeController {
  @Get("ping")
  ping() {
    return { pong: true };
  }
}

@Module({ controllers: [EdgeController] })
class EdgeModule {}

export default createCloudflareHandler(EdgeModule);
`,
      {
        "src/cleanup.task.ts": `export class CleanupTask {
  // @Cron("*/10 * * * *")
  @Cron("0 * * * *")
  run() {}
}
function Cron(_expr: string): MethodDecorator { return () => {}; }
`,
      },
    );

    const { io } = createSilentIO(dir);
    const res = await buildProject(
      {
        cwd: dir,
        entry: "src/worker.ts",
        preset: "cloudflare",
        minify: false,
      },
      io,
    );

    expect(res.success).toBe(true);
    expect(res.preset).toBe("cloudflare");
    const bundlePath = join(dir, "dist", "worker.js");
    expect(existsSyncPath(bundlePath)).toBe(true);
    const bundleCode = readTextSync(bundlePath);
    expect(auditEdgeBundle(bundleCode)).toEqual([]);

    const wranglerPath = join(dir, "dist", "wrangler.toml");
    expect(existsSyncPath(wranglerPath)).toBe(true);
    const wrangler = readTextSync(wranglerPath);
    expect(wrangler).toContain('name = "edge-demo"');
    expect(wrangler).toContain('compatibility_flags = ["nodejs_compat"]');
    expect(wrangler).toContain("[triggers]");
    expect(wrangler).toContain("0 * * * *");
  });

  it("fails cloudflare build via Edge bundle audit when user calls Bun.serve()", async () => {
    const dir = await makeTempDir("cf-audit-fail");
    await writeMinimalServerlessProject(
      dir,
      "worker.ts",
      `export default {
  fetch() {
    Bun.serve({ port: 3000, fetch: () => new Response("nope") });
    return new Response("ok");
  }
};
`,
    );

    const { io, stderr } = createSilentIO(dir);
    const res = await buildProject(
      {
        cwd: dir,
        entry: "src/worker.ts",
        preset: "cloudflare",
      },
      io,
    );

    expect(res.success).toBe(false);
    expect(res.logs.some((l) => l.includes("BUNEST_E061") && l.includes("Bun.serve()"))).toBe(
      true,
    );
    expect(stderr.some((l) => l.includes("BUNEST_E061"))).toBe(true);
  });

  it("builds deno-deploy Edge bundle with deno.json", async () => {
    const dir = await makeTempDir("deno-build");
    await writeMinimalServerlessProject(
      dir,
      "main.ts",
      `import { Controller, Get, Module } from "@bunest/core";
import { createEdgeHandler } from "@bunest/core/serverless";

@Controller("/")
class DenoController {
  @Get("health")
  health() { return { ok: true }; }
}

@Module({ controllers: [DenoController] })
class DenoModule {}

export default createEdgeHandler(DenoModule);
`,
    );

    const { io } = createSilentIO(dir);
    const res = await buildProject(
      { cwd: dir, entry: "src/main.ts", preset: "deno-deploy" },
      io,
    );

    expect(res.success).toBe(true);
    expect(existsSyncPath(join(dir, "dist", "deno", "mod.js"))).toBe(true);
    expect(existsSyncPath(join(dir, "dist", "deno", "deno.json"))).toBe(true);
  });

  it("builds vercel Build Output API v3 (bun1.x runtime + synced crons)", async () => {
    const dir = await makeTempDir("vercel-build");
    await writeMinimalServerlessProject(
      dir,
      "handler.ts",
      `import { Controller, Get, Module } from "@bunest/core";
import { createVercelHandler } from "@bunest/core/serverless";

@Controller("/")
class VercelController {
  @Get("hello")
  hello() { return { hello: "vercel" }; }
}

@Module({ controllers: [VercelController] })
class VercelModule {}

export default createVercelHandler(VercelModule);
`,
      {
        "src/cron.service.ts": `function Cron(_expr: string): MethodDecorator { return () => {}; }
export class CronService {
  @Cron("0 0 * * *")
  nightly() {}
}
`,
      },
    );

    const { io } = createSilentIO(dir);
    const res = await buildProject(
      { cwd: dir, entry: "src/handler.ts", preset: "vercel" },
      io,
    );

    expect(res.success).toBe(true);
    const vcConfig = JSON.parse(
      readTextSync(
        join(dir, ".vercel", "output", "functions", "index.func", ".vc-config.json"),
      ),
    ) as { runtime: string; handler: string; supportsResponseStreaming: boolean };
    expect(vcConfig.runtime).toBe("bun1.x");
    expect(vcConfig.handler).toBe("index.mjs");
    expect(vcConfig.supportsResponseStreaming).toBe(true);

    const outputConfig = JSON.parse(
      readTextSync(join(dir, ".vercel", "output", "config.json")),
    ) as { version: number; crons?: Array<{ schedule: string; path: string }> };
    expect(outputConfig.version).toBe(3);
    expect(outputConfig.crons?.[0]?.schedule).toBe("0 0 * * *");
  });

  it("builds aws-lambda layer ESM and binary modes with SAM template.yaml", async () => {
    const dir = await makeTempDir("lambda-build");
    await writeMinimalServerlessProject(
      dir,
      "handler.ts",
      `import { Controller, Get, Module } from "@bunest/core";
import { createLambdaHandler } from "@bunest/core/serverless";

@Controller("/")
class LambdaController {
  @Get("ping")
  ping() { return { pong: true }; }
}

@Module({ controllers: [LambdaController] })
class LambdaModule {}

export const handler = createLambdaHandler(LambdaModule);
`,
    );

    const { io } = createSilentIO(dir);
    // 1. Layer ESM mode
    const layerRes = await buildProject(
      {
        cwd: dir,
        entry: "src/handler.ts",
        preset: "aws-lambda",
        lambdaMode: "layer",
        streaming: true,
      },
      io,
    );
    expect(layerRes.success).toBe(true);
    expect(existsSyncPath(join(dir, "dist", "lambda", "index.mjs"))).toBe(true);
    const samLayer = readTextSync(join(dir, "dist", "lambda", "template.yaml"));
    expect(samLayer).toContain("Handler: index.handler");
    expect(samLayer).toContain("InvokeMode: RESPONSE_STREAM");

    // 2. Native compiled binary mode (mocked spawn to verify flags)
    const spawnedCmds: string[][] = [];
    const binRes = await buildProject(
      {
        cwd: dir,
        entry: "src/handler.ts",
        preset: "aws-lambda",
        lambdaMode: "binary",
        arch: "arm64",
        spawn: async (cmd) => {
          spawnedCmds.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(binRes.success).toBe(true);
    expect(spawnedCmds.length).toBe(1);
    expect(spawnedCmds[0]).toContain("--compile");
    expect(spawnedCmds[0]).toContain("--bytecode");
    expect(spawnedCmds[0]).toContain("bun-linux-arm64");
    const samBin = readTextSync(join(dir, "dist", "lambda", "template.yaml"));
    expect(samBin).toContain("Handler: bootstrap");
  });

  it("builds container preset with Alpine Dockerfile + /_healthz check", async () => {
    const dir = await makeTempDir("container-build");
    await writeMinimalServerlessProject(
      dir,
      "main.ts",
      `export const ok = true;\n`,
    );

    const { io } = createSilentIO(dir);
    const res = await buildProject(
      { cwd: dir, entry: "src/main.ts", preset: "container" },
      io,
    );
    expect(res.success).toBe(true);
    expect(existsSyncPath(join(dir, "dist", "server.js"))).toBe(true);
    const dockerfile = readTextSync(join(dir, "dist", "Dockerfile"));
    expect(dockerfile).toContain("ENV PORT=8080");
    expect(dockerfile).toContain("/_healthz");
  });

  it("supports deployProject & CLI dry-run for serverless targets", async () => {
    const dir = await makeTempDir("deploy-dry");
    await writeMinimalServerlessProject(
      dir,
      "worker.ts",
      `export default { fetch: () => new Response("ok") };\n`,
    );

    const { io } = createSilentIO(dir);
    const deployRes = await deployProject(
      { cwd: dir, target: "cloudflare", dryRun: true },
      io,
    );
    expect(deployRes.success).toBe(true);
    expect(deployRes.dryRun).toBe(true);
    expect(deployRes.target).toBe("cloudflare");
    expect(deployRes.command).toEqual(["bunx", "wrangler", "deploy"]);

    const cliRes = await runCli(
      ["deploy", "--target", "vercel", "--dry-run"],
      io,
    );
    expect(cliRes.exitCode).toBe(0);
    const out = cliRes.output as { target: string; command: string[] };
    expect(out.target).toBe("vercel");
    expect(out.command).toEqual(["bunx", "vercel", "deploy", "--prebuilt"]);
  });

  it("scaffolds serverless projects via createProject --preset serverless --platform ...", async () => {
    const dir = await makeTempDir("new-serverless");
    const { io } = createSilentIO(dir);

    const cfRes = await createProject(
      {
        cwd: dir,
        projectName: "edge-api",
        preset: "serverless",
        platform: "cloudflare",
        skipInstall: true,
        skipGit: true,
      },
      io,
    );
    expect(cfRes.preset).toBe("serverless");
    expect(cfRes.platform).toBe("cloudflare");
    expect(existsSyncPath(join(dir, "edge-api", "src", "app.service.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "edge-api", "src", "app.controller.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "edge-api", "src", "app.module.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "edge-api", "src", "worker.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "edge-api", "wrangler.toml"))).toBe(true);
    expect(existsSyncPath(join(dir, "edge-api", "AGENTS.md"))).toBe(true);
    const cfAppModule = readTextSync(join(dir, "edge-api", "src", "app.module.ts"));
    expect(cfAppModule).toContain("export class AppModule");
    expect(cfAppModule).not.toContain("export class AppController");
    expect(cfAppModule).not.toContain("export class AppService");
    const bunestJson = JSON.parse(
      readTextSync(join(dir, "edge-api", "bunest.json")),
    ) as { entryFile: string; serverless?: { preset: string } };
    expect(bunestJson.entryFile).toBe("worker");
    expect(bunestJson.serverless?.preset).toBe("cloudflare");

    const lambdaRes = await createProject(
      {
        cwd: dir,
        projectName: "lambda-api",
        preset: "serverless",
        platform: "aws-lambda",
        skipInstall: true,
        skipGit: true,
      },
      io,
    );
    expect(lambdaRes.platform).toBe("aws-lambda");
    expect(existsSyncPath(join(dir, "lambda-api", "src", "app.service.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "lambda-api", "src", "app.controller.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "lambda-api", "src", "app.module.ts"))).toBe(true);
    expect(existsSyncPath(join(dir, "lambda-api", "src", "handler.ts"))).toBe(
      true,
    );
    expect(existsSyncPath(join(dir, "lambda-api", "template.yaml"))).toBe(true);
    expect(existsSyncPath(join(dir, "lambda-api", "AGENTS.md"))).toBe(true);
  });

  it("emits BUNEST_EDGE001 & BUNEST_EDGE002 static diagnostics only for Edge presets", async () => {
    const dir = await makeTempDir("edge-diag");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "bunest.json"),
      JSON.stringify(
        {
          sourceRoot: "src",
          serverless: { preset: "cloudflare" },
        },
        null,
        2,
      ),
    );
    writeTextSync(
      join(dir, "src", "app.module.ts"),
      `import { AutoModule } from "@bunest/core";
import { LocalDisk } from "@bunest/storage";
import { SqliteOrmDriver } from "@bunest/orm";

export function boot() {
  const _a = LocalDisk;
  const _b = SqliteOrmDriver;
  Bun.serve({ port: 3000, fetch: () => new Response("bad") });
}

@AutoModule({ scan: "./**/*.module.ts" })
export class AppModule {}
`,
    );

    const edgeAnalyzer = new BunestStaticAnalyzer({ cwd: dir, sourceRoot: "src" });
    const edgeSnap = edgeAnalyzer.analyze();
    const edge001 = edgeSnap.diagnostics.filter((d) => d.code === "BUNEST_EDGE001");
    const edge002 = edgeSnap.diagnostics.filter((d) => d.code === "BUNEST_EDGE002");

    expect(edge001.length).toBe(3); // LocalDisk, SqliteOrmDriver, Bun.serve()
    expect(edge002.length).toBe(1); // @AutoModule({ scan }) without manifest

    // Non-Edge preset (aws-lambda) should emit 0 BUNEST_EDGE* warnings
    const lambdaAnalyzer = new BunestStaticAnalyzer({
      cwd: dir,
      sourceRoot: "src",
      serverlessPreset: "aws-lambda",
    });
    const lambdaSnap = lambdaAnalyzer.analyze();
    expect(
      lambdaSnap.diagnostics.filter((d) => d.code.startsWith("BUNEST_EDGE")),
    ).toEqual([]);
  });
});
