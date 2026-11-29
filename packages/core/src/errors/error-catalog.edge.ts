/**
 * Compact Edge error catalog stub (ADR-021).
 *
 * Selected automatically by `bunest build --preset=cloudflare` and
 * `bunest build --preset=deno-deploy` to omit multi-paragraph AI remediation
 * prose (~10 KB minified) while preserving every `BUNEST_E*` code, title,
 * docs URL, `getErrorCatalogEntry`, `toBunestErrorReport`, and
 * `formatBunestErrorForAgent`.
 */

export interface BunestErrorCatalogEntry {
  readonly code: string;
  readonly name: string;
  readonly title: string;
  readonly summary: string;
  readonly fixes: readonly string[];
  readonly example?: string;
  readonly docsUrl?: string;
}

export const BUNEST_ERROR_DOCS_BASE_URL =
  "https://nctuanit.github.io/bunest/faq/common-errors";

export function getErrorDocsUrl(code: string): string {
  return `${BUNEST_ERROR_DOCS_BASE_URL}#${code.toLowerCase()}`;
}

const EMPTY_FIXES: readonly string[] = /* @__PURE__ */ Object.freeze([]);

const COMPACT_CATALOG = {
  BUNEST_E001: ["UnknownDependency", "Unknown dependency"],
  BUNEST_E002: ["CircularDependency", "Circular dependency"],
  BUNEST_E003: ["ScopeLeak", "Scope leak"],
  BUNEST_E004: ["AmbiguousProvider", "Ambiguous provider"],
  BUNEST_E005: ["InvalidModule", "Invalid module"],
  BUNEST_E006: ["DuplicateProvider", "Duplicate provider"],
  BUNEST_E007: ["InvalidExport", "Invalid export"],
  BUNEST_E060: ["ServerlessColdStart", "Serverless cold-start bootstrap failed or timed out"],
  BUNEST_E061: ["ServerlessUnsupportedRuntime", "API or feature is unavailable in this serverless/edge runtime"],
  BUNEST_E062: ["ServerlessBindingNotFound", "Serverless environment binding not found"],
  BUNEST_E063: ["ServerlessTriggerNotFound", "Serverless trigger handler not found"],
  BUNEST_E064: ["LambdaRuntimeApi", "AWS Lambda Custom Runtime API error"],
  BUNEST_E065: ["ServerlessDeadlineExceeded", "Serverless invocation deadline exceeded"],
  BUNEST_E101: ["DuplicateRoute", "Duplicate route"],
  BUNEST_E102: ["InvalidController", "Invalid controller"],
  BUNEST_E103: ["InvalidRoute", "Invalid route"],
  BUNEST_E201: ["WorkerSpawn", "Worker failed to start"],
  BUNEST_E202: ["WorkerTimeout", "Worker task timed out"],
  BUNEST_E203: ["WorkerPoolSaturated", "Worker pool queue saturated"],
  BUNEST_E204: ["WorkerTerminated", "Worker terminated unexpectedly"],
  BUNEST_E205: ["WorkerTaskNotFound", "Worker task handler not found"],
} as const;

export type BunestErrorCode = keyof typeof COMPACT_CATALOG;

export const BUNEST_ERROR_CATALOG: Readonly<
  Record<BunestErrorCode, BunestErrorCatalogEntry>
> = Object.fromEntries(
  Object.entries(COMPACT_CATALOG).map(([code, [stem, title]]) => [
    code,
    {
      code,
      name: `${stem}Exception`,
      title,
      summary: title,
      fixes: EMPTY_FIXES,
      docsUrl: getErrorDocsUrl(code),
    },
  ]),
) as Record<BunestErrorCode, BunestErrorCatalogEntry>;

export function isBunestErrorCode(value: unknown): value is BunestErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(BUNEST_ERROR_CATALOG, value)
  );
}

export function getErrorCatalogEntry(
  code: string,
): BunestErrorCatalogEntry | undefined {
  return isBunestErrorCode(code) ? BUNEST_ERROR_CATALOG[code] : undefined;
}

export interface BunestErrorReport {
  readonly code: string;
  readonly name: string;
  readonly title: string;
  readonly message: string;
  readonly fixes: readonly string[];
  readonly docs: string;
  readonly details: Readonly<Record<string, unknown>>;
}

const OMITTED_DETAIL_KEYS = new Set(["stack", "message", "name", "code"]);

function toJsonSafe(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return value;
  if (t === "bigint" || t === "symbol") return String(value);
  if (t === "function") return (value as { name?: string }).name || "<anonymous>";
  if (depth > 4) return "[…]";
  if (Array.isArray(value)) return value.map((v) => toJsonSafe(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = toJsonSafe(v, depth + 1);
  }
  return out;
}

export function toBunestErrorReport(
  error: unknown,
): BunestErrorReport | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  const entryObj = typeof code === "string" ? getErrorCatalogEntry(code) : undefined;
  if (!entryObj) return undefined;

  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(error)) {
    if (OMITTED_DETAIL_KEYS.has(key)) continue;
    if (key === "details" && value && typeof value === "object") {
      Object.assign(details, toJsonSafe(value) as Record<string, unknown>);
      continue;
    }
    details[key] = toJsonSafe(value);
  }

  return {
    code: entryObj.code,
    name: entryObj.name,
    title: entryObj.title,
    message: String((error as { message?: unknown }).message ?? ""),
    fixes: entryObj.fixes,
    docs: getErrorDocsUrl(entryObj.code),
    details,
  };
}

export function formatBunestErrorForAgent(error: unknown): string {
  const report = toBunestErrorReport(error);
  if (!report) {
    if (error instanceof Error) return `${error.name}: ${error.message}`;
    return String(error);
  }
  const firstLine = report.message.split("\n")[0] ?? report.message;
  return `[${report.code}] ${report.title}: ${firstLine}\n  docs: ${report.docs}`;
}
