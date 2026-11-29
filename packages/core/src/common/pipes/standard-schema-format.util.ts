import type { ValidationErrorDetail } from "../exceptions/http.exception";
import type {
  StandardSchemaV1Issue,
  StandardSchemaV1PathSegment,
} from "../interfaces/standard-schema.interface";

function extractSegmentKey(
  segment: PropertyKey | StandardSchemaV1PathSegment,
): string | number {
  const raw =
    typeof segment === "object" && segment !== null && "key" in segment
      ? segment.key
      : segment;
  if (typeof raw === "number") {
    return raw;
  }
  if (typeof raw === "symbol") {
    return raw.description ?? String(raw);
  }
  return String(raw);
}

/**
 * Formats an array of path segments (primitives or Standard Schema v1 `{ key }` objects)
 * into ADR-009 dot/bracket field paths (e.g. `["address", "zipCode"]` -> `"address.zipCode"`,
 * `[{ key: "items" }, { key: 0 }, { key: "quantity" }]` -> `"items[0].quantity"`).
 */
export function formatStandardSchemaPath(
  path:
    | ReadonlyArray<PropertyKey | StandardSchemaV1PathSegment>
    | string
    | undefined,
  fallbackField: string,
): string {
  if (typeof path === "string") {
    return path.length > 0 ? path : fallbackField;
  }
  if (!Array.isArray(path) || path.length === 0) {
    return fallbackField;
  }

  let formatted = "";
  for (let i = 0; i < path.length; i++) {
    const key = extractSegmentKey(path[i]!);
    if (typeof key === "number") {
      formatted += `[${key}]`;
    } else if (formatted.length === 0) {
      formatted = key;
    } else {
      formatted += `.${key}`;
    }
  }

  return formatted.length > 0 ? formatted : fallbackField;
}

export interface NormalizedIssueEntry {
  readonly path?:
    | ReadonlyArray<PropertyKey | StandardSchemaV1PathSegment>
    | string
    | undefined;
  readonly message?: string | undefined;
  readonly code?: string | undefined;
}

/**
 * Groups normalized schema issues into Bunest's ADR-009 `ValidationErrorDetail[]`
 * with deterministic constraint key deduplication (`<code>`, `<code>_2`, ...).
 */
export function groupSchemaIssuesToDetails(
  issues: readonly NormalizedIssueEntry[],
  fallbackField: string,
  defaultConstraintCode: string,
): ValidationErrorDetail[] {
  const byField = new Map<string, Record<string, string>>();

  for (let i = 0; i < issues.length; i++) {
    const issue = issues[i]!;
    const field = formatStandardSchemaPath(issue.path, fallbackField);
    const baseCode =
      typeof issue.code === "string" && issue.code.length > 0
        ? issue.code
        : defaultConstraintCode;
    const message =
      typeof issue.message === "string" && issue.message.length > 0
        ? issue.message
        : "Invalid value";

    let constraints = byField.get(field);
    if (!constraints) {
      constraints = {};
      byField.set(field, constraints);
    }

    let constraintKey = baseCode;
    let suffix = 2;
    while (Object.hasOwn(constraints, constraintKey)) {
      constraintKey = `${baseCode}_${suffix}`;
      suffix += 1;
    }
    constraints[constraintKey] = message;
  }

  const details: ValidationErrorDetail[] = [];
  for (const [field, constraints] of byField.entries()) {
    details.push({
      field,
      constraints,
      messages: Object.values(constraints),
    });
  }
  return details;
}

/**
 * Flattens Standard Schema v1 issues into Bunest's ADR-009 `ValidationErrorDetail[]`.
 */
export function formatStandardSchemaIssues(
  issues: readonly StandardSchemaV1Issue[],
  fallbackField: string,
): ValidationErrorDetail[] {
  if (issues.length === 0) {
    return [
      {
        field: fallbackField,
        constraints: { standardSchema: "Validation failed" },
        messages: ["Validation failed"],
      },
    ];
  }

  return groupSchemaIssuesToDetails(issues, fallbackField, "standardSchema");
}
