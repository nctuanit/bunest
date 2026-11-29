export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Reads a TypeScript string literal (`"..."`, `'...'`, or `` `...` ``) starting at `quoteIdx`.
 * Returns the raw content between quotes and the index right after the closing quote.
 */
export function readTsStringLiteral(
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
export function findMatchingDelimiter(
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

const COMMA_SEPARATOR: ReadonlySet<string> = new Set([","]);

/**
 * Splits a top-level delimiter-separated list (respecting nested brackets/strings/comments).
 */
export function splitTopLevel(
  raw: string,
  separators: ReadonlySet<string> = COMMA_SEPARATOR,
): string[] {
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
