/**
 * Type-safety ratchet gate for `packages/<pkg>/src`.
 *
 *   bun run type:gate                    # fail if any/unknown/double-cast counts regress vs type-budget.json
 *   bun run type:gate --update           # lower the budget to current counts (never raises it)
 *   bun run type:gate --package storage  # list actionable hits for a single package
 *   bun run type:gate --json             # machine-readable JSON output
 *
 * Pragmatic exclusions (technical TypeScript necessities, reported separately):
 *   - `catch (err: unknown)` clauses
 *   - Conditional type checks (`T extends (...args: any[]) => infer R`)
 *   - Constructor contravariance (`new (...args: any[]) => T`, `abstract new (...args: any[]) => T`)
 *   - Type-guard / assertion predicate input parameters (`value: unknown` in `(value: unknown): value is Foo`)
 *
 * Invariants enforced per package:
 *   - Actionable `any` count <= budget.any (never increases)
 *   - Actionable `total` (`any + unknown`) <= budget.total (never increases; allows `any -> unknown` upgrades, blocks net-new `unknown`)
 *   - `doubleCast` (`as unknown as T` / `as any as T`) <= budget.doubleCast
 *   - `unsafeCast` (`as any`) <= budget.unsafeCast
 *   - `recordAny` (`Record<..., any>`) <= budget.recordAny
 *   - New packages MUST start at 0 for all actionable metrics.
 */

import { join, relative } from "../../packages/core/src/common/index";
import {
  collectGlobFiles,
  scanTypeScriptSource,
  type TypeKeywordHit,
} from "./ts-scanner";

const SCRIPT_DIR = import.meta.dirname;
const ROOT = join(SCRIPT_DIR, "../..");
export const TYPE_BUDGET_PATH = join(SCRIPT_DIR, "type-budget.json");

export interface PackageTypeStats {
  files: number;
  /** Actionable `any` occurrences (excluding technical TS necessities). */
  any: number;
  /** Actionable `unknown` occurrences (excluding technical TS necessities). */
  unknown: number;
  /** Actionable `any + unknown`. */
  total: number;
  /** Double assertions: `as unknown as T` or `as any as T`. */
  doubleCast: number;
  /** Direct `as any` casts. */
  unsafeCast: number;
  /** `Record<..., any>` occurrences. */
  recordAny: number;
  /** Informational count of excluded technical `any` hits. */
  technicalAny: number;
  /** Informational count of excluded technical `unknown` hits. */
  technicalUnknown: number;
}

export interface TypeSafetyBudget {
  readonly note: string;
  readonly totals: PackageTypeStats;
  readonly packages: Record<string, PackageTypeStats>;
}

export interface ActionableHit {
  readonly package: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly keyword: "any" | "unknown";
  readonly astKind: TypeKeywordHit["astKind"];
  readonly isPublicApi: boolean;
  readonly enclosing: string;
  readonly outerType: string;
  readonly lineText: string;
}

export interface TypeGateScanResult {
  readonly packages: Record<string, PackageTypeStats>;
  readonly totals: PackageTypeStats;
  readonly hits: readonly ActionableHit[];
}

function emptyStats(): PackageTypeStats {
  return {
    files: 0,
    any: 0,
    unknown: 0,
    total: 0,
    doubleCast: 0,
    unsafeCast: 0,
    recordAny: 0,
    technicalAny: 0,
    technicalUnknown: 0,
  };
}

export function sumTypeStats(
  packages: Record<string, PackageTypeStats>,
): PackageTypeStats {
  const t = emptyStats();
  for (const s of Object.values(packages)) {
    t.files += s.files;
    t.any += s.any;
    t.unknown += s.unknown;
    t.total += s.total;
    t.doubleCast += s.doubleCast;
    t.unsafeCast += s.unsafeCast;
    t.recordAny += s.recordAny;
    t.technicalAny += s.technicalAny;
    t.technicalUnknown += s.technicalUnknown;
  }
  return t;
}

/**
 * Checks whether a parameter `unknown` hit sits inside a TypeScript type guard
 * or assertion function signature: `(...): value is Foo` / `(...): asserts value is Foo`.
 */
function isTypeGuardUnknownParam(
  hit: TypeKeywordHit,
  sourceLines: readonly string[],
): boolean {
  if (hit.keyword !== "unknown") return false;
  if (hit.astKind !== "parameter" && hit.astKind !== "rest-args") return false;

  // Inspect up to 6 lines starting from the hit's line to capture multi-line signatures.
  const startIdx = Math.max(0, hit.line - 1);
  const endIdx = Math.min(sourceLines.length, startIdx + 7);
  const windowText = sourceLines.slice(startIdx, endIdx).join(" ");
  const header = windowText.split("{")[0] ?? windowText;

  return /\)\s*:\s*(?:asserts\s+)?(?:this|[A-Za-z_$][\w$]*)\s+is\s+/.test(
    header,
  );
}

/**
 * Determines whether a hit is a pragmatic TypeScript technical necessity
 * rather than an avoidable type hole.
 */
export function isLegitimateTechnicalHit(
  hit: TypeKeywordHit,
  sourceLines: readonly string[],
): boolean {
  // `catch (err: unknown)`
  if (hit.astKind === "catch-clause" && hit.keyword === "unknown") {
    return true;
  }

  // Conditional type pattern checks (`T extends (...args: any[]) => infer R`)
  if (hit.astKind === "conditional-extends") {
    return true;
  }

  // Constructor parameter contravariance (`new (...args: any[]) => T`)
  if (hit.astKind === "constructor-type") {
    return true;
  }

  // Type guard / assertion input parameters (`(value: unknown): value is Foo`)
  if (isTypeGuardUnknownParam(hit, sourceLines)) {
    return true;
  }

  return false;
}

function packageNameFromRel(relPath: string): string {
  const m = relPath.match(/^packages\/([^/]+)\//);
  return m?.[1] ? `@bunest/${m[1]}` : "root";
}

/**
 * Scans all production source files (`packages/<pkg>/src/**`) and computes
 * per-package type-safety metrics.
 */
export async function scanTypeGateMetrics(
  pkgFilter?: string,
  collectHits = false,
): Promise<TypeGateScanResult> {
  const globs = pkgFilter
    ? [
        `packages/${pkgFilter}/src/**/*.ts`,
        "!**/node_modules/**",
        "!**/dist/**",
        "!**/*.d.ts",
      ]
    : [
        "packages/*/src/**/*.ts",
        "!**/node_modules/**",
        "!**/dist/**",
        "!**/*.d.ts",
      ];

  const files = collectGlobFiles(ROOT, globs);
  const packages: Record<string, PackageTypeStats> = {};
  const actionableHits: ActionableHit[] = [];

  for (const fp of files) {
    const rel = relative(ROOT, fp).replace(/\\/g, "/");
    const pkg = packageNameFromRel(rel);
    const stats = (packages[pkg] ??= emptyStats());
    stats.files++;

    const source = await Bun.file(fp).text();
    const { hits } = scanTypeScriptSource(source, fp);
    if (hits.length === 0) continue;

    const lines = source.split(/\r?\n/);

    for (const hit of hits) {
      if (isLegitimateTechnicalHit(hit, lines)) {
        if (hit.keyword === "any") stats.technicalAny++;
        else stats.technicalUnknown++;
        continue;
      }

      if (hit.keyword === "any") {
        stats.any++;
      } else {
        stats.unknown++;
      }
      stats.total++;

      if (hit.astKind === "double-cast") {
        stats.doubleCast++;
      }
      if (hit.astKind === "type-assertion" && hit.keyword === "any") {
        stats.unsafeCast++;
      }
      if (
        hit.keyword === "any" &&
        (hit.astKind === "record-value" || hit.insideRecordAncestor)
      ) {
        stats.recordAny++;
      }

      if (collectHits) {
        actionableHits.push({
          package: pkg,
          file: rel,
          line: hit.line,
          col: hit.col,
          keyword: hit.keyword,
          astKind: hit.astKind,
          isPublicApi: hit.isPublicApi,
          enclosing: hit.enclosing,
          outerType: hit.outerType,
          lineText: hit.lineText.slice(0, 140),
        });
      }
    }
  }

  const sortedPackages = Object.fromEntries(
    Object.entries(packages).sort(([a], [b]) => a.localeCompare(b)),
  );

  return {
    packages: sortedPackages,
    totals: sumTypeStats(sortedPackages),
    hits: actionableHits,
  };
}

/**
 * Compares live type-safety counts against the committed ratchet budget.
 * Returns a list of human-readable regression errors (empty array = PASS).
 */
export function compareTypeBudget(
  current: Record<string, PackageTypeStats>,
  budget: TypeSafetyBudget,
): string[] {
  const errors: string[] = [];

  for (const [pkg, cur] of Object.entries(current)) {
    const b = budget.packages[pkg];
    if (!b) {
      if (cur.any > 0 || cur.unknown > 0) {
        errors.push(
          `${pkg}: new package must have 0 actionable any/unknown (found any=${cur.any}, unknown=${cur.unknown})`,
        );
      }
      continue;
    }

    if (cur.any > b.any) {
      errors.push(`${pkg}: actionable \`any\` increased ${b.any} -> ${cur.any}`);
    }
    if (cur.total > b.total) {
      errors.push(
        `${pkg}: actionable \`any + unknown\` increased ${b.total} -> ${cur.total} (any=${cur.any}, unknown=${cur.unknown})`,
      );
    }
    if (cur.doubleCast > b.doubleCast) {
      errors.push(
        `${pkg}: double-cast (\`as unknown as T\`) increased ${b.doubleCast} -> ${cur.doubleCast}`,
      );
    }
    if (cur.unsafeCast > b.unsafeCast) {
      errors.push(
        `${pkg}: \`as any\` cast increased ${b.unsafeCast} -> ${cur.unsafeCast}`,
      );
    }
    if (cur.recordAny > b.recordAny) {
      errors.push(
        `${pkg}: \`Record<..., any>\` increased ${b.recordAny} -> ${cur.recordAny}`,
      );
    }
  }

  return errors;
}

/**
 * Reads `scripts/type-tools/type-budget.json` and runs the ratchet gate.
 * Designed for direct invocation from `scripts/verify-release.ts`.
 */
export async function verifyTypeSafetyGate(): Promise<{
  ok: boolean;
  totals: PackageTypeStats;
  budgetTotals?: PackageTypeStats;
  errors: string[];
}> {
  const result = await scanTypeGateMetrics();
  const budgetFile = Bun.file(TYPE_BUDGET_PATH);
  if (!(await budgetFile.exists())) {
    return {
      ok: false,
      totals: result.totals,
      errors: [
        `missing ${relative(ROOT, TYPE_BUDGET_PATH)} (run \`bun run type:gate --update\` to create)`,
      ],
    };
  }
  const budget = (await budgetFile.json()) as TypeSafetyBudget;
  const errors = compareTypeBudget(result.packages, budget);
  return {
    ok: errors.length === 0,
    totals: result.totals,
    budgetTotals: budget.totals,
    errors,
  };
}

function formatTable(
  packages: Record<string, PackageTypeStats>,
  budget?: TypeSafetyBudget,
): string {
  const rows = Object.entries(packages).sort(
    ([, a], [, b]) => a.any - b.any || a.total - b.total,
  );
  const header =
    "package                     any (max)  unknown  total (max)  dblCast  asAny  recAny  techSkip";
  const sep = "─".repeat(header.length);
  const out = [header, sep];

  for (const [pkg, s] of rows) {
    const b = budget?.packages[pkg];
    const anyCell = `${s.any}${b ? ` (${b.any})` : ""}`;
    const totalCell = `${s.total}${b ? ` (${b.total})` : ""}`;
    const tech = s.technicalAny + s.technicalUnknown;
    out.push(
      `${pkg.padEnd(26)} ${anyCell.padStart(10)} ${String(s.unknown).padStart(8)} ${totalCell.padStart(12)} ${String(s.doubleCast).padStart(8)} ${String(s.unsafeCast).padStart(6)} ${String(s.recordAny).padStart(7)} ${String(tech).padStart(9)}`,
    );
  }

  const t = sumTypeStats(packages);
  const bt = budget?.totals;
  const anyTot = `${t.any}${bt ? ` (${bt.any})` : ""}`;
  const totalTot = `${t.total}${bt ? ` (${bt.total})` : ""}`;
  const techTot = t.technicalAny + t.technicalUnknown;
  out.push(sep);
  out.push(
    `${"TOTAL".padEnd(26)} ${anyTot.padStart(10)} ${String(t.unknown).padStart(8)} ${totalTot.padStart(12)} ${String(t.doubleCast).padStart(8)} ${String(t.unsafeCast).padStart(6)} ${String(t.recordAny).padStart(7)} ${String(techTot).padStart(9)}`,
  );

  return out.join("\n");
}

// ─── CLI Entrypoint ──────────────────────────────────────────────────────────

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const hasFlag = (name: string) => args.includes(`--${name}`);
  const valueOf = (name: string) => {
    const eq = args.find((a) => a.startsWith(`--${name}=`));
    if (eq) return eq.slice(name.length + 3);
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };

  const pkgFilter = valueOf("package");
  const jsonMode = hasFlag("json");
  const updateMode = hasFlag("update");
  const listHits = hasFlag("list") || Boolean(pkgFilter);

  const scan = await scanTypeGateMetrics(pkgFilter, listHits);

  if (pkgFilter) {
    if (jsonMode) {
      console.log(JSON.stringify(scan, null, 2));
      process.exit(0);
    }
    console.log(formatTable(scan.packages));
    console.log(`\nActionable hits (${scan.hits.length}):`);
    for (const h of scan.hits) {
      const api = h.isPublicApi ? "[API]" : "[impl]";
      console.log(
        `  ${h.file}:${h.line}:${h.col}  ${h.keyword.padEnd(7)} ${api.padEnd(6)} ${h.astKind.padEnd(16)} ${h.lineText}`,
      );
    }
    process.exit(0);
  }

  const budgetFile = Bun.file(TYPE_BUDGET_PATH);
  const budget = (await budgetFile.exists())
    ? ((await budgetFile.json()) as TypeSafetyBudget)
    : undefined;

  if (jsonMode) {
    const errors = budget ? compareTypeBudget(scan.packages, budget) : [];
    console.log(
      JSON.stringify(
        { ok: errors.length === 0, totals: scan.totals, packages: scan.packages, errors },
        null,
        2,
      ),
    );
    process.exit(errors.length === 0 ? 0 : 1);
  }

  console.log(formatTable(scan.packages, budget));

  if (updateMode) {
    if (budget) {
      const regressions = compareTypeBudget(scan.packages, budget);
      if (regressions.length > 0) {
        console.error(
          `\n[type-gate] refusing to update budget; regressions:\n  - ${regressions.join("\n  - ")}`,
        );
        process.exit(1);
      }
    }
    const next: TypeSafetyBudget = {
      note: "Ratchet baseline for `bun run type:gate`. Actionable `any`, `total` (`any + unknown`), `doubleCast`, `unsafeCast`, and `recordAny` may only go DOWN. Update with `bun run type:gate --update`.",
      totals: scan.totals,
      packages: scan.packages,
    };
    await Bun.write(TYPE_BUDGET_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(
      `\n[type-gate] budget updated: any=${next.totals.any}, unknown=${next.totals.unknown}, total=${next.totals.total}, doubleCast=${next.totals.doubleCast}.`,
    );
    process.exit(0);
  }

  const errors: string[] = [];
  if (!budget) {
    errors.push(
      `missing ${relative(ROOT, TYPE_BUDGET_PATH)} (run \`bun run type:gate --update\` to create)`,
    );
  } else {
    errors.push(...compareTypeBudget(scan.packages, budget));
  }

  if (errors.length > 0) {
    console.error(`\n[type-gate] FAILED:\n  - ${errors.join("\n  - ")}`);
    process.exit(1);
  }

  const lowered =
    budget &&
    (scan.totals.any < budget.totals.any ||
      scan.totals.total < budget.totals.total ||
      scan.totals.doubleCast < budget.totals.doubleCast);
  console.log(
    `\n[type-gate] OK: any=${scan.totals.any}/${budget!.totals.any}, total=${scan.totals.total}/${budget!.totals.total}, doubleCast=${scan.totals.doubleCast}/${budget!.totals.doubleCast}.` +
      (lowered
        ? " Counts decreased — run `bun run type:gate --update` to lock in progress."
        : ""),
  );
  process.exit(0);
}
