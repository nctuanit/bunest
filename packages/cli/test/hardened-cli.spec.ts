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
  buildCompileHardeningArgs,
  buildProject,
  deployProject,
  formatBunCodeGenFlag,
  normalizeDisallowCodeGenInput,
  parseCliArgs,
  resolveCodeGenPolicy,
  runCli,
  runStartCommand,
  type CliIO,
} from "../src/index";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = join(
    process.cwd(),
    "packages",
    "cli",
    ".tmp-test-hardened",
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
    join(process.cwd(), "packages", "cli", ".tmp-test-hardened"),
    { recursive: true, force: true },
  );
});

describe("@bunest/cli opt-in hardened runtime (--hardened / --disallow-code-gen)", () => {
  it("resolves code-gen policy with explicit precedence and validates invalid inputs", () => {
    expect(resolveCodeGenPolicy({})).toBe("off");
    expect(resolveCodeGenPolicy({ hardened: true })).toBe("strict");
    expect(
      resolveCodeGenPolicy({ hardened: true, defaultHardenedMode: "standard" }),
    ).toBe("standard");
    expect(
      resolveCodeGenPolicy({
        hardened: false,
        configHardened: true,
        configDisallowCodeGen: "strict",
      }),
    ).toBe("off");
    expect(
      resolveCodeGenPolicy({
        disallowCodeGen: "standard",
        hardened: true,
        configDisallowCodeGen: "strict",
      }),
    ).toBe("standard");
    expect(
      resolveCodeGenPolicy({
        configDisallowCodeGen: "strict",
      }),
    ).toBe("strict");

    expect(formatBunCodeGenFlag("off")).toBeUndefined();
    expect(formatBunCodeGenFlag("standard")).toBe(
      "--disallow-code-generation-from-strings",
    );
    expect(formatBunCodeGenFlag("strict")).toBe(
      "--disallow-code-generation-from-strings=strict",
    );
    expect(buildCompileHardeningArgs("off")).toEqual([]);
    expect(buildCompileHardeningArgs("standard")).toEqual([
      "--compile-exec-argv=--disallow-code-generation-from-strings",
    ]);
    expect(buildCompileHardeningArgs("strict")).toEqual([
      "--compile-exec-argv=--disallow-code-generation-from-strings=strict",
      "--no-compile-autoload-bunfig",
    ]);

    expect(() => normalizeDisallowCodeGenInput("invalid-mode")).toThrow(
      /Expected boolean, "standard", or "strict"/,
    );
  });

  it("parses --hardened, --no-hardened, and --disallow-code-gen flags cleanly", () => {
    const a = parseCliArgs(["build", "--compile", "--hardened"]);
    expect(a.flags.compile).toBe(true);
    expect(a.flags.hardened).toBe(true);

    const b = parseCliArgs(["build", "--compile", "--no-hardened"]);
    expect(b.flags["no-hardened"]).toBe(true);

    const c = parseCliArgs(["start", "--disallow-code-gen=strict"]);
    expect(c.flags["disallow-code-gen"]).toBe("strict");

    const d = parseCliArgs(["start", "--disallow-code-gen"]);
    expect(d.flags["disallow-code-gen"]).toBe(true);

    const e = parseCliArgs([
      "build",
      "--compile",
      "--disallow-code-generation-from-strings=standard",
    ]);
    expect(e.flags["disallow-code-generation-from-strings"]).toBe("standard");
  });

  it("injects --compile-exec-argv and --no-compile-autoload-bunfig on build --compile --hardened", async () => {
    const dir = await makeTempDir("build-compile");
    await ensureDir(join(dir, "src"));
    writeTextSync(join(dir, "src", "main.ts"), "export const ok = 1;\n");

    const { io } = createSilentIO(dir);
    const cmdsStrict: string[][] = [];
    const strictRes = await buildProject(
      {
        cwd: dir,
        entry: "src/main.ts",
        compile: true,
        hardened: true,
        spawn: async (cmd) => {
          cmdsStrict.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(strictRes.success).toBe(true);
    expect(strictRes.codeGenPolicy).toBe("strict");
    expect(cmdsStrict[0]).toContain(
      "--compile-exec-argv=--disallow-code-generation-from-strings=strict",
    );
    expect(cmdsStrict[0]).toContain("--no-compile-autoload-bunfig");

    const cmdsStd: string[][] = [];
    const stdRes = await buildProject(
      {
        cwd: dir,
        entry: "src/main.ts",
        compile: true,
        disallowCodeGen: "standard",
        spawn: async (cmd) => {
          cmdsStd.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(stdRes.success).toBe(true);
    expect(stdRes.codeGenPolicy).toBe("standard");
    expect(cmdsStd[0]).toContain(
      "--compile-exec-argv=--disallow-code-generation-from-strings",
    );
    expect(cmdsStd[0]).not.toContain("--no-compile-autoload-bunfig");
  });

  it("hardens aws-lambda binary and container Dockerfile presets", async () => {
    const dir = await makeTempDir("serverless-hardened");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "hardened-demo", type: "module" }),
    );
    writeTextSync(join(dir, "src", "main.ts"), "export const ready = true;\n");

    const { io } = createSilentIO(dir);

    // 1. AWS Lambda binary mode
    const lambdaCmds: string[][] = [];
    const lambdaRes = await buildProject(
      {
        cwd: dir,
        entry: "src/main.ts",
        preset: "aws-lambda",
        lambdaMode: "binary",
        arch: "arm64",
        hardened: true,
        spawn: async (cmd) => {
          lambdaCmds.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(lambdaRes.success).toBe(true);
    expect(lambdaRes.codeGenPolicy).toBe("strict");
    expect(lambdaCmds[0]).toContain(
      "--compile-exec-argv=--disallow-code-generation-from-strings=strict",
    );
    expect(lambdaCmds[0]).toContain("--no-compile-autoload-bunfig");

    // 2. Container preset Dockerfile CMD
    const containerRes = await buildProject(
      {
        cwd: dir,
        entry: "src/main.ts",
        preset: "container",
        hardened: true,
      },
      io,
    );
    expect(containerRes.success).toBe(true);
    expect(containerRes.codeGenPolicy).toBe("strict");
    const dockerfile = readTextSync(join(dir, "dist", "Dockerfile"));
    expect(dockerfile).toContain(
      'CMD ["bun","--disallow-code-generation-from-strings=strict","run","server.js"]',
    );
  });

  it("adapts bunest start --hardened for preload.ts vs pre-built JS and respects explicit strict", async () => {
    const dir = await makeTempDir("start-hardened");
    await ensureDir(join(dir, "src"));
    await ensureDir(join(dir, "dist"));
    writeTextSync(join(dir, "src", "main.ts"), "export {};\n");
    writeTextSync(join(dir, "dist", "main.js"), "export {};\n");
    writeTextSync(join(dir, "bunfig.toml"), 'preload = ["./preload.ts"]\n');

    const { io, stdout } = createSilentIO(dir);

    // 1. .ts + bunfig preload -> standard automatically
    const tsCmds: string[][] = [];
    const tsRes = await runStartCommand(
      {
        cwd: dir,
        entry: "src/main.ts",
        hardened: true,
        spawn: async (cmd) => {
          tsCmds.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(tsRes.codeGenPolicy).toBe("standard");
    expect(tsCmds[0]).toContain("--disallow-code-generation-from-strings");
    expect(stdout.some((line) => line.includes("bunfig.toml"))).toBe(true);

    // 2. pre-built .js -> strict automatically
    const jsCmds: string[][] = [];
    const jsRes = await runStartCommand(
      {
        cwd: dir,
        entry: "dist/main.js",
        hardened: true,
        spawn: async (cmd) => {
          jsCmds.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(jsRes.codeGenPolicy).toBe("strict");
    expect(jsCmds[0]).toContain(
      "--disallow-code-generation-from-strings=strict",
    );

    // 3. explicit disallowCodeGen="strict" on .ts is honored verbatim
    const explicitCmds: string[][] = [];
    const explicitRes = await runStartCommand(
      {
        cwd: dir,
        entry: "src/main.ts",
        disallowCodeGen: "strict",
        spawn: async (cmd) => {
          explicitCmds.push(cmd);
          return { exitCode: 0 };
        },
      },
      io,
    );
    expect(explicitRes.codeGenPolicy).toBe("strict");
    expect(explicitCmds[0]).toContain(
      "--disallow-code-generation-from-strings=strict",
    );
  });

  it("forwards hardened flags through deployProject and runCli --dry-run", async () => {
    const dir = await makeTempDir("deploy-hardened");
    await ensureDir(join(dir, "src"));
    writeTextSync(join(dir, "src", "main.ts"), "export {};\n");
    writeTextSync(
      join(dir, "bunest.json"),
      JSON.stringify({ compilerOptions: { hardened: true } }),
    );

    const { io } = createSilentIO(dir);
    const dryRes = await deployProject(
      { cwd: dir, compile: true, dryRun: true },
      io,
    );
    expect(dryRes.success).toBe(true);
    expect(dryRes.codeGenPolicy).toBe("strict");

    // --no-hardened overrides bunest.json
    const cliOptOut = await runCli(
      ["deploy", "--compile", "--no-hardened", "--dry-run"],
      io,
    );
    expect(cliOptOut.exitCode).toBe(0);
    const out = cliOptOut.output as { codeGenPolicy?: string };
    expect(out.codeGenPolicy).toBeUndefined();
  });

  it("E2E: compiles a real hardened Bunest DI executable that serves HTTP and blocks eval/Function/data-import/blob-Worker with EvalError", async () => {
    const dir = await makeTempDir("e2e-compiled-hardened");
    await ensureDir(join(dir, "src"));
    writeTextSync(
      join(dir, "src", "main.ts"),
      `import { BunestFactory, Controller, Get, Injectable, Module } from "@bunest/core";

@Injectable()
class GreetingService {
  greet(): string {
    return "hello-hardened-bunest";
  }
}

@Controller("/api")
class AppController {
  constructor(private readonly service: GreetingService) {}

  @Get("ping")
  ping() {
    return { ok: true, message: this.service.greet() };
  }
}

@Module({
  controllers: [AppController],
  providers: [GreetingService],
})
class AppModule {}

const app = await BunestFactory.create(AppModule, { logger: false });
await app.init();
const httpRes = await app.fetch(new Request("http://localhost/api/ping"));
const httpBody = await httpRes.json();
await app.close();

function probeSync(fn: () => unknown): string {
  try {
    fn();
    return "ALLOWED";
  } catch (err) {
    return err instanceof Error ? err.name : String(err);
  }
}

async function probeAsync(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "ALLOWED";
  } catch (err) {
    return err instanceof Error ? err.name : String(err);
  }
}

const dataScheme = "data:";
const report = {
  httpStatus: httpRes.status,
  httpBody,
  evalBlocked: probeSync(() => eval("1 + 1")),
  functionBlocked: probeSync(() => new Function("return 1")()),
  dataImportBlocked: await probeAsync(
    () => import(dataScheme + "text/javascript,export default 1"),
  ),
  blobWorkerBlocked: probeSync(() => {
    const url = URL.createObjectURL(
      new Blob(["postMessage(1)"], { type: "text/javascript" }),
    );
    const w = new Worker(url);
    w.terminate();
  }),
};

console.log(JSON.stringify(report));
`,
    );

    const { io } = createSilentIO(dir);
    const buildRes = await buildProject(
      {
        cwd: dir,
        entry: "src/main.ts",
        compile: true,
        hardened: true,
      },
      io,
    );

    expect(buildRes.success).toBe(true);
    expect(buildRes.codeGenPolicy).toBe("strict");
    expect(buildRes.compiledExecutable).toBeDefined();
    expect(existsSyncPath(buildRes.compiledExecutable!)).toBe(true);

    const proc = Bun.spawn([buildRes.compiledExecutable!], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdoutText, stderrText, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    expect(exitCode).toBe(0);
    expect(stderrText).toBe("");
    const parsed = JSON.parse(stdoutText.trim()) as {
      httpStatus: number;
      httpBody: { ok: boolean; message: string };
      evalBlocked: string;
      functionBlocked: string;
      dataImportBlocked: string;
      blobWorkerBlocked: string;
    };
    expect(parsed).toEqual({
      httpStatus: 200,
      httpBody: { ok: true, message: "hello-hardened-bunest" },
      evalBlocked: "EvalError",
      functionBlocked: "EvalError",
      dataImportBlocked: "EvalError",
      blobWorkerBlocked: "EvalError",
    });
  }, 30_000);
});
