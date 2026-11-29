import {
  existsSyncPath,
  join,
  readDirSyncNames,
  statSyncPath,
} from "@bunest/core";
import type { RawNode } from "./parser";
import { BunestNode as Node } from "./source-file";
import { SyntaxKind } from "./syntax-kind";

export const DEFAULT_IGNORED_TS_DIRS: ReadonlySet<string> = new Set([
  "node_modules",
  "dist",
  ".git",
  ".bunest",
  "coverage",
  ".cache",
  ".turbo",
]);

export function isSourceTsFile(filePath: string): boolean {
  if (!filePath.endsWith(".ts") && !filePath.endsWith(".tsx")) return false;
  if (filePath.endsWith(".d.ts")) return false;
  if (/\.(?:spec|test)\.tsx?$/i.test(filePath)) return false;
  return true;
}

export function walkTsSourceFiles(
  dir: string,
  ignoredDirs: ReadonlySet<string> = DEFAULT_IGNORED_TS_DIRS,
): string[] {
  if (!existsSyncPath(dir)) return [];
  const results: string[] = [];
  let entries: string[];
  try {
    entries = readDirSyncNames(dir);
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (ignoredDirs.has(entry)) continue;
    const full = join(dir, entry);
    let stat;
    try {
      stat = statSyncPath(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      results.push(...walkTsSourceFiles(full, ignoredDirs));
    } else if (stat.isFile() && isSourceTsFile(full)) {
      results.push(full);
    }
  }
  return results.sort();
}

export function unwrapExpr(expr: Node | undefined): Node | undefined {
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

export const unwrapParensAndAs = unwrapExpr;

export function unwrapRawExpr(node: RawNode | undefined): RawNode | undefined {
  let curr = node;
  while (curr) {
    if (
      curr.kind === SyntaxKind.ParenthesizedExpression ||
      curr.kind === SyntaxKind.AsExpression ||
      curr.kind === SyntaxKind.SatisfiesExpression
    ) {
      curr = (curr as RawNode & { readonly expression: RawNode }).expression;
      continue;
    }
    break;
  }
  return curr;
}

export function extractStringLiteral(
  expr: Node | undefined,
): string | undefined {
  const unwrapped = unwrapExpr(expr);
  if (!unwrapped) return undefined;
  if (
    Node.isStringLiteral(unwrapped) ||
    Node.isNoSubstitutionTemplateLiteral(unwrapped)
  ) {
    return unwrapped.getLiteralValue();
  }
  return undefined;
}

export function extractStringOrArrayLiterals(expr: Node | undefined): string[] {
  const unwrapped = unwrapExpr(expr);
  if (!unwrapped) return [];
  const single = extractStringLiteral(unwrapped);
  if (single !== undefined) return [single];
  if (Node.isArrayLiteralExpression(unwrapped)) {
    const out: string[] = [];
    for (const el of unwrapped.getElements()) {
      if (Node.isExpression(el)) {
        const s = extractStringLiteral(el);
        if (s !== undefined) out.push(s);
      }
    }
    return out;
  }
  return [];
}
