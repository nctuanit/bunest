import { existsSyncPath, join, readTextSync } from "@bunest/core";
import type { DisallowCodeGenMode, ResolvedCodeGenPolicy } from "../types";

const POLICY_TO_BUN_FLAG: Readonly<
  Record<ResolvedCodeGenPolicy, string | undefined>
> = {
  off: undefined,
  standard: "--disallow-code-generation-from-strings",
  strict: "--disallow-code-generation-from-strings=strict",
};

/**
 * Normalizes and validates raw CLI or config input for
 * `--disallow-code-gen` / `disallowCodeGenerationFromStrings`.
 */
export function normalizeDisallowCodeGenInput(
  raw: unknown,
  sourceLabel = "--disallow-code-gen",
): DisallowCodeGenMode | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "" || normalized === "true") {
      return true;
    }
    if (normalized === "false" || normalized === "off") {
      return false;
    }
    if (normalized === "standard" || normalized === "strict") {
      return normalized;
    }
  }
  throw new Error(
    `Invalid ${sourceLabel} value "${String(raw)}". Expected boolean, "standard", or "strict".`,
  );
}

function resolveModeValue(
  mode: DisallowCodeGenMode,
  defaultBooleanMode: "standard" | "strict",
): ResolvedCodeGenPolicy {
  if (mode === false) {
    return "off";
  }
  if (mode === true) {
    return defaultBooleanMode;
  }
  return mode;
}

export interface ResolveCodeGenPolicyInput {
  readonly hardened?: boolean;
  readonly disallowCodeGen?: DisallowCodeGenMode;
  readonly configHardened?: boolean;
  readonly configDisallowCodeGen?: DisallowCodeGenMode;
  /**
   * Policy chosen when `--hardened` (or `disallowCodeGen: true`) is enabled
   * without specifying `"standard"` vs `"strict"`.
   * @default "strict"
   */
  readonly defaultHardenedMode?: "standard" | "strict";
  /**
   * Policy chosen when `disallowCodeGen: true` is passed directly without a string mode.
   * @default "standard"
   */
  readonly defaultBooleanDisallowMode?: "standard" | "strict";
}

/**
 * Resolves the effective Bun `--disallow-code-generation-from-strings` policy
 * with explicit precedence:
 * 1. Explicit CLI/API `disallowCodeGen`
 * 2. Explicit CLI/API `hardened` (`true` -> `defaultHardenedMode`, `false` -> `"off"`)
 * 3. `bunest.json` `disallowCodeGenerationFromStrings`
 * 4. `bunest.json` `hardened`
 * 5. `"off"` (opt-in by default)
 */
export function resolveCodeGenPolicy(
  input: ResolveCodeGenPolicyInput,
): ResolvedCodeGenPolicy {
  const defaultHardened = input.defaultHardenedMode ?? "strict";
  const defaultBoolDisallow = input.defaultBooleanDisallowMode ?? "standard";

  const explicitDisallow = normalizeDisallowCodeGenInput(
    input.disallowCodeGen,
    "--disallow-code-gen",
  );
  if (explicitDisallow !== undefined) {
    return resolveModeValue(explicitDisallow, defaultBoolDisallow);
  }

  if (input.hardened === false) {
    return "off";
  }
  if (input.hardened === true) {
    return defaultHardened;
  }

  const configDisallow = normalizeDisallowCodeGenInput(
    input.configDisallowCodeGen,
    "disallowCodeGenerationFromStrings",
  );
  if (configDisallow !== undefined) {
    return resolveModeValue(configDisallow, defaultBoolDisallow);
  }

  if (input.configHardened === true) {
    return defaultHardened;
  }

  return "off";
}

/**
 * Formats a resolved policy as the exact Bun runtime CLI flag.
 */
export function formatBunCodeGenFlag(
  policy: ResolvedCodeGenPolicy,
): string | undefined {
  return POLICY_TO_BUN_FLAG[policy];
}

/**
 * Returns the exact `bun build --compile` flags required to bake the policy
 * permanently into a standalone Bun executable.
 *
 * In `"strict"` mode, also appends `--no-compile-autoload-bunfig` so a runtime
 * `bunfig.toml` `preload` plugin cannot collide with `=strict` or hijack the binary.
 */
export function buildCompileHardeningArgs(
  policy: ResolvedCodeGenPolicy,
): string[] {
  const flag = formatBunCodeGenFlag(policy);
  if (!flag) {
    return [];
  }
  if (policy === "strict") {
    return [`--compile-exec-argv=${flag}`, "--no-compile-autoload-bunfig"];
  }
  return [`--compile-exec-argv=${flag}`];
}

/**
 * Checks whether the workspace `bunfig.toml` configures a top-level `preload`
 * array (which uses a runtime `Bun.plugin()` incompatible with `=strict`).
 */
export function hasRuntimePreloadConfig(cwd: string): boolean {
  const bunfigPath = join(cwd, "bunfig.toml");
  if (!existsSyncPath(bunfigPath)) {
    return false;
  }
  try {
    const content = readTextSync(bunfigPath);
    let inSection = "";
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, "").trim();
      if (!line) continue;
      const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
      if (sectionMatch) {
        inSection = sectionMatch[1]!.trim().toLowerCase();
        continue;
      }
      if (inSection === "" && /^preload\s*=\s*\[[^\]]*\S[^\]]*\]/.test(line)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}
