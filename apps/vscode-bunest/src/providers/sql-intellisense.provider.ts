import * as vscode from "vscode";
import type { BunestWorkspaceSnapshot } from "@bunest/cli";
import type { BunestWorkspaceIndex } from "../workspace/workspace-index";

export interface ParsedQueryParam {
  readonly name: string;
  readonly tsType: string;
  readonly sqlParamName?: string;
  readonly isRest?: boolean;
}

export interface ParsedObjectParamField {
  readonly name: string;
  readonly tsType: string;
  readonly optional: boolean;
}

export interface ParsedQueryMemberSignature {
  readonly declarationKind: "property" | "method";
  readonly methodName: string;
  readonly nameStartOffset: number;
  readonly nameEndOffset: number;
  readonly memberEndOffset: number;
  readonly methodParams: readonly string[];
  readonly params: readonly ParsedQueryParam[];
  readonly sqlParamAliases: ReadonlyMap<string, number>;
  readonly hasSingleObjectParam: boolean;
  readonly hasOpenObjectParam: boolean;
  readonly objectParamName?: string;
  readonly objectParamFields: readonly ParsedObjectParamField[];
  readonly returnType?: string;
  readonly bodyStartOffset?: number;
  readonly bodyEndOffset?: number;
  readonly hasModifyingDecorator: boolean;
}

export interface ParsedQueryDecoratorEntry {
  readonly sql: string;
  readonly sqlStartOffset: number;
  readonly sqlEndOffset: number;
  readonly decoratorStartOffset: number;
  readonly decoratorEndOffset: number;
  readonly kind: "decorator" | "method-call";
  readonly mode?: string;
  readonly callParamKeys?: readonly string[];
  readonly member?: ParsedQueryMemberSignature;
  readonly className?: string;
}

export interface QueryDecoratorContext {
  readonly sql: string;
  readonly sqlStartOffset: number;
  readonly sqlEndOffset: number;
  readonly cursorOffsetInSql: number;
  readonly mode?: string;
  readonly declarationKind?: "property" | "method";
  readonly methodName?: string;
  readonly methodParams: readonly string[];
  readonly params: readonly ParsedQueryParam[];
  readonly sqlParamAliases: ReadonlyMap<string, number>;
  readonly hasSingleObjectParam: boolean;
  readonly hasOpenObjectParam: boolean;
  readonly objectParamName?: string;
  readonly objectParamFields: readonly ParsedObjectParamField[];
}

export interface InlineSqlDiagnostic {
  readonly code:
    | "BUNEST_SQL001"
    | "BUNEST_SQL002"
    | "BUNEST_SQL003"
    | "BUNEST_SQL004";
  readonly message: string;
  readonly severity: "error" | "warning" | "information";
  readonly startOffset: number;
  readonly endOffset: number;
  readonly paramName?: string;
  readonly tableName?: string;
  readonly columnName?: string;
  readonly methodLine?: number;
}

export interface InlineSqlDiagnosticOptions {
  readonly snapshots?: readonly BunestWorkspaceSnapshot[];
}

const SQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE FROM",
  "ORDER BY",
  "GROUP BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "INNER JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "ON",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS NULL",
  "IS NOT NULL",
  "RETURNING",
  "DISTINCT",
  "COUNT(*)",
  "ASC",
  "DESC",
] as const;

const SQL_STATEMENT_START_RE =
  /^(?:SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|REPLACE|MERGE|EXPLAIN|PRAGMA|TRUNCATE|BEGIN|COMMIT|ROLLBACK|CALL|EXEC|VALUES)\b/i;

const SQL_RESERVED_WORDS = new Set([
  "SELECT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "NOT",
  "NULL",
  "TRUE",
  "FALSE",
  "IS",
  "IN",
  "LIKE",
  "ILIKE",
  "BETWEEN",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "AS",
  "ON",
  "USING",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "FULL",
  "OUTER",
  "CROSS",
  "GROUP",
  "ORDER",
  "BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "RETURNING",
  "SET",
  "VALUES",
  "INTO",
  "UPDATE",
  "DELETE",
  "INSERT",
  "DISTINCT",
  "ALL",
  "EXISTS",
  "CURRENT_TIMESTAMP",
  "CURRENT_DATE",
  "CURRENT_TIME",
  "DEFAULT",
  "EXCLUDED",
  "NEW",
  "OLD",
  "ASC",
  "DESC",
  "NULLS",
  "FIRST",
  "LAST",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "COALESCE",
  "LOWER",
  "UPPER",
  "CAST",
  "EXTRACT",
  "NOW",
  "ROWID",
]);

const BUILTIN_NON_OBJECT_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "bigint",
  "symbol",
  "void",
  "null",
  "undefined",
  "never",
  "unknown",
  "any",
  "Date",
  "RegExp",
  "Buffer",
  "Uint8Array",
  "Array",
  "ReadonlyArray",
  "Map",
  "Set",
  "Promise",
]);

/**
 * Strips leading whitespace and SQL comments (`--...`, `/* ... *\/`) from a SQL string.
 */
function stripLeadingSqlComments(sql: string): string {
  let i = 0;
  const n = sql.length;
  while (i < n) {
    while (i < n && /\s/.test(sql[i]!)) i++;
    if (sql[i] === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }
    if (sql[i] === "/" && sql[i + 1] === "*") {
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    break;
  }
  return sql.slice(i);
}

/**
 * Returns true if `sql` begins with optional whitespace/SQL comments followed by
 * a recognized SQL statement keyword. Used to distinguish ORM `@Query("SELECT ...")`
 * from HTTP `@Query("page")` or GraphQL `@Query(() => Book)`.
 */
export function isSqlStatement(sql: string): boolean {
  const trimmed = stripLeadingSqlComments(sql).trim();
  return SQL_STATEMENT_START_RE.test(trimmed);
}

/**
 * Skips whitespace and TypeScript comments (`//...`, `/* ... *\/`) starting at `pos`.
 */
function skipTsWhitespaceAndComments(source: string, pos: number): number {
  let i = pos;
  const n = source.length;
  while (i < n) {
    while (i < n && /\s/.test(source[i]!)) i++;
    if (source[i] === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i++;
      continue;
    }
    if (source[i] === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

/**
 * Reads a TypeScript string literal (`"..."`, `'...'`, or `` `...` ``) starting at `quoteIdx`.
 * Returns the raw content between quotes and the index right after the closing quote.
 */
function readTsStringLiteral(
  source: string,
  quoteIdx: number,
):
  | {
      readonly quote: string;
      readonly content: string;
      readonly contentStart: number;
      readonly contentEnd: number;
      readonly endOffset: number;
    }
  | undefined {
  const quote = source[quoteIdx];
  if (quote !== '"' && quote !== "'" && quote !== "`") return undefined;
  const n = source.length;
  let i = quoteIdx + 1;
  while (i < n) {
    const ch = source[i]!;
    if (ch === "\\" && i + 1 < n) {
      i += 2;
      continue;
    }
    if (quote === "`" && ch === "$" && source[i + 1] === "{") {
      const exprClose = findMatchingDelimiter(source, i + 1, "{", "}");
      if (exprClose === -1) return undefined;
      i = exprClose + 1;
      continue;
    }
    if (ch === quote) {
      return {
        quote,
        content: source.slice(quoteIdx + 1, i),
        contentStart: quoteIdx + 1,
        contentEnd: i,
        endOffset: i + 1,
      };
    }
    if (quote !== "`" && (ch === "\n" || ch === "\r")) {
      return undefined;
    }
    i++;
  }
  return undefined;
}

/**
 * Finds the matching closing delimiter (`)`, `}`, `]`, `>`) for the opening delimiter at `openIdx`,
 * skipping nested strings, comments, and balanced pairs.
 */
function findMatchingDelimiter(
  source: string,
  openIdx: number,
  openCh: string,
  closeCh: string,
): number {
  if (source[openIdx] !== openCh) return -1;
  const n = source.length;
  let depth = 0;
  let i = openIdx;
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
    if (ch === '"' || ch === "'" || ch === "`") {
      const lit = readTsStringLiteral(source, i);
      if (!lit) return -1;
      i = lit.endOffset;
      continue;
    }
    if (openCh === "<" && ch === "=" && source[i + 1] === ">") {
      // Skip arrow `=>` so `>` does not close a generic `<...>` prematurely
      i += 2;
      continue;
    }
    if (ch === openCh) {
      depth++;
    } else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * Splits a top-level comma-separated list (respecting nested brackets/strings/comments).
 */
function splitTopLevel(raw: string, separators: ReadonlySet<string>): string[] {
  const parts: string[] = [];
  let cur = "";
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;

  let i = 0;
  const n = raw.length;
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
    if (ch === '"' || ch === "'" || ch === "`") {
      const lit = readTsStringLiteral(raw, i);
      if (lit) {
        cur += raw.slice(i, lit.endOffset);
        i = lit.endOffset;
        continue;
      }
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
    if (depth === 0 && separators.has(ch)) {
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

/**
 * Extracts typed properties from an inline TypeScript object type literal, e.g.:
 * `{ id: number; completed: boolean }` or multiline variants.
 */
export function parseObjectTypeProperties(
  typeText: string,
): ParsedObjectParamField[] {
  const trimmed = typeText.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return [];
  }
  const inner = trimmed.slice(1, -1);
  const entries = splitTopLevel(inner, new Set([";", ",", "\n"]));
  const fields: ParsedObjectParamField[] = [];
  const seen = new Set<string>();

  for (const raw of entries) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    // Skip index signatures like `[key: string]: unknown`
    if (cleaned.startsWith("[")) continue;
    const match =
      /^(?:readonly\s+)?(["']?)([A-Za-z_$][A-Za-z0-9_$]*)\1\s*(\?)?\s*:\s*([\s\S]+)$/.exec(
        cleaned,
      );
    if (!match) continue;
    const name = match[2]!;
    if (seen.has(name)) continue;
    seen.add(name);
    fields.push({
      name,
      tsType: match[4]!.trim(),
      optional: Boolean(match[3]),
    });
  }
  return fields;
}

/**
 * Resolves a local `interface Foo { ... }` or `type Foo = { ... }` in `source`.
 */
function resolveLocalObjectTypeFields(
  source: string,
  typeName: string,
): ParsedObjectParamField[] | undefined {
  const cleanName = typeName.replace(/<.*>$/, "").trim();
  if (!/^[A-Z][A-Za-z0-9_$]*$/.test(cleanName)) return undefined;
  if (BUILTIN_NON_OBJECT_TYPES.has(cleanName) || cleanName === "Record") {
    return undefined;
  }
  const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`\\b(?:export\\s+)?interface\\s+${escaped}\\b[^{]*\\{`),
    new RegExp(`\\b(?:export\\s+)?type\\s+${escaped}\\b\\s*=\\s*\\{`),
  ];
  for (const re of patterns) {
    const m = re.exec(source);
    if (!m) continue;
    const openIdx = m.index + m[0].length - 1;
    const closeIdx = findMatchingDelimiter(source, openIdx, "{", "}");
    if (closeIdx !== -1) {
      return parseObjectTypeProperties(source.slice(openIdx, closeIdx + 1));
    }
  }
  return undefined;
}

/**
 * Extracts `mode` from `@Query(sql, { mode: "one" })` options text.
 */
function extractQueryModeOption(optionsText: string): string | undefined {
  const m = /\bmode\s*:\s*["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]/.exec(optionsText);
  return m?.[1];
}

/**
 * Checks whether `@Query(...)` at `decoratorStartOffset` sits inside a method
 * parameter list (e.g. `handler(@Query("page") page: string)`).
 */
function isParameterDecoratorContext(
  source: string,
  decoratorStartOffset: number,
): boolean {
  let i = decoratorStartOffset - 1;
  while (i >= 0 && /\s/.test(source[i]!)) i--;
  if (i < 0) return false;
  const prev = source[i]!;
  return prev === "(" || prev === ",";
}

/**
 * Finds the nearest enclosing class name before `offset`.
 */
function findEnclosingClassName(
  source: string,
  offset: number,
): string | undefined {
  const before = source.slice(0, offset);
  const re =
    /\b(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
  let last: string | undefined;
  let m: RegExpExecArray | null;
  while ((m = re.exec(before)) !== null) {
    last = m[1];
  }
  return last;
}

/**
 * Checks whether `@Modifying` appears among decorators attached to the same class member
 * immediately before `decoratorStartOffset`.
 */
function hasPrecedingModifyingDecorator(
  source: string,
  decoratorStartOffset: number,
): boolean {
  const start = Math.max(0, decoratorStartOffset - 240);
  const windowText = source.slice(start, decoratorStartOffset);
  // Stop at previous member boundary (`;` or `{` or `}`)
  const lastBoundary = Math.max(
    windowText.lastIndexOf(";"),
    windowText.lastIndexOf("{"),
    windowText.lastIndexOf("}"),
  );
  const memberHead =
    lastBoundary >= 0 ? windowText.slice(lastBoundary + 1) : windowText;
  return /@Modifying\b/.test(memberHead);
}

/**
 * Parses parameter list text (`completed: boolean` or `params: { id: number; completed: boolean }`)
 * into structured parameter entries, `@SqlParam` aliases, and object-param field types.
 */
function parseParameterList(
  source: string,
  rawParams: string,
): {
  readonly methodParams: string[];
  readonly params: ParsedQueryParam[];
  readonly sqlParamAliases: Map<string, number>;
  readonly hasSingleObjectParam: boolean;
  readonly hasOpenObjectParam: boolean;
  readonly objectParamName?: string;
  readonly objectParamFields: ParsedObjectParamField[];
} {
  const parts = splitTopLevel(rawParams, new Set([","]));
  const methodParams: string[] = [];
  const params: ParsedQueryParam[] = [];
  const sqlParamAliases = new Map<string, number>();

  let hasSingleObjectParam = false;
  let hasOpenObjectParam = false;
  let objectParamName: string | undefined;
  let objectParamFields: ParsedObjectParamField[] = [];

  parts.forEach((raw, idx) => {
    const aliasMatch =
      /@(?:SqlParam|Param)\s*\(\s*["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]\s*\)/.exec(
        raw,
      );
    const sqlParamName = aliasMatch?.[1];
    if (sqlParamName) {
      sqlParamAliases.set(sqlParamName, idx);
    }

    // Strip parameter decorators
    const withoutDecorators = raw
      .replace(/@[A-Za-z_$][A-Za-z0-9_$]*\s*(?:\([^)]*\))?\s*/g, "")
      .trim();
    const isRest = withoutDecorators.startsWith("...");
    const cleaned = isRest ? withoutDecorators.slice(3).trim() : withoutDecorators;
    const colonIdx = cleaned.indexOf(":");
    const rawName = (colonIdx >= 0 ? cleaned.slice(0, colonIdx) : cleaned)
      .replace(/\?$/, "")
      .trim();
    const rawType = (colonIdx >= 0 ? cleaned.slice(colonIdx + 1) : "unknown")
      .replace(/\s*=\s*[\s\S]*$/, "")
      .trim();

    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(rawName)) {
      methodParams.push(rawName);
      params.push({
        name: rawName,
        tsType: rawType || "unknown",
        ...(sqlParamName ? { sqlParamName } : {}),
        ...(isRest ? { isRest: true } : {}),
      });

      if (parts.length === 1 && !isRest && rawType) {
        const typeText = rawType.trim();
        if (typeText.startsWith("{")) {
          hasSingleObjectParam = true;
          objectParamName = rawName;
          objectParamFields = parseObjectTypeProperties(typeText);
          if (objectParamFields.length === 0) {
            hasOpenObjectParam = true;
          }
        } else if (
          /^Record\s*</.test(typeText) ||
          /Params|Filter|Input|Dto/i.test(typeText)
        ) {
          hasSingleObjectParam = true;
          objectParamName = rawName;
          const resolved = resolveLocalObjectTypeFields(source, typeText);
          if (resolved && resolved.length > 0) {
            objectParamFields = resolved;
          } else {
            hasOpenObjectParam = true;
          }
        } else {
          // Also check if a single custom interface/type alias in the same file is an object type
          const resolved = resolveLocalObjectTypeFields(source, typeText);
          if (resolved && resolved.length > 0) {
            hasSingleObjectParam = true;
            objectParamName = rawName;
            objectParamFields = resolved;
          }
        }
      }
    }
  });

  return {
    methodParams,
    params,
    sqlParamAliases,
    hasSingleObjectParam,
    hasOpenObjectParam,
    objectParamName,
    objectParamFields,
  };
}

/**
 * Parses the property-field function declaration or method declaration immediately
 * following a `@Query(...)` decorator (skipping any intervening decorators).
 *
 * Supports BOTH:
 * - Canonical property-field `@Query`:
 *   `public findOneByIdSql: (params: { id: number }) => Promise<Todo | null>;`
 * - Multiline property-field `@Query`:
 *   `public markCompletedSql: (params: {\n  id: number;\n  completed: boolean;\n}) => Promise<number>;`
 * - Legacy / abstract / concrete method `@Query`:
 *   `abstract countUsers(): Promise<{ count: number }[]>;`
 *   `recordAudit(_taskId: number, @SqlParam("act") a: string): Promise<number> { ... }`
 */
export function parseFollowingMemberSignature(
  source: string,
  afterDecoratorOffset: number,
  decoratorStartOffset = afterDecoratorOffset,
): ParsedQueryMemberSignature | undefined {
  let i = skipTsWhitespaceAndComments(source, afterDecoratorOffset);
  let hasModifyingDecorator = hasPrecedingModifyingDecorator(
    source,
    decoratorStartOffset,
  );
  const n = source.length;

  // Skip any intervening decorators (e.g. @Modifying(), @Span(...), @Projection(...))
  while (i < n && source[i] === "@") {
    i++;
    const decNameStart = i;
    while (i < n && /[A-Za-z0-9_$.]/.test(source[i]!)) i++;
    const decName = source.slice(decNameStart, i).split(".").pop();
    if (decName === "Modifying") hasModifyingDecorator = true;
    i = skipTsWhitespaceAndComments(source, i);
    if (i < n && source[i] === "(") {
      const closeIdx = findMatchingDelimiter(source, i, "(", ")");
      if (closeIdx === -1) return undefined;
      i = closeIdx + 1;
    }
    i = skipTsWhitespaceAndComments(source, i);
  }

  // Skip member modifiers (`public`, `protected`, `private`, `readonly`, `abstract`, `async`, `declare`, `override`)
  while (i < n) {
    const modMatch =
      /^(?:public|protected|private|readonly|abstract|async|declare|override)\b/.exec(
        source.slice(i),
      );
    if (!modMatch) break;
    i = skipTsWhitespaceAndComments(source, i + modMatch[0].length);
  }

  // Member name
  const nameMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)/.exec(source.slice(i));
  if (!nameMatch) return undefined;
  const methodName = nameMatch[1]!;
  const nameStartOffset = i;
  const nameEndOffset = i + methodName.length;
  i = skipTsWhitespaceAndComments(source, nameEndOffset);

  // Branch A: Property-field function declaration
  // `name: (params) => ReturnType;` (also supports optional `?` or legacy `!:`)
  let propCursor = i;
  if (source[propCursor] === "!" || source[propCursor] === "?") {
    propCursor = skipTsWhitespaceAndComments(source, propCursor + 1);
  }
  if (source[propCursor] === ":") {
    let typeCursor = skipTsWhitespaceAndComments(source, propCursor + 1);
    // Optional generic on function type: `<T>(...) => ...`
    if (source[typeCursor] === "<") {
      const closeAngle = findMatchingDelimiter(source, typeCursor, "<", ">");
      if (closeAngle !== -1) {
        typeCursor = skipTsWhitespaceAndComments(source, closeAngle + 1);
      }
    }
    if (source[typeCursor] === "(") {
      const closeParen = findMatchingDelimiter(source, typeCursor, "(", ")");
      if (closeParen !== -1) {
        const afterParen = skipTsWhitespaceAndComments(source, closeParen + 1);
        if (source.slice(afterParen, afterParen + 2) === "=>") {
          const rawParams = source.slice(typeCursor + 1, closeParen);
          const retStart = skipTsWhitespaceAndComments(source, afterParen + 2);
          // Find end of return type (`;` or newline at depth 0)
          let r = retStart;
          let depth = 0;
          while (r < n) {
            const ch = source[r]!;
            if (ch === "/" && source[r + 1] === "/") {
              while (r < n && source[r] !== "\n") r++;
              continue;
            }
            if (ch === "/" && source[r + 1] === "*") {
              r += 2;
              while (r < n && !(source[r] === "*" && source[r + 1] === "/")) r++;
              r += 2;
              continue;
            }
            if (ch === '"' || ch === "'" || ch === "`") {
              const lit = readTsStringLiteral(source, r);
              if (lit) {
                r = lit.endOffset;
                continue;
              }
            }
            if (ch === "=" && source[r + 1] === ">") {
              r += 2;
              continue;
            }
            if (ch === "(" || ch === "{" || ch === "[" || ch === "<") depth++;
            else if (ch === ")" || ch === "}" || ch === "]" || ch === ">") {
              if (depth === 0) break;
              depth--;
            } else if (depth === 0 && (ch === ";" || ch === "\n")) {
              break;
            }
            r++;
          }
          const returnType = source.slice(retStart, r).trim() || undefined;
          const memberEndOffset = source[r] === ";" ? r + 1 : r;
          const parsedParams = parseParameterList(source, rawParams);
          return {
            declarationKind: "property",
            methodName,
            nameStartOffset,
            nameEndOffset,
            memberEndOffset,
            ...parsedParams,
            returnType,
            hasModifyingDecorator,
          };
        }
      }
    }
    return undefined;
  }

  // Branch B: Method declaration (`name<T>(params): ReturnType { ... }` or `abstract name(params): ReturnType;`)
  if (source[i] === "<") {
    const closeAngle = findMatchingDelimiter(source, i, "<", ">");
    if (closeAngle === -1) return undefined;
    i = skipTsWhitespaceAndComments(source, closeAngle + 1);
  }
  if (source[i] !== "(") return undefined;
  const closeParen = findMatchingDelimiter(source, i, "(", ")");
  if (closeParen === -1) return undefined;
  const rawParams = source.slice(i + 1, closeParen);

  let afterParen = skipTsWhitespaceAndComments(source, closeParen + 1);
  let returnType: string | undefined;
  if (source[afterParen] === ":") {
    const retStart = skipTsWhitespaceAndComments(source, afterParen + 1);
    let r = retStart;
    let depth = 0;
    while (r < n) {
      const ch = source[r]!;
      if (ch === '"' || ch === "'" || ch === "`") {
        const lit = readTsStringLiteral(source, r);
        if (lit) {
          r = lit.endOffset;
          continue;
        }
      }
      if (ch === "=" && source[r + 1] === ">") {
        r += 2;
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "<") depth++;
      else if (ch === ")" || ch === "]" || ch === ">") {
        depth = Math.max(0, depth - 1);
      } else if (ch === "{") {
        // Distinguish inline object return type `Promise<{ count: number }>` from method body `{`
        if (depth === 0) break;
        depth++;
      } else if (ch === "}") {
        depth = Math.max(0, depth - 1);
      } else if (depth === 0 && ch === ";") {
        break;
      }
      r++;
    }
    returnType = source.slice(retStart, r).trim() || undefined;
    afterParen = skipTsWhitespaceAndComments(source, r);
  }

  let bodyStartOffset: number | undefined;
  let bodyEndOffset: number | undefined;
  let memberEndOffset = afterParen;

  if (source[afterParen] === "{") {
    const closeBrace = findMatchingDelimiter(source, afterParen, "{", "}");
    if (closeBrace !== -1) {
      bodyStartOffset = afterParen;
      bodyEndOffset = closeBrace + 1;
      memberEndOffset = closeBrace + 1;
    }
  } else if (source[afterParen] === ";") {
    memberEndOffset = afterParen + 1;
  }

  const parsedParams = parseParameterList(source, rawParams);
  return {
    declarationKind: "method",
    methodName,
    nameStartOffset,
    nameEndOffset,
    memberEndOffset,
    ...parsedParams,
    returnType,
    bodyStartOffset,
    bodyEndOffset,
    hasModifyingDecorator,
  };
}

/**
 * Finds all `this.query/queryOne/execute(...)`, `dataSource.query/queryOne/execute(...)`,
 * and ORM `@Query("...", options?)` SQL string literals in a TypeScript file.
 *
 * Skips comments, string literals, HTTP `@Query("page")` parameter decorators,
 * and GraphQL `@Query(() => Book)` decorators.
 */
export function findQueryDecoratorsInSource(
  source: string,
): ParsedQueryDecoratorEntry[] {
  const results: ParsedQueryDecoratorEntry[] = [];
  const n = source.length;
  let i = 0;

  while (i < n) {
    const ch = source[i]!;

    // Skip TS line comments
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i++;
      continue;
    }
    // Skip TS block comments
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    // Skip TS string literals outside our matched calls/decorators
    if (ch === '"' || ch === "'" || ch === "`") {
      const lit = readTsStringLiteral(source, i);
      i = lit ? lit.endOffset : i + 1;
      continue;
    }

    // 1. `@Query("...", options?)` (also supports `@orm.Query(...)`)
    if (ch === "@") {
      const decMatch =
        /^@(?:[A-Za-z_$][A-Za-z0-9_$]*\.)?Query\b/.exec(source.slice(i));
      if (decMatch) {
        const decoratorStartOffset = i;
        const afterName = skipTsWhitespaceAndComments(
          source,
          i + decMatch[0].length,
        );
        if (source[afterName] === "(") {
          const closeParen = findMatchingDelimiter(source, afterName, "(", ")");
          if (closeParen !== -1) {
            const firstArgStart = skipTsWhitespaceAndComments(
              source,
              afterName + 1,
            );
            const lit = readTsStringLiteral(source, firstArgStart);
            if (lit) {
              const decoratorEndOffset = closeParen + 1;
              const optionsText = source.slice(lit.endOffset, closeParen);
              const mode = extractQueryModeOption(optionsText);
              const isParamDec = isParameterDecoratorContext(
                source,
                decoratorStartOffset,
              );
              const member = isParamDec
                ? undefined
                : parseFollowingMemberSignature(
                    source,
                    decoratorEndOffset,
                    decoratorStartOffset,
                  );

              // Exclude HTTP parameter decorators like `handler(@Query("page") page: string)`
              // Keep class-member `@Query(...)` (even while mid-typing empty/partial SQL)
              if (!isParamDec && (member !== undefined || isSqlStatement(lit.content))) {
                results.push({
                  sql: lit.content,
                  sqlStartOffset: lit.contentStart,
                  sqlEndOffset: lit.contentEnd,
                  decoratorStartOffset,
                  decoratorEndOffset,
                  kind: "decorator",
                  ...(mode ? { mode } : {}),
                  ...(member ? { member } : {}),
                  className: findEnclosingClassName(source, decoratorStartOffset),
                });
              }
              i = decoratorEndOffset;
              continue;
            }
          }
        }
      }
      i++;
      continue;
    }

    // 2. `this.query/queryOne/execute(...)` and `dataSource/entityManager.query/queryOne/execute(...)`
    if (
      (ch === "t" || ch === "d" || ch === "e") &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(source[i - 1]!))
    ) {
      const callMatch =
        /^(?:this|dataSource|entityManager)\s*\.\s*(?:queryOne|query|execute)\b/.exec(
          source.slice(i),
        );
      if (callMatch) {
        const callStart = i;
        let cur = skipTsWhitespaceAndComments(source, i + callMatch[0].length);
        // Optional generic `<Todo>` / `<Record<string, unknown>>`
        if (source[cur] === "<") {
          const closeAngle = findMatchingDelimiter(source, cur, "<", ">");
          if (closeAngle !== -1) {
            cur = skipTsWhitespaceAndComments(source, closeAngle + 1);
          }
        }
        if (source[cur] === "(") {
          const closeParen = findMatchingDelimiter(source, cur, "(", ")");
          if (closeParen !== -1) {
            const firstArgStart = skipTsWhitespaceAndComments(source, cur + 1);
            const lit = readTsStringLiteral(source, firstArgStart);
            if (lit) {
              let callParamKeys: string[] | undefined;
              const afterLit = skipTsWhitespaceAndComments(source, lit.endOffset);
              if (source[afterLit] === ",") {
                const secondArgStart = skipTsWhitespaceAndComments(
                  source,
                  afterLit + 1,
                );
                if (source[secondArgStart] === "{") {
                  const objClose = findMatchingDelimiter(
                    source,
                    secondArgStart,
                    "{",
                    "}",
                  );
                  if (objClose !== -1 && objClose < closeParen) {
                    const objInner = source.slice(secondArgStart + 1, objClose);
                    const props = splitTopLevel(objInner, new Set([","]));
                    callParamKeys = [];
                    for (const prop of props) {
                      const km = /^\s*["']?([A-Za-z_$][A-Za-z0-9_$]*)["']?/.exec(
                        prop,
                      );
                      if (km?.[1]) callParamKeys.push(km[1]);
                    }
                  }
                }
              }

              results.push({
                sql: lit.content,
                sqlStartOffset: lit.contentStart,
                sqlEndOffset: lit.contentEnd,
                decoratorStartOffset: callStart,
                decoratorEndOffset: closeParen + 1,
                kind: "method-call",
                ...(callParamKeys !== undefined ? { callParamKeys } : {}),
                className: findEnclosingClassName(source, callStart),
              });
              i = closeParen + 1;
              continue;
            }
          }
        }
      }
    }

    i++;
  }

  return results;
}

/**
 * Returns SQL context if `offset` falls inside a `this.query("...")`, `dataSource.query("...")`,
 * or `@Query("...")` SQL string literal.
 */
export function extractQueryContextAtOffset(
  source: string,
  offset: number,
): QueryDecoratorContext | undefined {
  for (const match of findQueryDecoratorsInSource(source)) {
    if (offset >= match.sqlStartOffset && offset <= match.sqlEndOffset) {
      if (match.kind === "method-call") {
        const callKeys = match.callParamKeys ?? [];
        return {
          sql: match.sql,
          sqlStartOffset: match.sqlStartOffset,
          sqlEndOffset: match.sqlEndOffset,
          cursorOffsetInSql: offset - match.sqlStartOffset,
          methodParams: callKeys,
          params: callKeys.map((name) => ({ name, tsType: "unknown" })),
          sqlParamAliases: new Map(),
          hasSingleObjectParam: false,
          hasOpenObjectParam: false,
          objectParamFields: [],
        };
      }
      const sig =
        match.member ??
        parseFollowingMemberSignature(
          source,
          match.decoratorEndOffset,
          match.decoratorStartOffset,
        );
      return {
        sql: match.sql,
        sqlStartOffset: match.sqlStartOffset,
        sqlEndOffset: match.sqlEndOffset,
        cursorOffsetInSql: offset - match.sqlStartOffset,
        ...(match.mode ? { mode: match.mode } : {}),
        ...(sig
          ? {
              declarationKind: sig.declarationKind,
              methodName: sig.methodName,
              methodParams: sig.methodParams,
              params: sig.params,
              sqlParamAliases: sig.sqlParamAliases,
              hasSingleObjectParam: sig.hasSingleObjectParam,
              hasOpenObjectParam: sig.hasOpenObjectParam,
              objectParamName: sig.objectParamName,
              objectParamFields: sig.objectParamFields,
            }
          : {
              methodParams: [],
              params: [],
              sqlParamAliases: new Map(),
              hasSingleObjectParam: false,
              hasOpenObjectParam: false,
              objectParamFields: [],
            }),
      };
    }
  }
  return undefined;
}

interface SqlPlaceholderToken {
  readonly kind: "named" | "dollar";
  readonly name: string;
  readonly index?: number;
  readonly start: number;
  readonly end: number;
}

/**
 * Quote- and comment-aware scanner for `:named` and `$1` placeholders with exact offsets.
 * Skips single/double-quoted literals, SQL `--` / `/* *\/` comments, and Postgres `::type` casts.
 */
function scanSqlPlaceholderTokens(sql: string): SqlPlaceholderToken[] {
  const tokens: SqlPlaceholderToken[] = [];
  const n = sql.length;
  let i = 0;

  while (i < n) {
    const ch = sql[i]!;

    // Single-line comment `-- ...`
    if (ch === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }

    // Block comment `/* ... */`
    if (ch === "/" && sql[i + 1] === "*") {
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      continue;
    }

    // Single-quoted SQL string literal `'...'`
    if (ch === "'") {
      i++;
      while (i < n) {
        if (sql[i] === "\\" && i + 1 < n) {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Double-quoted SQL identifier `"..."`
    if (ch === '"') {
      i++;
      while (i < n) {
        if (sql[i] === "\\" && i + 1 < n) {
          i += 2;
          continue;
        }
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Postgres cast `::type`
    if (ch === ":" && sql[i + 1] === ":") {
      i += 2;
      continue;
    }

    // Named placeholder `:param`
    if (ch === ":" && i + 1 < n && /[A-Za-z_]/.test(sql[i + 1]!)) {
      let j = i + 2;
      while (j < n && /[A-Za-z0-9_]/.test(sql[j]!)) j++;
      tokens.push({
        kind: "named",
        name: sql.slice(i + 1, j),
        start: i,
        end: j,
      });
      i = j;
      continue;
    }

    // Positional `$1`, `$2`, ...
    if (
      ch === "$" &&
      i + 1 < n &&
      /[1-9]/.test(sql[i + 1]!) &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]!))
    ) {
      let j = i + 2;
      while (j < n && /[0-9]/.test(sql[j]!)) j++;
      const rawIdx = sql.slice(i + 1, j);
      tokens.push({
        kind: "dollar",
        name: `$${rawIdx}`,
        index: Number(rawIdx),
        start: i,
        end: j,
      });
      i = j;
      continue;
    }

    i++;
  }

  return tokens;
}

/**
 * Replaces SQL comments and quoted string literals with equal-length spaces so
 * regex scans for table/column identifiers never match inside strings/comments
 * while preserving exact character offsets.
 */
function maskSqlLiteralsAndComments(sql: string): string {
  const chars = sql.split("");
  const n = sql.length;
  let i = 0;

  while (i < n) {
    const ch = sql[i]!;
    if (ch === "-" && sql[i + 1] === "-") {
      while (i < n && sql[i] !== "\n") {
        chars[i] = " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) {
        if (chars[i] !== "\n") chars[i] = " ";
        i++;
      }
      if (i + 1 < n) {
        chars[i] = " ";
        chars[i + 1] = " ";
        i += 2;
      }
      continue;
    }
    if (ch === "'") {
      chars[i] = " ";
      i++;
      while (i < n) {
        if (sql[i] === "\\" && i + 1 < n) {
          chars[i] = " ";
          chars[i + 1] = " ";
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          chars[i] = " ";
          if (sql[i + 1] === "'") {
            chars[i + 1] = " ";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        if (chars[i] !== "\n") chars[i] = " ";
        i++;
      }
      continue;
    }
    i++;
  }

  return chars.join("");
}

interface EntityTableSchema {
  readonly tableName: string;
  readonly entityName: string;
  readonly columns: ReadonlyArray<{
    readonly dbName: string;
    readonly propName: string;
    readonly typeText: string;
  }>;
}

function collectEntitySchema(snapshots: readonly BunestWorkspaceSnapshot[]): {
  tables: EntityTableSchema[];
} {
  const tables: EntityTableSchema[] = [];
  const seen = new Set<string>();

  for (const snap of snapshots) {
    if (!snap?.entities) continue;
    for (const ent of snap.entities) {
      const tableName = ent.tableName || ent.className.toLowerCase();
      if (seen.has(tableName)) continue;
      seen.add(tableName);
      const columns = ent.fields.map((f) => ({
        dbName:
          f.columnName ||
          f.propertyName
            .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
            .toLowerCase(),
        propName: f.propertyName,
        typeText: f.tsType,
      }));
      tables.push({ tableName, entityName: ent.className, columns });
    }
  }

  return { tables };
}

/**
 * Extracts table references and aliases from a SQL query (excluding CTEs).
 */
function extractSqlTableRefs(maskedSql: string): {
  readonly cteNames: ReadonlySet<string>;
  readonly refs: ReadonlyArray<{
    readonly tableName: string;
    readonly alias?: string;
    readonly start: number;
    readonly end: number;
  }>;
} {
  const cteNames = new Set<string>();
  const cteRe = /\b(?:WITH(?:\s+RECURSIVE)?|,)\s+([A-Za-z_][A-Za-z0-9_]*)\s+AS\s*\(/gi;
  let cm: RegExpExecArray | null;
  while ((cm = cteRe.exec(maskedSql)) !== null) {
    cteNames.add(cm[1]!.toLowerCase());
  }

  const refs: Array<{
    tableName: string;
    alias?: string;
    start: number;
    end: number;
  }> = [];

  const tableRe =
    /\b(?:FROM|JOIN|UPDATE|INTO)\s+(?:["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s*\.\s*)?["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?(?:\s+(?:AS\s+)?([A-Za-z_][A-Za-z0-9_]*))?/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableRe.exec(maskedSql)) !== null) {
    const schemaName = tm[1];
    const tableName = tm[2]!;
    if (
      schemaName &&
      /^(?:information_schema|pg_catalog|sqlite_master|sqlite_schema)$/i.test(
        schemaName,
      )
    ) {
      continue;
    }
    if (/^(?:sqlite_|pg_)/i.test(tableName)) continue;

    const rawAlias = tm[3];
    const alias =
      rawAlias && !SQL_RESERVED_WORDS.has(rawAlias.toUpperCase())
        ? rawAlias
        : undefined;
    const tableIdx = tm.index + tm[0].lastIndexOf(tableName);
    refs.push({
      tableName,
      alias,
      start: tableIdx,
      end: tableIdx + tableName.length,
    });
  }

  return { cteNames, refs };
}

/**
 * Validates referenced tables and columns against workspace `@Entity()` metadata.
 */
function collectEntitySchemaSqlDiagnostics(
  sql: string,
  sqlStartOffset: number,
  tables: readonly EntityTableSchema[],
): InlineSqlDiagnostic[] {
  if (tables.length === 0 || !isSqlStatement(sql)) return [];

  const diagnostics: InlineSqlDiagnostic[] = [];
  const masked = maskSqlLiteralsAndComments(sql);
  const tableByLower = new Map(
    tables.map((t) => [t.tableName.toLowerCase(), t] as const),
  );

  const { cteNames, refs } = extractSqlTableRefs(masked);
  const aliasToTable = new Map<string, EntityTableSchema>();
  const matchedTables: EntityTableSchema[] = [];
  let hasUnknownTable = false;

  for (const ref of refs) {
    const lower = ref.tableName.toLowerCase();
    if (cteNames.has(lower)) continue;
    const entityTable = tableByLower.get(lower);
    if (!entityTable) {
      hasUnknownTable = true;
      diagnostics.push({
        code: "BUNEST_SQL003",
        severity: "warning",
        message: `SQL table "${ref.tableName}" does not match any workspace @Entity() table (${tables.map((t) => t.tableName).join(", ")}).`,
        startOffset: sqlStartOffset + ref.start,
        endOffset: sqlStartOffset + ref.end,
        tableName: ref.tableName,
      });
      continue;
    }
    matchedTables.push(entityTable);
    aliasToTable.set(lower, entityTable);
    if (ref.alias) {
      aliasToTable.set(ref.alias.toLowerCase(), entityTable);
    }
  }

  // 1. Validate qualified `tableOrAlias.column` references
  const qualRe = /\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\b/g;
  let qm: RegExpExecArray | null;
  while ((qm = qualRe.exec(masked)) !== null) {
    const qualifier = qm[1]!.toLowerCase();
    const col = qm[2]!;
    const entityTable = aliasToTable.get(qualifier);
    if (!entityTable) continue;
    const validCols = new Set(
      entityTable.columns.map((c) => c.dbName.toLowerCase()),
    );
    if (!validCols.has(col.toLowerCase())) {
      const colStart = qm.index + qm[1]!.length + 1;
      diagnostics.push({
        code: "BUNEST_SQL004",
        severity: "warning",
        message: `Unknown column "${col}" on table "${entityTable.tableName}" (${entityTable.entityName}). Available columns: ${entityTable.columns.map((c) => c.dbName).join(", ")}.`,
        startOffset: sqlStartOffset + colStart,
        endOffset: sqlStartOffset + colStart + col.length,
        tableName: entityTable.tableName,
        columnName: col,
      });
    }
  }

  // 2. Validate unqualified columns on single-table queries targeting a known entity
  if (!hasUnknownTable && cteNames.size === 0 && matchedTables.length === 1) {
    const target = matchedTables[0]!;
    const validCols = new Set(
      target.columns.map((c) => c.dbName.toLowerCase()),
    );
    const seenOffsets = new Set<number>();

    const checkCol = (col: string, offsetInSql: number): void => {
      if (seenOffsets.has(offsetInSql)) return;
      if (SQL_RESERVED_WORDS.has(col.toUpperCase())) return;
      if (validCols.has(col.toLowerCase())) return;
      seenOffsets.add(offsetInSql);
      diagnostics.push({
        code: "BUNEST_SQL004",
        severity: "warning",
        message: `Unknown column "${col}" on table "${target.tableName}" (${target.entityName}). Available columns: ${target.columns.map((c) => c.dbName).join(", ")}.`,
        startOffset: sqlStartOffset + offsetInSql,
        endOffset: sqlStartOffset + offsetInSql + col.length,
        tableName: target.tableName,
        columnName: col,
      });
    };

    // `SET col = ...` assignments in UPDATE statements
    const setClauseRe = /\bSET\b([\s\S]*?)(?:\bWHERE\b|\bRETURNING\b|$)/i;
    const setMatch = setClauseRe.exec(masked);
    if (setMatch && setMatch[1]) {
      const setBase = setMatch.index + setMatch[0].indexOf(setMatch[1]);
      const assignRe = /(?:^|,)\s*["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s*=/g;
      let am: RegExpExecArray | null;
      while ((am = assignRe.exec(setMatch[1])) !== null) {
        const col = am[1]!;
        const colPos = setBase + am.index + am[0].indexOf(col);
        checkCol(col, colPos);
      }
    }

    // `WHERE / AND / OR <col> (=|!=|<>|<|>|<=|>=|IS|IN|LIKE|ILIKE|BETWEEN)`
    const condRe =
      /\b(?:WHERE|AND|OR)\s+(?:NOT\s+)?(?<!\.)["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s*(?:=|!=|<>|<=|>=|<|>|\bIS\b|\bIN\b|\bNOT\s+IN\b|\bLIKE\b|\bILIKE\b|\bBETWEEN\b)/gi;
    let wm: RegExpExecArray | null;
    while ((wm = condRe.exec(masked)) !== null) {
      const col = wm[1]!;
      const relPos = wm[0].search(new RegExp(`\\b${col}\\b`));
      if (relPos >= 0) {
        const absPos = wm.index + relPos;
        // Skip qualified `t.col` or function calls `LOWER(col)`
        if (absPos > 0 && masked[absPos - 1] === ".") continue;
        checkCol(col, absPos);
      }
    }
  }

  return diagnostics;
}

/**
 * Scans a TypeScript source file for inline SQL parameter mismatches (`BUNEST_SQL001`),
 * legacy `as unknown as Promise<...>` stub casts (`BUNEST_SQL002`), and (when workspace
 * snapshots are provided) unknown entity tables (`BUNEST_SQL003`) / columns (`BUNEST_SQL004`).
 */
export function findInlineSqlDiagnostics(
  source: string,
  options?: InlineSqlDiagnosticOptions,
): InlineSqlDiagnostic[] {
  const diagnostics: InlineSqlDiagnostic[] = [];
  const entityTables = options?.snapshots
    ? collectEntitySchema(options.snapshots).tables
    : [];

  for (const match of findQueryDecoratorsInSource(source)) {
    const placeholderTokens = scanSqlPlaceholderTokens(match.sql);

    if (match.kind === "method-call") {
      if (match.callParamKeys !== undefined) {
        const knownKeys = new Set(match.callParamKeys);
        for (const tok of placeholderTokens) {
          if (tok.kind !== "named") continue;
          if (!knownKeys.has(tok.name)) {
            diagnostics.push({
              code: "BUNEST_SQL001",
              severity: "error",
              message: `SQL placeholder ":${tok.name}" is missing from the parameter object passed to query/queryOne/execute().`,
              startOffset: match.sqlStartOffset + tok.start,
              endOffset: match.sqlStartOffset + tok.end,
              paramName: tok.name,
            });
          }
        }
      }
      if (entityTables.length > 0) {
        diagnostics.push(
          ...collectEntitySchemaSqlDiagnostics(
            match.sql,
            match.sqlStartOffset,
            entityTables,
          ),
        );
      }
      continue;
    }

    const sig =
      match.member ??
      parseFollowingMemberSignature(
        source,
        match.decoratorEndOffset,
        match.decoratorStartOffset,
      );
    if (!sig) continue;

    // 1. Validate :named placeholders (skip PostgreSQL ::type casts, comments, and literals)
    const namedTokens = placeholderTokens.filter((t) => t.kind === "named");
    if (namedTokens.length > 0) {
      if (sig.objectParamFields.length > 0) {
        const knownFields = new Set(sig.objectParamFields.map((f) => f.name));
        for (const tok of namedTokens) {
          if (!knownFields.has(tok.name)) {
            diagnostics.push({
              code: "BUNEST_SQL001",
              severity: "error",
              message: `@Query placeholder ":${tok.name}" on ${sig.methodName} does not match any property on ${sig.objectParamName ?? "params"} ({ ${sig.objectParamFields.map((f) => f.name).join(", ")} }).`,
              startOffset: match.sqlStartOffset + tok.start,
              endOffset: match.sqlStartOffset + tok.end,
              paramName: tok.name,
            });
          }
        }
      } else if (!sig.hasOpenObjectParam) {
        const knownNames = new Set<string>();
        for (const alias of sig.sqlParamAliases.keys()) {
          knownNames.add(alias);
        }
        if (sig.sqlParamAliases.size === 0) {
          for (const p of sig.methodParams) {
            knownNames.add(p);
            const stripped = p.replace(/^_+/, "");
            if (stripped) knownNames.add(stripped);
          }
        }

        for (const tok of namedTokens) {
          if (!knownNames.has(tok.name)) {
            diagnostics.push({
              code: "BUNEST_SQL001",
              severity: "error",
              message: `@Query placeholder ":${tok.name}" on ${sig.methodName}() does not match any @SqlParam("${tok.name}") or parameter.`,
              startOffset: match.sqlStartOffset + tok.start,
              endOffset: match.sqlStartOffset + tok.end,
              paramName: tok.name,
            });
          }
        }
      }
    }

    // 1b. Validate positional `$N` placeholder indices against declared parameter count
    const dollarTokens = placeholderTokens.filter((t) => t.kind === "dollar");
    const hasRestParam = sig.params.some((p) => p.isRest);
    if (dollarTokens.length > 0 && !hasRestParam) {
      for (const tok of dollarTokens) {
        if (tok.index !== undefined && tok.index > sig.params.length) {
          diagnostics.push({
            code: "BUNEST_SQL001",
            severity: "error",
            message: `@Query positional placeholder "${tok.name}" on ${sig.methodName} exceeds declared parameter count (${sig.params.length}).`,
            startOffset: match.sqlStartOffset + tok.start,
            endOffset: match.sqlStartOffset + tok.end,
            paramName: tok.name,
          });
        }
      }
    }

    // 2. Suggest `return generatedQuery()` instead of `return ... as unknown as Promise<...>`
    //    (ONLY inside concrete method bodies — never bleed past property-field declarations)
    if (
      sig.declarationKind === "method" &&
      sig.bodyStartOffset !== undefined &&
      sig.bodyEndOffset !== undefined
    ) {
      const bodySlice = source.slice(sig.bodyStartOffset, sig.bodyEndOffset);
      const castMatch =
        /return\s+[^;\n]+?\s+as\s+unknown\s+as\s+Promise<[^>]+>\s*;?/.exec(
          bodySlice,
        );
      if (castMatch) {
        const start = sig.bodyStartOffset + castMatch.index;
        diagnostics.push({
          code: "BUNEST_SQL002",
          severity: "information",
          message: `Prefer \`return generatedQuery();\` from "@bunest/orm" instead of \`as unknown as Promise<...>\` stub cast.`,
          startOffset: start,
          endOffset: start + castMatch[0].length,
        });
      }
    }

    // 3. Entity table & column diagnostics (`BUNEST_SQL003` / `BUNEST_SQL004`)
    if (entityTables.length > 0) {
      diagnostics.push(
        ...collectEntitySchemaSqlDiagnostics(
          match.sql,
          match.sqlStartOffset,
          entityTables,
        ),
      );
    }
  }

  return diagnostics;
}

/**
 * Provides IntelliSense inside `@Query("...")` and raw SQL call strings:
 * - `:paramName` completions from canonical object parameter types (`(params: { id: number; completed: boolean }) => ...`),
 *   positional parameters, and `@SqlParam(...)`
 * - Table name completions from workspace `@Entity()` classes
 * - Column name completions (qualified `table.col`, `alias.col`, or unqualified) from workspace `@Entity()` fields
 * - Standard SQL keyword completions
 */
export class BunestSqlCompletionProvider
  implements vscode.CompletionItemProvider
{
  constructor(private readonly index: BunestWorkspaceIndex) {}

  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.CompletionItem[] {
    const source = document.getText();
    const offset = document.offsetAt(position);
    const ctx = extractQueryContextAtOffset(source, offset);
    if (!ctx) return [];

    const prefix = ctx.sql.slice(0, ctx.cursorOffsetInSql);
    const items: vscode.CompletionItem[] = [];

    // 1. Named placeholder completion after `:` (not `::` Postgres cast)
    if (/(?<!:):[A-Za-z0-9_]*$/.test(prefix)) {
      const seen = new Set<string>();

      // Canonical object parameter properties (`(params: { id: number; completed: boolean }) => ...`)
      for (const field of ctx.objectParamFields) {
        if (seen.has(field.name)) continue;
        seen.add(field.name);
        const item = new vscode.CompletionItem(
          field.name,
          vscode.CompletionItemKind.Variable,
        );
        item.detail = `${ctx.objectParamName ?? "params"}.${field.name}: ${field.tsType}`;
        item.sortText = `0_${field.name}`;
        items.push(item);
      }

      // Explicit `@SqlParam("alias")`
      for (const alias of ctx.sqlParamAliases.keys()) {
        if (seen.has(alias)) continue;
        seen.add(alias);
        const item = new vscode.CompletionItem(
          alias,
          vscode.CompletionItemKind.Variable,
        );
        item.detail = `@SqlParam("${alias}")`;
        item.sortText = `0_${alias}`;
        items.push(item);
      }

      // Direct method/property parameters (only when not wrapped in an explicit object parameter)
      if (ctx.objectParamFields.length === 0) {
        for (const p of ctx.params) {
          const clean = p.name.replace(/^_+/, "") || p.name;
          if (seen.has(clean)) continue;
          seen.add(clean);
          const item = new vscode.CompletionItem(
            clean,
            vscode.CompletionItemKind.Variable,
          );
          item.detail =
            p.tsType && p.tsType !== "unknown"
              ? `Parameter (${p.name}: ${p.tsType})`
              : `Parameter (${p.name})`;
          item.sortText = `0_${clean}`;
          items.push(item);
        }
      }

      return items;
    }

    const docSnap = this.index.getSnapshotForFile(document.uri.fsPath);
    const snapshots = docSnap ? [docSnap] : this.index.getAllSnapshots();
    const { tables } = collectEntitySchema(snapshots);

    // 2. Table completion after FROM / JOIN / INTO / UPDATE
    if (/\b(?:FROM|JOIN|INTO|UPDATE)\s+[A-Za-z0-9_]*$/i.test(prefix)) {
      for (const t of tables) {
        const item = new vscode.CompletionItem(
          t.tableName,
          vscode.CompletionItemKind.Struct,
        );
        item.detail = `@Entity("${t.tableName}") ${t.entityName}`;
        item.documentation = new vscode.MarkdownString(
          `Columns: ${t.columns.map((c) => `\`${c.dbName}\``).join(", ") || "(none)"}`,
        );
        item.sortText = `0_${t.tableName}`;
        items.push(item);
      }
      return items;
    }

    // 3. Column completions (qualified `table.col` / `alias.col` or unqualified)
    const maskedSql = maskSqlLiteralsAndComments(ctx.sql);
    const { refs } = extractSqlTableRefs(maskedSql);
    const tableByLower = new Map(
      tables.map((t) => [t.tableName.toLowerCase(), t] as const),
    );
    const aliasMap = new Map<string, EntityTableSchema>();
    const referencedTables: EntityTableSchema[] = [];
    for (const ref of refs) {
      const matched = tableByLower.get(ref.tableName.toLowerCase());
      if (!matched) continue;
      referencedTables.push(matched);
      aliasMap.set(ref.tableName.toLowerCase(), matched);
      if (ref.alias) aliasMap.set(ref.alias.toLowerCase(), matched);
    }

    const tableDotMatch = /\b([A-Za-z_][A-Za-z0-9_]*)\.[A-Za-z0-9_]*$/.exec(
      prefix,
    );
    const targetTables = tableDotMatch
      ? (() => {
          const qual = tableDotMatch[1]!.toLowerCase();
          const aliased = aliasMap.get(qual) ?? tableByLower.get(qual);
          return aliased ? [aliased] : [];
        })()
      : referencedTables.length > 0
        ? referencedTables
        : tables;

    const seenCols = new Set<string>();
    for (const t of targetTables) {
      for (const col of t.columns) {
        const key = `${t.tableName}.${col.dbName}`;
        if (seenCols.has(key)) continue;
        seenCols.add(key);
        const item = new vscode.CompletionItem(
          col.dbName,
          vscode.CompletionItemKind.Field,
        );
        item.detail = `${t.tableName}.${col.dbName}: ${col.typeText}`;
        item.documentation = `Entity property \`${t.entityName}.${col.propName}\``;
        item.sortText = `1_${col.dbName}`;
        items.push(item);
      }
    }

    if (!tableDotMatch) {
      for (const t of tables) {
        const item = new vscode.CompletionItem(
          t.tableName,
          vscode.CompletionItemKind.Struct,
        );
        item.detail = `Table (${t.entityName})`;
        item.sortText = `2_${t.tableName}`;
        items.push(item);
      }
      for (const kw of SQL_KEYWORDS) {
        const item = new vscode.CompletionItem(
          kw,
          vscode.CompletionItemKind.Keyword,
        );
        item.sortText = `3_${kw}`;
        items.push(item);
      }
    }

    return items;
  }
}
