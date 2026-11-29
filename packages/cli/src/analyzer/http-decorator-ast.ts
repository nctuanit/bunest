import { HttpStatus } from "@bunest/core";
import {
  Node,
  SyntaxKind,
  type BunestObjectLiteralExpression,
  type Decorator,
  type Expression,
} from "../ast";

const REQUEST_METHOD_ENUM_MAP: Readonly<Record<string, string>> = {
  "0": "GET",
  "1": "POST",
  "2": "PUT",
  "3": "DELETE",
  "4": "PATCH",
  "5": "ALL",
  "6": "OPTIONS",
  "7": "HEAD",
  "8": "SEARCH",
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  DELETE: "DELETE",
  PATCH: "PATCH",
  ALL: "ALL",
  OPTIONS: "OPTIONS",
  HEAD: "HEAD",
  SEARCH: "SEARCH",
};

const SECURITY_OPTION_KEYS = [
  "bearerAuth",
  "basicAuth",
  "apiKey",
  "security",
  "oauth2",
  "cookieAuth",
] as const;

function unwrapExpr(expr: Expression | undefined): Expression | undefined {
  let current = expr;
  while (current) {
    if (
      Node.isParenthesizedExpression(current) ||
      Node.isAsExpression(current) ||
      Node.isSatisfiesExpression(current)
    ) {
      current = current.getExpression();
    } else {
      break;
    }
  }
  return current;
}

export function getObjectLiteralProp(
  obj: Expression | undefined,
  propName: string,
): Expression | undefined {
  const u = unwrapExpr(obj);
  if (!u || !Node.isObjectLiteralExpression(u)) return undefined;
  const prop = u.getProperty(propName);
  if (!prop || !Node.isPropertyAssignment(prop)) return undefined;
  return unwrapExpr(prop.getInitializer());
}

export function extractStringLiteralValue(
  expr: Expression | undefined,
): string | undefined {
  const u = unwrapExpr(expr);
  if (!u) return undefined;
  if (Node.isStringLiteral(u) || Node.isNoSubstitutionTemplateLiteral(u)) {
    return u.getLiteralValue();
  }
  return undefined;
}

export function extractBooleanLiteralValue(
  expr: Expression | undefined,
): boolean | undefined {
  const u = unwrapExpr(expr);
  if (!u) return undefined;
  const kind = u.getKind();
  if (kind === SyntaxKind.TrueKeyword) return true;
  if (kind === SyntaxKind.FalseKeyword) return false;
  return undefined;
}

export function extractStringArrayOrSingle(expr: Expression | undefined): {
  readonly values: string[];
  readonly computed: boolean;
} {
  const u = unwrapExpr(expr);
  if (!u) return { values: [], computed: false };
  const single = extractStringLiteralValue(u);
  if (single !== undefined) {
    return { values: [single], computed: false };
  }
  if (Node.isArrayLiteralExpression(u)) {
    const values: string[] = [];
    let computed = false;
    for (const el of u.getElements()) {
      const s = extractStringLiteralValue(el as Expression | undefined);
      if (s !== undefined) {
        values.push(s);
      } else {
        computed = true;
      }
    }
    return { values, computed };
  }
  return { values: [], computed: true };
}

export function extractArrayExpressions(
  expr: Expression | undefined,
): Expression[] {
  const u = unwrapExpr(expr);
  if (!u || !Node.isArrayLiteralExpression(u)) return [];
  return u.getElements() as Expression[];
}

export function extractRequestMethodFromExpr(
  expr: Expression | undefined,
): string {
  const u = unwrapExpr(expr);
  if (!u) return "GET";
  const text = u
    .getText()
    .replace(/^.*\./, "")
    .replace(/^['"]|['"]$/g, "")
    .toUpperCase();
  return REQUEST_METHOD_ENUM_MAP[text] ?? "GET";
}

/**
 * Parses a numeric HTTP status code or `HttpStatus.<MEMBER>` reference into a number.
 */
export function parseHttpStatusToken(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d{3}$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : undefined;
  }
  const enumMatch = /^(?:[A-Za-z_$][\w$]*\.)*HttpStatus\.([A-Z0-9_]+)$/.exec(
    trimmed,
  );
  if (enumMatch) {
    const key = enumMatch[1]!;
    const val = (HttpStatus as unknown as Record<string, unknown>)[key];
    if (typeof val === "number") return val;
  }
  return undefined;
}

export function extractHttpStatusFromExpr(
  expr: Expression | undefined,
): number | undefined {
  const u = unwrapExpr(expr);
  if (!u) return undefined;
  if (Node.isNumericLiteral(u)) {
    return u.getLiteralValue();
  }
  return parseHttpStatusToken(u.getText());
}

function isTruthyOptionValue(expr: Expression | undefined): boolean {
  const u = unwrapExpr(expr);
  if (!u) return false;
  const kind = u.getKind();
  if (
    kind === SyntaxKind.FalseKeyword ||
    kind === SyntaxKind.NullKeyword ||
    kind === SyntaxKind.UndefinedKeyword
  ) {
    return false;
  }
  const str = extractStringLiteralValue(u);
  if (str !== undefined) return str.trim().length > 0;
  if (Node.isArrayLiteralExpression(u)) return u.getElements().length > 0;
  if (Node.isObjectLiteralExpression(u)) return u.getProperties().length > 0;
  return u.getText().trim() !== "undefined";
}

function hasTruthySecurityOption(
  optionsObj: BunestObjectLiteralExpression | undefined,
): boolean {
  if (!optionsObj) return false;
  for (const key of SECURITY_OPTION_KEYS) {
    if (isTruthyOptionValue(getObjectLiteralProp(optionsObj, key))) {
      return true;
    }
  }
  return false;
}

function extractTagListFromOptions(
  optionsObj: BunestObjectLiteralExpression | undefined,
): string[] {
  if (!optionsObj) return [];
  const tags: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => {
    const trimmed = t.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      tags.push(trimmed);
    }
  };
  const singleTag = extractStringLiteralValue(
    getObjectLiteralProp(optionsObj, "tag"),
  );
  if (singleTag !== undefined) push(singleTag);
  const multiTags = extractStringArrayOrSingle(
    getObjectLiteralProp(optionsObj, "tags"),
  );
  for (const t of multiTags.values) push(t);
  return tags;
}

export interface ParsedControllerDecoratorAst {
  readonly prefixes: string[];
  readonly computedPath?: Expression;
  readonly optionsObj?: BunestObjectLiteralExpression;
  readonly tags: string[];
  readonly version?: string[];
  readonly scope?: Expression;
  readonly deprecated?: boolean;
  readonly isPublic?: boolean;
  readonly guards: Expression[];
  readonly pipes: Expression[];
  readonly interceptors: Expression[];
  readonly filters: Expression[];
  readonly hasSecurity: boolean;
  readonly hasGuardsOrSecurity: boolean;
}

/**
 * Parses all `@Controller(...)` overloads:
 * - `@Controller()`
 * - `@Controller("prefix")` / `@Controller(["a", "b"])`
 * - `@Controller({ path, version, scope, tag, tags, guards, pipes, interceptors, filters, ... })`
 * - `@Controller("prefix", { version, scope, tag, tags, guards, pipes, interceptors, filters, ... })`
 */
export function extractControllerDecoratorAst(
  dec: Decorator,
): ParsedControllerDecoratorAst {
  const args = dec.getArguments();
  const arg0 = unwrapExpr(args[0] as Expression | undefined);
  const arg1 = unwrapExpr(args[1] as Expression | undefined);

  let prefixes: string[] = [""];
  let computedPath: Expression | undefined;
  let optionsObj: BunestObjectLiteralExpression | undefined;

  if (arg0) {
    if (Node.isObjectLiteralExpression(arg0)) {
      optionsObj = arg0;
      const pathProp = getObjectLiteralProp(arg0, "path");
      if (pathProp) {
        const parsed = extractStringArrayOrSingle(pathProp);
        if (parsed.computed) computedPath = pathProp;
        if (parsed.values.length > 0) prefixes = parsed.values;
      }
    } else {
      const parsed = extractStringArrayOrSingle(arg0);
      if (parsed.computed) computedPath = arg0;
      if (parsed.values.length > 0) prefixes = parsed.values;
      if (arg1 && Node.isObjectLiteralExpression(arg1)) {
        optionsObj = arg1;
      }
    }
  }

  const verExpr = getObjectLiteralProp(optionsObj, "version");
  const parsedVer = extractStringArrayOrSingle(verExpr);
  const guards = extractArrayExpressions(
    getObjectLiteralProp(optionsObj, "guards"),
  );
  const hasSecurity = hasTruthySecurityOption(optionsObj);
  const isPublic =
    extractBooleanLiteralValue(getObjectLiteralProp(optionsObj, "public")) ??
    extractBooleanLiteralValue(getObjectLiteralProp(optionsObj, "isPublic"));

  return {
    prefixes,
    computedPath,
    optionsObj,
    tags: extractTagListFromOptions(optionsObj),
    version: parsedVer.values.length > 0 ? parsedVer.values : undefined,
    scope: getObjectLiteralProp(optionsObj, "scope"),
    deprecated: extractBooleanLiteralValue(
      getObjectLiteralProp(optionsObj, "deprecated"),
    ),
    isPublic,
    guards,
    pipes: extractArrayExpressions(getObjectLiteralProp(optionsObj, "pipes")),
    interceptors: extractArrayExpressions(
      getObjectLiteralProp(optionsObj, "interceptors"),
    ),
    filters: extractArrayExpressions(
      getObjectLiteralProp(optionsObj, "filters"),
    ),
    hasSecurity,
    hasGuardsOrSecurity: guards.length > 0 || hasSecurity,
  };
}

export interface ParsedRouteDecoratorAst {
  readonly paths: string[];
  readonly computedPath?: Expression;
  readonly optionsObj?: BunestObjectLiteralExpression;
  readonly summary?: string;
  readonly description?: string;
  readonly tags: string[];
  readonly status?: number;
  readonly deprecated?: boolean;
  readonly isPublic?: boolean;
  readonly version?: string[];
  readonly methodExpr?: Expression;
  readonly guards: Expression[];
  readonly pipes: Expression[];
  readonly interceptors: Expression[];
  readonly filters: Expression[];
  readonly hasSecurity: boolean;
  readonly hasGuardsOrSecurity: boolean;
}

/**
 * Parses all HTTP route decorator overloads (`@Get`, `@Post`, `@Put`, `@Patch`,
 * `@Delete`, `@Options`, `@Head`, `@All`, `@Sse`, `@RequestMapping`, etc.):
 * - `@Get()`
 * - `@Get("path")` / `@Get(["a", "b"])`
 * - `@Get({ path?, summary?, description?, tag?, tags?, status?, httpCode?, deprecated?, version?, guards?, pipes?, interceptors?, filters?, ... })`
 * - `@Get("path", { summary?, description?, tag?, tags?, status?, httpCode?, deprecated?, version?, guards?, pipes?, interceptors?, filters?, ... })`
 */
export function extractRouteDecoratorAst(
  dec: Decorator,
): ParsedRouteDecoratorAst {
  const args = dec.getArguments();
  const arg0 = unwrapExpr(args[0] as Expression | undefined);
  const arg1 = unwrapExpr(args[1] as Expression | undefined);

  let paths: string[] = [""];
  let computedPath: Expression | undefined;
  let optionsObj: BunestObjectLiteralExpression | undefined;

  if (arg0) {
    if (Node.isObjectLiteralExpression(arg0)) {
      optionsObj = arg0;
      const pathProp = getObjectLiteralProp(arg0, "path");
      if (pathProp) {
        const parsed = extractStringArrayOrSingle(pathProp);
        if (parsed.computed) computedPath = pathProp;
        if (parsed.values.length > 0) paths = parsed.values;
      }
    } else {
      const parsed = extractStringArrayOrSingle(arg0);
      if (parsed.computed) computedPath = arg0;
      if (parsed.values.length > 0) paths = parsed.values;
      if (arg1 && Node.isObjectLiteralExpression(arg1)) {
        optionsObj = arg1;
      }
    }
  }

  const httpCodeExpr = getObjectLiteralProp(optionsObj, "httpCode");
  const statusExpr = getObjectLiteralProp(optionsObj, "status");
  const status =
    extractHttpStatusFromExpr(httpCodeExpr) ??
    extractHttpStatusFromExpr(statusExpr);

  const verExpr = getObjectLiteralProp(optionsObj, "version");
  const parsedVer = extractStringArrayOrSingle(verExpr);
  const guards = extractArrayExpressions(
    getObjectLiteralProp(optionsObj, "guards"),
  );
  const hasSecurity = hasTruthySecurityOption(optionsObj);
  const isPublic =
    extractBooleanLiteralValue(getObjectLiteralProp(optionsObj, "public")) ??
    extractBooleanLiteralValue(getObjectLiteralProp(optionsObj, "isPublic"));

  return {
    paths,
    computedPath,
    optionsObj,
    summary: extractStringLiteralValue(
      getObjectLiteralProp(optionsObj, "summary"),
    ),
    description: extractStringLiteralValue(
      getObjectLiteralProp(optionsObj, "description"),
    ),
    tags: extractTagListFromOptions(optionsObj),
    status,
    deprecated: extractBooleanLiteralValue(
      getObjectLiteralProp(optionsObj, "deprecated"),
    ),
    isPublic,
    version: parsedVer.values.length > 0 ? parsedVer.values : undefined,
    methodExpr: getObjectLiteralProp(optionsObj, "method"),
    guards,
    pipes: extractArrayExpressions(getObjectLiteralProp(optionsObj, "pipes")),
    interceptors: extractArrayExpressions(
      getObjectLiteralProp(optionsObj, "interceptors"),
    ),
    filters: extractArrayExpressions(
      getObjectLiteralProp(optionsObj, "filters"),
    ),
    hasSecurity,
    hasGuardsOrSecurity: guards.length > 0 || hasSecurity,
  };
}

function shortDecName(dec: Decorator): string {
  const n = dec.getName();
  const dot = n.lastIndexOf(".");
  return dot >= 0 ? n.slice(dot + 1) : n;
}

export function extractApiTagsFromDecorators(
  decs: readonly Decorator[],
): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const dec of decs) {
    if (shortDecName(dec) !== "ApiTags") continue;
    for (const arg of dec.getArguments()) {
      const parsed = extractStringArrayOrSingle(arg as Expression | undefined);
      for (const t of parsed.values) {
        const trimmed = t.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          tags.push(trimmed);
        }
      }
    }
  }
  return tags;
}

export function extractApiOperationFromDecorators(
  decs: readonly Decorator[],
): {
  readonly summary?: string;
  readonly description?: string;
  readonly deprecated?: boolean;
} {
  let summary: string | undefined;
  let description: string | undefined;
  let deprecated: boolean | undefined;
  for (const dec of decs) {
    if (shortDecName(dec) !== "ApiOperation") continue;
    const arg0 = dec.getArguments()[0] as Expression | undefined;
    const s = extractStringLiteralValue(getObjectLiteralProp(arg0, "summary"));
    const d = extractStringLiteralValue(
      getObjectLiteralProp(arg0, "description"),
    );
    const dep = extractBooleanLiteralValue(
      getObjectLiteralProp(arg0, "deprecated"),
    );
    if (s !== undefined) summary = s;
    if (d !== undefined) description = d;
    if (dep !== undefined) deprecated = dep;
  }
  return { summary, description, deprecated };
}

export function extractHttpCodeFromDecorators(
  decs: readonly Decorator[],
): number | undefined {
  for (const dec of decs) {
    if (shortDecName(dec) !== "HttpCode") continue;
    const val = extractHttpStatusFromExpr(
      dec.getArguments()[0] as Expression | undefined,
    );
    if (val !== undefined) return val;
  }
  return undefined;
}

export function extractVersionFromDecorators(
  decs: readonly Decorator[],
): string[] | undefined {
  const dec = decs.find((d) => shortDecName(d) === "Version");
  if (!dec) return undefined;
  const parsed = extractStringArrayOrSingle(
    dec.getArguments()[0] as Expression | undefined,
  );
  return parsed.values.length > 0 ? parsed.values : undefined;
}
