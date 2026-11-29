import { existsSyncPath, join, readTextSync, resolve } from "@bunest/core";
import { loadCliConfiguration } from "../config/configuration.loader";
import type {
  CliIO,
  DeployProjectOptions,
  DeployProjectResult,
  ServerlessBuildPreset,
  SpawnFn,
} from "../types";
import { buildProject } from "./build";
import { isServerlessBuildPreset } from "./serverless-build";
import { resolveCodeGenPolicy } from "../utils/hardening.util";

const defaultSpawn: SpawnFn = async (cmd, options) => {
  const proc = Bun.spawn(cmd, {
    cwd: options.cwd,
    env: options.env,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const exitCode = await proc.exited;
  return { exitCode };
};

function readDeployAppName(cwd: string): string {
  const pkgPath = join(cwd, "package.json");
  if (!existsSyncPath(pkgPath)) return "bunest-app";
  try {
    const parsed = JSON.parse(readTextSync(pkgPath)) as { name?: string };
    const cleaned = (parsed.name ?? "bunest-app")
      .replace(/^@[^/]+\//, "")
      .replace(/[^a-zA-Z0-9-_]/g, "-")
      .toLowerCase();
    return cleaned || "bunest-app";
  } catch {
    return "bunest-app";
  }
}

function buildServerlessDeployCommand(
  target: ServerlessBuildPreset,
  cwd: string,
  outdir: string,
): string[] {
  switch (target) {
    case "cloudflare":
      return ["bunx", "wrangler", "deploy"];
    case "vercel":
      return ["bunx", "vercel", "deploy", "--prebuilt"];
    case "aws-lambda":
      return ["sam", "deploy", "--template-file", join(outdir, "lambda", "template.yaml")];
    case "deno-deploy":
      return ["deployctl", "deploy", join(outdir, "deno", "mod.js")];
    case "container":
      return ["docker", "build", "-t", readDeployAppName(cwd), outdir];
  }
}

/**
 * Prepares or executes a production deployment (`bunest deploy`) using
 * serverless platform targets (`cloudflare`, `vercel`, `aws-lambda`,
 * `deno-deploy`, `container`), `bunest.json` `deploy` config,
 * `bun build --compile` single-executable output, or a minified production bundle.
 */
export async function deployProject(
  options: DeployProjectOptions = {},
  io?: CliIO,
): Promise<DeployProjectResult> {
  const cwd = options.cwd ?? io?.cwd ?? process.cwd();
  const { config } = await loadCliConfiguration(cwd, options.config);
  const deployCfg = config.deploy;
  const outdir = resolve(
    cwd,
    options.outdir ?? deployCfg?.outdir ?? config.serverless?.outdir ?? "dist",
  );
  const dryRun = options.dryRun === true;
  const useCompile = options.compile ?? deployCfg?.compile ?? false;
  const codeGenPolicy = resolveCodeGenPolicy({
    hardened: options.hardened,
    disallowCodeGen: options.disallowCodeGen,
    configHardened:
      deployCfg?.hardened ??
      config.serverless?.hardened ??
      config.compilerOptions?.hardened,
    configDisallowCodeGen:
      deployCfg?.disallowCodeGenerationFromStrings ??
      config.serverless?.disallowCodeGenerationFromStrings ??
      config.compilerOptions?.disallowCodeGenerationFromStrings,
    defaultHardenedMode: "strict",
  });

  // 1. Custom deploy command configured in `bunest.json`
  if (deployCfg?.command && deployCfg.command.length > 0 && !options.target) {
    const cmd = [...deployCfg.command];
    if (dryRun) {
      if (io && !options.silent) {
        io.stdout(`[dry-run] Would execute deploy command: ${cmd.join(" ")}`);
      }
      return {
        success: true,
        dryRun: true,
        target: "custom",
        command: cmd,
        outdir,
        exitCode: 0,
      };
    }

    if (io && !options.silent) {
      io.stdout(`Running deploy command: ${cmd.join(" ")}`);
    }
    const spawn = options.spawn ?? defaultSpawn;
    const { exitCode } = await spawn(cmd, { cwd, env: Bun.env });
    return {
      success: exitCode === 0,
      dryRun: false,
      target: "custom",
      command: cmd,
      outdir,
      exitCode,
    };
  }

  // 2. Serverless platform target (`--target <platform>` or `bunest.json#serverless.preset`)
  const serverlessTarget = options.target ?? config.serverless?.preset;
  if (serverlessTarget !== undefined) {
    if (!isServerlessBuildPreset(serverlessTarget)) {
      throw new Error(
        `Invalid deploy target "${String(serverlessTarget)}". Expected one of: aws-lambda, vercel, cloudflare, deno-deploy, container.`,
      );
    }
    const command = buildServerlessDeployCommand(serverlessTarget, cwd, outdir);
    if (dryRun) {
      if (io && !options.silent) {
        const hardenedSuffix =
          codeGenPolicy !== "off" ? `, hardened=${codeGenPolicy}` : "";
        io.stdout(
          `[dry-run] Would build preset="${serverlessTarget}"${hardenedSuffix} and run: ${command.join(" ")}`,
        );
      }
      return {
        success: true,
        dryRun: true,
        target: serverlessTarget,
        command,
        outdir,
        ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
        exitCode: 0,
      };
    }

    const buildResult = await buildProject(
      {
        entry: options.entry,
        entryFile: options.entryFile ?? deployCfg?.entryFile,
        outdir,
        config: options.config,
        cwd,
        minify: true,
        preset: serverlessTarget,
        arch: options.arch,
        lambdaMode: options.lambdaMode,
        streaming: options.streaming,
        compile: useCompile,
        bytecode: options.bytecode,
        archive: options.archive,
        hardened: options.hardened,
        disallowCodeGen: options.disallowCodeGen,
        silent: options.silent,
        spawn: options.spawn,
      },
      io,
    );

    if (!buildResult.success) {
      return {
        success: false,
        dryRun: false,
        target: serverlessTarget,
        command,
        outdir: buildResult.outdir,
        ...(buildResult.generatedConfigs
          ? { generatedConfigs: buildResult.generatedConfigs }
          : {}),
        ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
        exitCode: 1,
      };
    }

    if (io && !options.silent) {
      io.stdout(`Deploying (${serverlessTarget}): ${command.join(" ")}`);
    }
    const spawn = options.spawn ?? defaultSpawn;
    const { exitCode } = await spawn(command, { cwd, env: Bun.env });
    return {
      success: exitCode === 0,
      dryRun: false,
      target: serverlessTarget,
      command,
      outdir: buildResult.outdir,
      ...(buildResult.archivePath ? { archivePath: buildResult.archivePath } : {}),
      ...(buildResult.generatedConfigs
        ? { generatedConfigs: buildResult.generatedConfigs }
        : {}),
      ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
      exitCode,
    };
  }

  // 3. Standalone compile or production bundle target
  if (dryRun) {
    const target = useCompile ? "compile" : "bundle";
    if (io && !options.silent) {
      const hardenedSuffix =
        codeGenPolicy !== "off" ? `, hardened=${codeGenPolicy}` : "";
      io.stdout(
        `[dry-run] Would deploy Bunest app (mode=${target}${hardenedSuffix}, outdir=${outdir}).`,
      );
    }
    return {
      success: true,
      dryRun: true,
      target,
      outdir,
      ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
      exitCode: 0,
    };
  }

  const buildResult = await buildProject(
    {
      entry: options.entry,
      entryFile: options.entryFile ?? deployCfg?.entryFile,
      outdir,
      config: options.config,
      cwd,
      minify: true,
      compile: useCompile,
      bytecode: options.bytecode,
      archive: options.archive,
      hardened: options.hardened,
      disallowCodeGen: options.disallowCodeGen,
      silent: options.silent,
      spawn: options.spawn,
    },
    io,
  );

  if (io && !options.silent && buildResult.success) {
    io.stdout(
      `Deploy build ready in ${outdir} (${useCompile ? "standalone executable" : "production bundle"}).`,
    );
  }

  return {
    success: buildResult.success,
    dryRun: false,
    target: useCompile ? "compile" : "bundle",
    outdir,
    ...(buildResult.archivePath ? { archivePath: buildResult.archivePath } : {}),
    ...(codeGenPolicy !== "off" ? { codeGenPolicy } : {}),
    exitCode: buildResult.success ? 0 : 1,
  };
}
