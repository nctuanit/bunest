import { HttpStatus, cond } from "@bunest/core/common";
import {
  dirname,
  existsSyncPath,
  join,
  readDirSyncNames,
  readTextSync,
  resolve,
  statSyncPath,
} from "@bunest/core";
import * as vscode from "vscode";
import type { ExtractedRouteEntry } from "@bunest/cli";
import type { BunestWorkspaceIndex } from "../workspace/workspace-index";

export interface RouteParamSpec {
  readonly name: string;
  readonly location: "path" | "query" | "header";
  readonly type: string;
  readonly required: boolean;
  readonly defaultValue: string;
  readonly description?: string;
  readonly enumValues?: readonly string[];
}

export interface DtoFieldSpec {
  readonly name: string;
  readonly type: "string" | "number" | "boolean" | "array" | "object" | "enum";
  readonly rawType: string;
  readonly required: boolean;
  readonly example: unknown;
  readonly description?: string;
  readonly constraints: readonly string[];
  readonly enumValues?: readonly string[];
}

export interface ExtractedRouteMeta {
  readonly summary?: string;
  readonly description?: string;
  readonly operationId?: string;
  readonly statusCode?: number;
  readonly deprecated?: boolean;
  readonly apiExclude?: boolean;
  readonly version?: string;
  readonly tags: readonly string[];
  readonly isGuarded: boolean;
  readonly decoratorStartLine1?: number;
}

export interface ExtractedRouteSchema {
  readonly key: string;
  readonly method: string;
  readonly path: string;
  readonly controllerName: string;
  readonly handlerName: string;
  readonly summary?: string;
  readonly description?: string;
  readonly statusCode?: number;
  readonly deprecated?: boolean;
  readonly version?: string;
  readonly tags: readonly string[];
  readonly isGuarded: boolean;
  readonly pathParams: readonly RouteParamSpec[];
  readonly queryParams: readonly RouteParamSpec[];
  readonly headerParams: readonly RouteParamSpec[];
  readonly bodyTypeName?: string;
  readonly bodyFields: readonly DtoFieldSpec[];
  readonly bodySampleJson: string;
  readonly responseTypeText: string;
}

const ROUTE_DECORATOR_NAMES = new Set([
  "Get",
  "Post",
  "Put",
  "Patch",
  "Delete",
  "Options",
  "Head",
  "All",
  "Search",
  "Propfind",
  "Proppatch",
  "Mkcol",
  "Copy",
  "Move",
  "Lock",
  "Unlock",
  "QueryMethod",
  "Sse",
  "RequestMapping",
]);

const HTTP_STATUS_MAP: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(HttpStatus).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number",
  ),
);

const GUARD_DECORATOR_NAMES = new Set([
  "UseGuards",
  "Authenticate",
  "ApiBearerAuth",
  "ApiBasicAuth",
  "ApiSecurity",
  "ApiOAuth2",
  "ApiCookieAuth",
  "Roles",
]);

export function readSourceSafe(filePath: string): string | undefined {
  // Prefer open editor buffer (includes unsaved edits)
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.uri.scheme === "file" && doc.uri.fsPath === filePath) {
      return doc.getText();
    }
  }
  try {
    if (existsSyncPath(filePath)) {
      return readTextSync(filePath);
    }
  } catch {
    // ignore
  }
  return undefined;
}

/**
 * Resolves a TypeScript import specifier relative to `fromFile` (`.ts`, `/index.ts`).
 */
function resolveRelativeTsFile(
  fromFile: string,
  specifier: string,
): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
  ];
  for (const c of candidates) {
    if (existsSyncPath(c)) return c;
  }
  return undefined;
}

/**
 * Finds the matching closing delimiter starting at `openIdx`, skipping strings & comments.
 */
function findMatchingDelimiter(
  source: string,
  openIdx: number,
  openCh: string,
  closeCh: string,
): number {
  if (source[openIdx] !== openCh) return -1;
  let depth = 0;
  let i = openIdx;
  const n = source.length;
  while (i < n) {
    const ch = source[i]!;
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      i++;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          i += 2;
          continue;
        }
        if (source[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * Extracts a balanced `{ ... }` block starting at `openBraceIdx`.
 */
function extractBalancedBlock(
  source: string,
  openBraceIdx: number,
): string | undefined {
  const closeIdx = findMatchingDelimiter(source, openBraceIdx, "{", "}");
  if (closeIdx === -1) return undefined;
  return source.slice(openBraceIdx + 1, closeIdx);
}

/**
 * Splits a top-level comma-separated list while respecting quotes, comments, and nested brackets.
 */
function splitTopLevelParams(raw: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;
  const n = raw.length;
  let i = 0;

  while (i < n) {
    const ch = raw[i]!;
    if (ch === "/" && raw[i + 1] === "/") {
      while (i < n && raw[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "*") {
      i += 2;
      while (i < n && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      cur += ch;
      i++;
      while (i < n) {
        const sc = raw[i]!;
        if (sc === "\\" && i + 1 < n) {
          cur += raw.slice(i, i + 2);
          i += 2;
          continue;
        }
        cur += sc;
        i++;
        if (sc === q) break;
      }
      continue;
    }
    if (ch === "=" && raw[i + 1] === ">") {
      cur += "=>";
      i += 2;
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "{") braceDepth++;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "<") angleDepth++;
    else if (ch === ">") angleDepth = Math.max(0, angleDepth - 1);

    const depth = parenDepth + braceDepth + bracketDepth + angleDepth;
    if (ch === "," && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
    i++;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

interface ParsedDecoratorCall {
  readonly name: string;
  readonly rawArgs: string;
  readonly args: readonly string[];
  readonly startOffset: number;
  readonly endOffset: number;
}

/**
 * Parses all top-level `@Name(...)` decorator calls in a decorator block snippet.
 */
function parseDecoratorsInBlock(
  block: string,
  baseOffset = 0,
): ParsedDecoratorCall[] {
  const calls: ParsedDecoratorCall[] = [];
  const n = block.length;
  let i = 0;

  while (i < n) {
    const ch = block[i]!;
    if (ch === "/" && block[i + 1] === "/") {
      i += 2;
      while (i < n && block[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && block[i + 1] === "*") {
      i += 2;
      while (i < n && !(block[i] === "*" && block[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      i++;
      while (i < n) {
        if (block[i] === "\\" && i + 1 < n) {
          i += 2;
          continue;
        }
        if (block[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "@") {
      const start = i;
      i++;
      const nameMatch = /^([A-Za-z_$][A-Za-z0-9_$.]*)/.exec(block.slice(i));
      if (!nameMatch) continue;
      const fullName = nameMatch[1]!;
      const shortName = fullName.split(".").pop() ?? fullName;
      i += fullName.length;
      while (i < n && /\s/.test(block[i]!)) i++;

      let rawArgs = "";
      let end = i;
      if (block[i] === "(") {
        const closeParen = findMatchingDelimiter(block, i, "(", ")");
        if (closeParen !== -1) {
          rawArgs = block.slice(i + 1, closeParen);
          end = closeParen + 1;
          i = end;
        }
      }
      calls.push({
        name: shortName,
        rawArgs,
        args: rawArgs.trim() ? splitTopLevelParams(rawArgs) : [],
        startOffset: baseOffset + start,
        endOffset: baseOffset + end,
      });
      continue;
    }
    i++;
  }

  return calls;
}

/**
 * Extracts a string literal value from a TS expression (e.g. `"todos"`, `'todos'`, `` `todos` ``).
 */
function parseStringLiteralExpr(expr: string | undefined): string | undefined {
  if (!expr) return undefined;
  const trimmed = expr.trim();
  if (trimmed.length < 2) return undefined;
  const q = trimmed[0]!;
  if ((q === '"' || q === "'" || q === "`") && trimmed[trimmed.length - 1] === q) {
    if (q === "`" && trimmed.includes("${")) return undefined;
    return trimmed
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\(['"`\\])/g, "$1");
  }
  return undefined;
}

/**
 * Extracts string literal items from a string or array literal expression (`"a"` or `["a", "b"]`).
 */
function parseStringOrArrayExpr(expr: string | undefined): string[] {
  if (!expr) return [];
  const trimmed = expr.trim();
  const single = parseStringLiteralExpr(trimmed);
  if (single !== undefined) return [single];
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const out: string[] = [];
    for (const item of splitTopLevelParams(trimmed.slice(1, -1))) {
      const s = parseStringLiteralExpr(item);
      if (s !== undefined) out.push(s);
    }
    return out;
  }
  return [];
}

/**
 * Resolves a numeric HTTP status code from a numeric literal (`204`) or `HttpStatus.<NAME>` (`HttpStatus.NO_CONTENT`).
 */
export function resolveHttpStatusExpression(
  expr: string | undefined,
): number | undefined {
  if (!expr) return undefined;
  const trimmed = expr.trim().replace(/\s+as\s+[\s\S]+$/, "").trim();
  if (/^\d{3}$/.test(trimmed)) {
    return Number(trimmed);
  }
  const enumMatch = /^(?:[A-Za-z_$][A-Za-z0-9_$]*\.)*HttpStatus\.([A-Z0-9_]+)$/.exec(
    trimmed,
  );
  if (enumMatch?.[1]) {
    return HTTP_STATUS_MAP[enumMatch[1]];
  }
  return undefined;
}

/**
 * Extracts top-level `key: value` pairs from an object literal expression `{ ... }`.
 * Nested objects (e.g. `responses: { 404: { description: "..." } }`) stay intact as raw values
 * so nested keys never collide with top-level options.
 */
function parseTopLevelObjectProperties(
  expr: string | undefined,
): Map<string, string> | undefined {
  if (!expr) return undefined;
  const trimmed = expr.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return undefined;
  const props = new Map<string, string>();
  const entries = splitTopLevelParams(trimmed.slice(1, -1));
  for (const entry of entries) {
    const cleaned = entry.trim();
    if (!cleaned || cleaned.startsWith("...")) continue;
    // Match `key: value` or `"key": value` (not shorthand without colon)
    const m = /^(['"]?)([A-Za-z_$][A-Za-z0-9_$]*)\1\s*:\s*([\s\S]+)$/.exec(
      cleaned,
    );
    if (m?.[2] && m[3] !== undefined) {
      props.set(m[2], m[3].trim());
    }
  }
  return props;
}

/**
 * Checks whether a `guards`, `bearerAuth`, or `security` option value denotes an active guard/auth requirement.
 */
function hasActiveSecurityOption(props: ReadonlyMap<string, string>): boolean {
  const bearer = props.get("bearerAuth")?.trim();
  if (bearer !== undefined && bearer !== "false" && bearer !== "undefined") {
    if (bearer === "true") return true;
    const str = parseStringLiteralExpr(bearer);
    if (str && str.length > 0) return true;
  }

  const security = props.get("security")?.trim();
  if (security !== undefined && security !== "false" && security !== "undefined") {
    if (parseStringLiteralExpr(security)) return true;
    if (security.startsWith("{") && security.slice(1, -1).trim().length > 0) {
      return true;
    }
    if (security.startsWith("[") && security.slice(1, -1).trim().length > 0) {
      return true;
    }
  }

  const guards = props.get("guards")?.trim();
  if (guards !== undefined && guards.startsWith("[") && guards.endsWith("]")) {
    if (splitTopLevelParams(guards.slice(1, -1)).length > 0) {
      return true;
    }
  }

  return false;
}

/**
 * Extracts the exact decorator block immediately attached to `class <controllerName>`,
 * stopping at any prior statement boundary (`}`, `;`) so decorators from earlier classes never bleed in.
 */
function extractClassDecoratorCalls(
  source: string,
  controllerName: string,
): ParsedDecoratorCall[] {
  const escaped = controllerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const classRe = new RegExp(
    `\\b(?:export\\s+)?(?:default\\s+)?(?:abstract\\s+)?class\\s+${escaped}\\b`,
  );
  const m = classRe.exec(source);
  if (!m) return [];

  const classStart = m.index;
  const searchStart = Math.max(0, classStart - 2000);
  const prefix = source.slice(searchStart, classStart);

  // Trim everything up to the last top-level statement terminator (`}` or `;`) outside parens/braces/strings
  let lastBoundary = -1;
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let i = 0;
  while (i < prefix.length) {
    const ch = prefix[i]!;
    if (ch === "/" && prefix[i + 1] === "/") {
      i += 2;
      while (i < prefix.length && prefix[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && prefix[i + 1] === "*") {
      i += 2;
      while (i < prefix.length && !(prefix[i] === "*" && prefix[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      i++;
      while (i < prefix.length) {
        if (prefix[i] === "\\" && i + 1 < prefix.length) {
          i += 2;
          continue;
        }
        if (prefix[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "{") braceDepth++;
    else if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
        lastBoundary = i;
      }
    } else if (
      ch === ";" &&
      braceDepth === 0 &&
      parenDepth === 0 &&
      bracketDepth === 0
    ) {
      lastBoundary = i;
    }
    i++;
  }

  const headStart = lastBoundary >= 0 ? lastBoundary + 1 : 0;
  const head = prefix.slice(headStart);
  return parseDecoratorsInBlock(head, searchStart + headStart);
}

/**
 * Computes the 1-based line number of `offset` in `source`.
 */
function offsetToLine1(source: string, offset: number): number {
  let line = 1;
  const clamped = Math.min(Math.max(0, offset), source.length);
  for (let i = 0; i < clamped; i++) {
    if (source[i] === "\n") line++;
  }
  return line;
}

/**
 * Locates the handler method start offset near `targetLine1` and extracts ONLY the
 * decorator calls attached directly to that handler (never bleeding from sibling handlers!).
 */
function extractHandlerDecoratorCalls(
  source: string,
  handlerName: string,
  targetLine1: number,
): {
  readonly calls: ParsedDecoratorCall[];
  readonly handlerSlice: string;
} {
  const lines = source.split(/\r?\n/);
  const lineStarts: number[] = [];
  let off = 0;
  for (let i = 0; i < lines.length; i++) {
    lineStarts.push(off);
    off += lines[i]!.length + (source[off + lines[i]!.length] === "\r" ? 2 : 1);
  }

  const targetIdx = Math.max(0, Math.min(lines.length - 1, targetLine1 - 1));
  const escapedHandler = handlerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const handlerLineRe = new RegExp(
    `(?:^|\\s)(?:(?:public|private|protected|async|override)\\s+)*${escapedHandler}\\s*(?:<[^>]*>)?\\s*\\(`,
  );

  // Locate the exact line declaring `handlerName(` near `targetIdx`
  let methodLineIdx = targetIdx;
  if (!handlerLineRe.test(lines[targetIdx] ?? "")) {
    for (let delta = 1; delta <= 12; delta++) {
      if (
        targetIdx + delta < lines.length &&
        handlerLineRe.test(lines[targetIdx + delta]!)
      ) {
        methodLineIdx = targetIdx + delta;
        break;
      }
      if (
        targetIdx - delta >= 0 &&
        handlerLineRe.test(lines[targetIdx - delta]!)
      ) {
        methodLineIdx = targetIdx - delta;
        break;
      }
    }
  }

  const methodLineStart = lineStarts[methodLineIdx] ?? 0;
  const searchStart = Math.max(0, methodLineStart - 2000);
  const beforeMethod = source.slice(searchStart, methodLineStart);

  // Find the boundary of the previous class member (`}` or `;` or class `{`) at depth 0
  let lastBoundary = -1;
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let i = 0;
  while (i < beforeMethod.length) {
    const ch = beforeMethod[i]!;
    if (ch === "/" && beforeMethod[i + 1] === "/") {
      i += 2;
      while (i < beforeMethod.length && beforeMethod[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && beforeMethod[i + 1] === "*") {
      i += 2;
      while (
        i < beforeMethod.length &&
        !(beforeMethod[i] === "*" && beforeMethod[i + 1] === "/")
      ) {
        i++;
      }
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      i++;
      while (i < beforeMethod.length) {
        if (beforeMethod[i] === "\\" && i + 1 < beforeMethod.length) {
          i += 2;
          continue;
        }
        if (beforeMethod[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "{") {
      if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
        // Class opening `{` when outside decorator arguments
        lastBoundary = i;
      } else {
        braceDepth++;
      }
    } else if (ch === "}") {
      if (braceDepth > 0) {
        braceDepth--;
      } else if (parenDepth === 0 && bracketDepth === 0) {
        // Previous method closing `}`
        lastBoundary = i;
      }
    } else if (
      ch === ";" &&
      parenDepth === 0 &&
      braceDepth === 0 &&
      bracketDepth === 0
    ) {
      // Previous property/abstract method `;`
      lastBoundary = i;
    }
    i++;
  }

  const headStart = lastBoundary >= 0 ? lastBoundary + 1 : 0;
  const decBlock = beforeMethod.slice(headStart);
  const calls = parseDecoratorsInBlock(decBlock, searchStart + headStart);
  const handlerSlice = source.slice(
    methodLineStart,
    Math.min(source.length, methodLineStart + 1500),
  );
  return { calls, handlerSlice };
}

/**
 * Extracts unified + legacy decorator metadata (`summary`, `description`, `statusCode`,
 * `deprecated`, `version`, `tags`, `isGuarded`) for a controller route from its source text
 * and optional CLI-extracted metadata.
 */
export function extractRouteDecoratorMeta(
  controllerSource: string | undefined,
  route: ExtractedRouteEntry,
): ExtractedRouteMeta {
  const tags: string[] = [];
  const addTag = (t: string | undefined): void => {
    const trimmed = t?.trim();
    if (trimmed && !tags.includes(trimmed)) {
      tags.push(trimmed);
    }
  };

  if (route.tags) {
    for (const t of route.tags) addTag(t);
  }

  let summary = route.summary;
  let description = route.description;
  let operationId: string | undefined;
  let statusCode = route.statusCode;
  let deprecated = route.deprecated;
  let apiExclude: boolean | undefined;
  let version =
    typeof route.version === "string"
      ? route.version
      : Array.isArray(route.version) && route.version.length > 0
        ? route.version.join(", ")
        : undefined;
  let isGuarded = Boolean(route.isGuarded);
  let isPublic = false;
  let decoratorStartLine1: number | undefined;

  if (!controllerSource) {
    return {
      ...(summary ? { summary } : {}),
      ...(description ? { description } : {}),
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(deprecated ? { deprecated } : {}),
      ...(version ? { version } : {}),
      tags,
      isGuarded,
    };
  }

  // 1. Class-level decorators (`@Controller(...)`, `@ApiTags(...)`, `@UseGuards`, `@ApiBearerAuth`, `@ApiSecurity`, `@Roles`, `@Version`)
  const classCalls = extractClassDecoratorCalls(
    controllerSource,
    route.controllerName,
  );
  for (const call of classCalls) {
    if (call.name === "Controller") {
      // Overloads: `@Controller({ ... })` or `@Controller(prefix, { ... })`
      const optsExpr =
        call.args.length >= 2
          ? call.args[1]
          : call.args[0]?.trim().startsWith("{")
            ? call.args[0]
            : undefined;
      const props = parseTopLevelObjectProperties(optsExpr);
      if (props) {
        addTag(parseStringLiteralExpr(props.get("tag")));
        for (const t of parseStringOrArrayExpr(props.get("tags"))) addTag(t);
        if (hasActiveSecurityOption(props)) isGuarded = true;
        if (props.get("apiExclude")?.trim() === "true") apiExclude = true;
        if (!version) {
          const versions = parseStringOrArrayExpr(props.get("version"));
          if (versions.length > 0) version = versions.join(", ");
        }
      }
    } else if (call.name === "ApiTags") {
      for (const arg of call.args) {
        addTag(parseStringLiteralExpr(arg));
      }
    } else if (call.name === "ApiExcludeController") {
      apiExclude = call.args[0]?.trim() !== "false";
    } else if (GUARD_DECORATOR_NAMES.has(call.name)) {
      isGuarded = true;
    } else if (call.name === "Public") {
      isPublic = true;
    } else if (call.name === "Version" && !version) {
      const versions = parseStringOrArrayExpr(call.args[0]);
      if (versions.length > 0) version = versions.join(", ");
    }
  }

  // 2. Method-level decorators (`@Get/@Post/@Patch/@Delete/...`, `@ApiOperation`, `@HttpCode`, `@ApiTags`, `@UseGuards`, `@ApiBearerAuth`, `@Version`)
  const { calls: methodCalls } = extractHandlerDecoratorCalls(
    controllerSource,
    route.handlerName,
    route.location?.line ?? 1,
  );

  let inlineSummary: string | undefined;
  let inlineDescription: string | undefined;
  let inlineOperationId: string | undefined;
  let inlineDeprecated: boolean | undefined;
  let inlineStatusCode: number | undefined;
  let inlineApiExclude: boolean | undefined;

  let explicitOpSummary: string | undefined;
  let explicitOpDescription: string | undefined;
  let explicitOpOperationId: string | undefined;
  let explicitOpDeprecated: boolean | undefined;
  let explicitHttpCode: number | undefined;
  let explicitApiExclude: boolean | undefined;

  for (const call of methodCalls) {
    const startLine = offsetToLine1(controllerSource, call.startOffset);
    if (decoratorStartLine1 === undefined || startLine < decoratorStartLine1) {
      decoratorStartLine1 = startLine;
    }

    if (ROUTE_DECORATOR_NAMES.has(call.name)) {
      // Overloads: `@Get({ ... })` or `@Get(path, { ... })` or `@RequestMapping({ ... })`
      const optsExpr =
        call.args.length >= 2
          ? call.args[1]
          : call.args[0]?.trim().startsWith("{")
            ? call.args[0]
            : undefined;
      const props = parseTopLevelObjectProperties(optsExpr);
      if (props) {
        const s = parseStringLiteralExpr(props.get("summary"));
        if (s !== undefined) inlineSummary = s;
        const d = parseStringLiteralExpr(props.get("description"));
        if (d !== undefined) inlineDescription = d;
        const opId = parseStringLiteralExpr(props.get("operationId"));
        if (opId !== undefined) inlineOperationId = opId;
        const dep = props.get("deprecated")?.trim();
        if (dep === "true") inlineDeprecated = true;
        else if (dep === "false") inlineDeprecated = false;
        const excl = props.get("apiExclude")?.trim();
        if (excl === "true") inlineApiExclude = true;
        else if (excl === "false") inlineApiExclude = false;

        const code =
          resolveHttpStatusExpression(props.get("httpCode")) ??
          resolveHttpStatusExpression(props.get("status"));
        if (code !== undefined) inlineStatusCode = code;

        addTag(parseStringLiteralExpr(props.get("tag")));
        for (const t of parseStringOrArrayExpr(props.get("tags"))) addTag(t);
        if (hasActiveSecurityOption(props)) isGuarded = true;

        const versions = parseStringOrArrayExpr(props.get("version"));
        if (versions.length > 0) version = versions.join(", ");
      }
    } else if (call.name === "ApiOperation") {
      const props = parseTopLevelObjectProperties(call.args[0]);
      if (props) {
        const s = parseStringLiteralExpr(props.get("summary"));
        if (s !== undefined) explicitOpSummary = s;
        const d = parseStringLiteralExpr(props.get("description"));
        if (d !== undefined) explicitOpDescription = d;
        const opId = parseStringLiteralExpr(props.get("operationId"));
        if (opId !== undefined) explicitOpOperationId = opId;
        const dep = props.get("deprecated")?.trim();
        if (dep === "true") explicitOpDeprecated = true;
        else if (dep === "false") explicitOpDeprecated = false;
      }
    } else if (call.name === "HttpCode") {
      const code = resolveHttpStatusExpression(call.args[0]);
      if (code !== undefined) explicitHttpCode = code;
    } else if (call.name === "ApiExcludeEndpoint") {
      explicitApiExclude = call.args[0]?.trim() !== "false";
    } else if (call.name === "ApiTags") {
      for (const arg of call.args) {
        addTag(parseStringLiteralExpr(arg));
      }
    } else if (GUARD_DECORATOR_NAMES.has(call.name)) {
      isGuarded = true;
    } else if (call.name === "Public") {
      isPublic = true;
    } else if (call.name === "Version") {
      const versions = parseStringOrArrayExpr(call.args[0]);
      if (versions.length > 0) version = versions.join(", ");
    }
  }

  summary = explicitOpSummary ?? inlineSummary ?? summary;
  description = explicitOpDescription ?? inlineDescription ?? description;
  operationId = explicitOpOperationId ?? inlineOperationId;
  deprecated = explicitOpDeprecated ?? inlineDeprecated ?? deprecated;
  apiExclude = explicitApiExclude ?? inlineApiExclude ?? apiExclude;
  statusCode = explicitHttpCode ?? inlineStatusCode ?? statusCode;
  if (isPublic && route.isGuarded !== true) {
    isGuarded = false;
  }

  return {
    ...(summary ? { summary } : {}),
    ...(description ? { description } : {}),
    ...(operationId ? { operationId } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(deprecated !== undefined ? { deprecated } : {}),
    ...(apiExclude !== undefined ? { apiExclude } : {}),
    ...(version ? { version } : {}),
    tags,
    isGuarded,
    ...(decoratorStartLine1 !== undefined ? { decoratorStartLine1 } : {}),
  };
}

/**
 * Finds the body `{ ... }` of a `class Name`, `interface Name`, or `type Name = { ... }`
 * inside a source file.
 */
function findTypeDefinitionInSource(
  source: string,
  typeName: string,
): string | undefined {
  const escaped = typeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`\\b(?:export\\s+)?(?:abstract\\s+)?class\\s+${escaped}\\b[^{]*\\{`),
    new RegExp(`\\b(?:export\\s+)?interface\\s+${escaped}\\b[^{]*\\{`),
    new RegExp(`\\b(?:export\\s+)?type\\s+${escaped}\\b\\s*=\\s*\\{`),
  ];
  for (const re of patterns) {
    const m = re.exec(source);
    if (m) {
      const openIdx = m.index + m[0].length - 1;
      const body = extractBalancedBlock(source, openIdx);
      if (body !== undefined) return body;
    }
  }
  return undefined;
}

/**
 * Searches the controller file, its relative imports, open editor buffers,
 * and workspace `src/` files for a DTO / interface / type definition.
 */
function resolveTypeDefinitionBody(
  typeName: string,
  controllerFile: string | undefined,
  controllerSource: string | undefined,
  index: BunestWorkspaceIndex,
): string | undefined {
  const cleanName = typeName
    .replace(/^Partial<(.+)>$/, "$1")
    .replace(/^Required<(.+)>$/, "$1")
    .replace(/^Readonly<(.+)>$/, "$1")
    .replace(/<.*>$/, "")
    .replace(/\[\]$/, "")
    .trim();
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(cleanName)) return undefined;

  // 1. Same file as controller
  if (controllerSource) {
    const local = findTypeDefinitionInSource(controllerSource, cleanName);
    if (local !== undefined) return local;
  }

  // 2. Follow explicit import statements in controller file
  if (controllerFile && controllerSource) {
    const importRe =
      /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g;
    let m: RegExpExecArray | null;
    while ((m = importRe.exec(controllerSource)) !== null) {
      const names = m[1]!.split(",").map((s) =>
        s
          .replace(/\btype\b/g, "")
          .split(/\bas\b/)[0]!
          .trim(),
      );
      if (!names.includes(cleanName)) continue;
      const resolved = resolveRelativeTsFile(controllerFile, m[2]!);
      if (resolved) {
        const importedSrc = readSourceSafe(resolved);
        if (importedSrc) {
          const found = findTypeDefinitionInSource(importedSrc, cleanName);
          if (found !== undefined) return found;
        }
      }
    }
  }

  // 3. Open editor documents
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.uri.scheme !== "file") continue;
    const found = findTypeDefinitionInSource(doc.getText(), cleanName);
    if (found !== undefined) return found;
  }

  // 4. Scan workspace project directories (dto / types / model files first)
  const visited = new Set<string>();
  const scanDir = (dir: string, depth: number): string | undefined => {
    if (depth > 5) return undefined;
    let entries: string[];
    try {
      entries = readDirSyncNames(dir);
    } catch {
      return undefined;
    }
    for (const name of entries) {
      if (
        name === "node_modules" ||
        name === "dist" ||
        name === ".git" ||
        name === ".bunest"
      ) {
        continue;
      }
      const full = join(dir, name);
      if (visited.has(full)) continue;
      visited.add(full);
      try {
        const st = statSyncPath(full);
        if (st.isDirectory()) {
          const res = scanDir(full, depth + 1);
          if (res !== undefined) return res;
        } else if (name.endsWith(".ts") && !name.endsWith(".d.ts") && !name.endsWith(".spec.ts")) {
          const text = readSourceSafe(full);
          if (text && text.includes(cleanName)) {
            const found = findTypeDefinitionInSource(text, cleanName);
            if (found !== undefined) return found;
          }
        }
      } catch {
        // ignore
      }
    }
    return undefined;
  };

  for (const ctx of index.getAllContexts()) {
    const found = scanDir(ctx.sourceRoot || ctx.cwd, 0);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * Parses a DTO class or interface body into structured Swagger-grade fields
 * (types, required flags, examples, descriptions, enums, validation constraints),
 * supporting both single-decorator `@Prop(...)` and stacked `@Is*` / `@ApiProperty` decorators.
 */
export function parseDtoFields(classBody: string): DtoFieldSpec[] {
  const fields: DtoFieldSpec[] = [];
  const lines = classBody.split(/\r?\n/);
  let pendingDecorators: string[] = [];
  let pendingComment = "";
  let openDecoratorParens = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (
      openDecoratorParens === 0 &&
      (line.startsWith("//") || line.startsWith("*") || line.startsWith("/**"))
    ) {
      const cleaned = line
        .replace(/^\/\*\*?/, "")
        .replace(/\*\/$/, "")
        .replace(/^\*/, "")
        .replace(/^\/\//, "")
        .trim();
      if (cleaned) {
        pendingComment = pendingComment ? `${pendingComment} ${cleaned}` : cleaned;
      }
      continue;
    }
    if (line.startsWith("@") || openDecoratorParens > 0) {
      pendingDecorators.push(line);
      for (const ch of line) {
        if (ch === "(") openDecoratorParens++;
        else if (ch === ")") openDecoratorParens = Math.max(0, openDecoratorParens - 1);
      }
      continue;
    }

    // Skip method declarations inside class
    if (/^(?:public|private|protected|async|static)?\s*[A-Za-z_$][A-Za-z0-9_$]*\s*\(/.test(line)) {
      pendingDecorators = [];
      pendingComment = "";
      continue;
    }

    const fieldMatch =
      /^(?:(?:public|protected|private)\s+)?(?:readonly\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*([!?])?\s*:\s*([^;=]+?)(?:\s*=\s*([^;]+))?;?$/.exec(
        line,
      );
    if (!fieldMatch) {
      pendingDecorators = [];
      pendingComment = "";
      continue;
    }

    const name = fieldMatch[1]!;
    const modifier = fieldMatch[2] ?? "";
    const rawType = fieldMatch[3]!.trim();
    const defaultInit = fieldMatch[4]?.trim();
    const decs = pendingDecorators.join(" ");
    const docComment = pendingComment || undefined;
    pendingDecorators = [];
    pendingComment = "";

    // Parse single-decorator `@Prop({ ... })` options when present
    const propCall = parseDecoratorsInBlock(decs).find((c) => c.name === "Prop");
    const propOpts = propCall
      ? parseTopLevelObjectProperties(propCall.args[0])
      : undefined;

    const isOptional =
      modifier === "?" ||
      /@IsOptional\b/.test(decs) ||
      /@ApiPropertyOptional\b/.test(decs) ||
      propOpts?.get("optional")?.trim() === "true" ||
      propOpts?.get("required")?.trim() === "false" ||
      /\bundefined\b/.test(rawType);

    const constraints: string[] = [];
    const minMatch =
      /@Min\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/.exec(decs) ??
      (propOpts?.get("min") && /^-?\d+(?:\.\d+)?$/.test(propOpts.get("min")!)
        ? [propOpts.get("min")!, propOpts.get("min")!]
        : null);
    const maxMatch =
      /@Max\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/.exec(decs) ??
      (propOpts?.get("max") && /^-?\d+(?:\.\d+)?$/.test(propOpts.get("max")!)
        ? [propOpts.get("max")!, propOpts.get("max")!]
        : null);
    const minLenMatch =
      /@MinLength\s*\(\s*(\d+)\s*\)/.exec(decs) ??
      (propOpts?.get("minLength") && /^\d+$/.test(propOpts.get("minLength")!)
        ? [propOpts.get("minLength")!, propOpts.get("minLength")!]
        : null);
    const maxLenMatch =
      /@MaxLength\s*\(\s*(\d+)\s*\)/.exec(decs) ??
      (propOpts?.get("maxLength") && /^\d+$/.test(propOpts.get("maxLength")!)
        ? [propOpts.get("maxLength")!, propOpts.get("maxLength")!]
        : null);
    if (minMatch) constraints.push(`min: ${minMatch[1]}`);
    if (maxMatch) constraints.push(`max: ${maxMatch[1]}`);
    if (minLenMatch) constraints.push(`minLength: ${minLenMatch[1]}`);
    if (maxLenMatch) constraints.push(`maxLength: ${maxLenMatch[1]}`);
    if (/@IsEmail\b/.test(decs) || propOpts?.get("email")?.trim() === "true") {
      constraints.push("format: email");
    }
    if (/@IsUUID\b/.test(decs) || propOpts?.get("uuid")?.trim() === "true") {
      constraints.push("format: uuid");
    }
    if (/@IsUrl\b/i.test(decs) || propOpts?.get("url")?.trim() === "true") {
      constraints.push("format: uri");
    }
    if (/@IsInt\b/.test(decs) || propOpts?.get("int")?.trim() === "true") {
      constraints.push("integer");
    }

    // Extract @ApiProperty / @Prop({ description, example, enum })
    const apiDescMatch = /description\s*:\s*["'`]([^"'`]+)["'`]/.exec(decs);
    const apiExampleStrMatch = /example\s*:\s*["'`]([^"'`]+)["'`]/.exec(decs);
    const apiExampleNumMatch = /example\s*:\s*(-?\d+(?:\.\d+)?)\b/.exec(decs);
    const apiExampleBoolMatch = /example\s*:\s*(true|false)\b/.exec(decs);
    const apiEnumMatch = /enum\s*:\s*\[([^\]]+)\]/.exec(decs);

    // Extract string union literals like `"open" | "closed"`
    const unionLiterals = [...rawType.matchAll(/["']([^"']+)["']/g)].map(
      (m) => m[1]!,
    );
    const enumValues: string[] | undefined = apiEnumMatch
      ? apiEnumMatch[1]!
          .split(",")
          .map((s) => s.trim().replace(/^["'`]|["'`]$/g, ""))
          .filter(Boolean)
      : unionLiterals.length >= 2
        ? unionLiterals
        : undefined;

    let type: DtoFieldSpec["type"] = "string";
    let example: unknown = "example";

    if (enumValues && enumValues.length > 0) {
      type = "enum";
      example = enumValues[0];
    } else if (/@IsBoolean\b/.test(decs) || /^boolean\b/.test(rawType)) {
      type = "boolean";
      example = defaultInit === "false" ? false : true;
    } else if (
      /@IsInt\b|@IsNumber\b/.test(decs) ||
      propOpts?.get("int")?.trim() === "true" ||
      /^number\b/.test(rawType)
    ) {
      type = "number";
      const minVal = minMatch ? Number(minMatch[1]) : 1;
      example =
        defaultInit && !Number.isNaN(Number(defaultInit))
          ? Number(defaultInit)
          : Math.max(minVal, 1);
    } else if (
      /@IsArray\b/.test(decs) ||
      rawType.endsWith("[]") ||
      /^Array</.test(rawType)
    ) {
      type = "array";
      example = ["example"];
    } else if (
      rawType.startsWith("{") ||
      /^Record</.test(rawType) ||
      /^[A-Z][A-Za-z0-9_]*$/.test(rawType)
    ) {
      type = "object";
      example = {};
    } else {
      type = "string";
      if (
        /@IsEmail\b/.test(decs) ||
        propOpts?.get("email")?.trim() === "true" ||
        /email/i.test(name)
      ) {
        example = "user@example.com";
      } else if (
        /@IsUUID\b/.test(decs) ||
        propOpts?.get("uuid")?.trim() === "true" ||
        /uuid/i.test(name)
      ) {
        example = "550e8400-e29b-41d4-a716-446655440000";
      } else if (/password/i.test(name)) {
        example = "P@ssword123!";
      } else if (/name|title/i.test(name)) {
        example = "Sample Item";
      } else if (/desc/i.test(name)) {
        example = "Sample description";
      } else if (defaultInit) {
        example = defaultInit.replace(/^["'`]|["'`]$/g, "");
      } else {
        example = "example";
      }
    }

    if (apiExampleStrMatch) example = apiExampleStrMatch[1];
    else if (apiExampleNumMatch) example = Number(apiExampleNumMatch[1]);
    else if (apiExampleBoolMatch) example = apiExampleBoolMatch[1] === "true";

    fields.push({
      name,
      type,
      rawType,
      required: !isOptional,
      example,
      description: apiDescMatch?.[1] ?? docComment,
      constraints,
      enumValues,
    });
  }

  return fields;
}

export function buildSampleObjectFromFields(
  fields: readonly DtoFieldSpec[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    out[f.name] = f.example;
  }
  return out;
}

/**
 * Extracts complete Swagger-grade metadata (Path Params, Query Params, Headers,
 * Body DTO fields, Auth guards, Summary/Description/Status/Tags/Deprecated/Version)
 * for a Bunest route — supporting both minimalist unified `@Controller`/`@Get`/`@Post`/`@Delete`
 * inline options and classic stacked NestJS decorators.
 */
export function extractRouteSchema(
  index: BunestWorkspaceIndex,
  route: ExtractedRouteEntry,
): ExtractedRouteSchema {
  const controllerSource = route.sourceFile
    ? readSourceSafe(route.sourceFile)
    : undefined;

  const meta = extractRouteDecoratorMeta(controllerSource, route);

  const pathParamsMap = new Map<string, RouteParamSpec>();
  for (const m of route.path.matchAll(/:([A-Za-z0-9_]+)/g)) {
    const name = m[1]!;
    pathParamsMap.set(name, {
      name,
      location: "path",
      type: /id$/i.test(name) ? "number" : "string",
      required: true,
      defaultValue: /id$/i.test(name) ? "1" : "example",
    });
  }

  const queryParamsMap = new Map<string, RouteParamSpec>();
  const headerParamsMap = new Map<string, RouteParamSpec>();
  let detectedBodyType =
    route.bodyTypeText &&
    route.bodyTypeText !== "unknown" &&
    route.bodyTypeText !== "void" &&
    route.bodyTypeText !== "never"
      ? route.bodyTypeText
      : undefined;

  if (controllerSource) {
    const { handlerSlice } = extractHandlerDecoratorCalls(
      controllerSource,
      route.handlerName,
      route.location?.line ?? 1,
    );

    // Parse handler signature parameters using balanced `(`...`)` matching
    const escapedHandler = route.handlerName.replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&",
    );
    const handlerHeadRe = new RegExp(
      `(?:(?:public|private|protected|async|override)\\s+)*${escapedHandler}\\s*(?:<[^>]*>)?\\s*\\(`,
    );
    const headMatch = handlerHeadRe.exec(handlerSlice);
    if (headMatch) {
      const openParenIdx = headMatch.index + headMatch[0].length - 1;
      const closeParenIdx = findMatchingDelimiter(
        handlerSlice,
        openParenIdx,
        "(",
        ")",
      );
      if (closeParenIdx !== -1) {
        const paramSegments = splitTopLevelParams(
          handlerSlice.slice(openParenIdx + 1, closeParenIdx),
        );
        for (const seg of paramSegments) {
          const cleanDecl = seg
            .replace(/@[A-Za-z_$][A-Za-z0-9_$]*\s*(?:\([^)]*\))?\s*/g, "")
            .trim();
          const declMatch =
            /^([A-Za-z_$][A-Za-z0-9_$]*)\s*(\?)?\s*(?::\s*([^=]+))?(?:\s*=\s*(.+))?$/.exec(
              cleanDecl,
            );
          const varName = declMatch?.[1] ?? "";
          const isOpt = Boolean(declMatch?.[2]) || Boolean(declMatch?.[4]);
          const paramType = declMatch?.[3]?.trim() ?? "string";
          const defVal = declMatch?.[4]?.trim()?.replace(/^["'`]|["'`]$/g, "");

          // @Param("id") or @Param("id", ParseIntPipe) or @Param()
          const paramDec = /@Param\s*\(\s*(?:["'`]([^"'`]+)["'`])?/.exec(seg);
          if (paramDec) {
            const pName = paramDec[1] || varName;
            if (pName && pathParamsMap.has(pName)) {
              pathParamsMap.set(pName, {
                name: pName,
                location: "path",
                type: paramType,
                required: true,
                defaultValue:
                  defVal ?? (/number|int/i.test(paramType) ? "1" : "example"),
              });
            } else if (!paramDec[1] && /^[A-Z]/.test(paramType)) {
              const dtoBody = resolveTypeDefinitionBody(
                paramType,
                route.sourceFile,
                controllerSource,
                index,
              );
              if (dtoBody) {
                for (const f of parseDtoFields(dtoBody)) {
                  pathParamsMap.set(f.name, {
                    name: f.name,
                    location: "path",
                    type: f.rawType,
                    required: f.required,
                    defaultValue: String(f.example ?? "1"),
                    description: f.description,
                    enumValues: f.enumValues,
                  });
                }
              }
            }
            continue;
          }

          // @Query("page") or @Query() query: ListQueryDto
          const queryDec = /@Query\s*\(\s*(?:["'`]([^"'`]+)["'`])?/.exec(seg);
          if (queryDec) {
            if (queryDec[1]) {
              queryParamsMap.set(queryDec[1], {
                name: queryDec[1],
                location: "query",
                type: paramType,
                required: !isOpt,
                defaultValue:
                  defVal ??
                  cond(
                    [
                      [/number/i.test(paramType), "1"],
                      [/boolean/i.test(paramType), "true"],
                    ],
                    "",
                  ),
              });
            } else if (paramType && /^[A-Z{]/.test(paramType)) {
              const dtoBody = paramType.startsWith("{")
                ? paramType.slice(1, -1)
                : resolveTypeDefinitionBody(
                    paramType,
                    route.sourceFile,
                    controllerSource,
                    index,
                  );
              if (dtoBody) {
                for (const f of parseDtoFields(dtoBody)) {
                  queryParamsMap.set(f.name, {
                    name: f.name,
                    location: "query",
                    type: f.rawType,
                    required: f.required,
                    defaultValue:
                      typeof f.example === "object"
                        ? JSON.stringify(f.example)
                        : String(f.example ?? ""),
                    description: f.description,
                    enumValues: f.enumValues,
                  });
                }
              }
            }
            continue;
          }

          // @Headers("x-api-key")
          const headerDec = /@Headers\s*\(\s*(?:["'`]([^"'`]+)["'`])?/.exec(seg);
          if (headerDec && headerDec[1]) {
            headerParamsMap.set(headerDec[1], {
              name: headerDec[1],
              location: "header",
              type: paramType,
              required: !isOpt,
              defaultValue: defVal ?? "",
            });
            continue;
          }

          // @Body() dto: CreateItemDto
          const bodyDec = /@Body\s*\(/.exec(seg);
          if (bodyDec && paramType && paramType !== "unknown") {
            detectedBodyType = paramType;
          }
        }
      }
    }
  }

  // Also expand route.queryTypeText if present and not yet expanded
  if (
    queryParamsMap.size === 0 &&
    route.queryTypeText &&
    route.queryTypeText !== "unknown" &&
    route.queryTypeText !== "void" &&
    route.queryTypeText !== "never" &&
    route.queryTypeText !== "Record<string, string>"
  ) {
    const qBody = route.queryTypeText.startsWith("{")
      ? route.queryTypeText.slice(1, -1)
      : resolveTypeDefinitionBody(
          route.queryTypeText,
          route.sourceFile,
          controllerSource,
          index,
        );
    if (qBody) {
      for (const f of parseDtoFields(qBody)) {
        queryParamsMap.set(f.name, {
          name: f.name,
          location: "query",
          type: f.rawType,
          required: f.required,
          defaultValue: String(f.example ?? ""),
          description: f.description,
          enumValues: f.enumValues,
        });
      }
    }
  }

  // Resolve Body DTO fields
  let bodyFields: DtoFieldSpec[] = [];
  if (detectedBodyType) {
    const bodyDef = detectedBodyType.startsWith("{")
      ? detectedBodyType.slice(1, -1)
      : resolveTypeDefinitionBody(
          detectedBodyType,
          route.sourceFile,
          controllerSource,
          index,
        );
    if (bodyDef) {
      bodyFields = parseDtoFields(bodyDef);
    }
  }

  const hasBody =
    route.method === "POST" ||
    route.method === "PUT" ||
    route.method === "PATCH";
  const bodySampleJson = hasBody
    ? JSON.stringify(buildSampleObjectFromFields(bodyFields), null, 2)
    : "";

  return {
    key: route.key,
    method: route.method === "ALL" ? "GET" : route.method,
    path: route.path,
    controllerName: route.controllerName,
    handlerName: route.handlerName,
    ...(meta.summary ? { summary: meta.summary } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    ...(meta.statusCode !== undefined ? { statusCode: meta.statusCode } : {}),
    ...(meta.deprecated !== undefined ? { deprecated: meta.deprecated } : {}),
    ...(meta.version ? { version: meta.version } : {}),
    tags: meta.tags,
    isGuarded: meta.isGuarded,
    pathParams: [...pathParamsMap.values()],
    queryParams: [...queryParamsMap.values()],
    headerParams: [...headerParamsMap.values()],
    bodyTypeName: detectedBodyType,
    bodyFields,
    bodySampleJson,
    responseTypeText: route.responseTypeText,
  };
}
