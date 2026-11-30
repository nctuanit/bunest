/**
 * Zero-dependency JSX/TSX -> HTML runtime, `.env` parser, and multi-extension
 * classifier for the Bunest Browser Playground.
 */

export const BUNEST_JSX_SYMBOL = Symbol.for("bunest.playground.jsx");

export interface BunestJsxVNode {
  readonly [BUNEST_JSX_SYMBOL]: true;
  readonly html: string;
  toString(): string;
}

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const RAW_TEXT_TAGS = new Set(["script", "style"]);

function escapeHtmlText(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeHtmlAttr(str: string): string {
  return escapeHtmlText(str).replaceAll('"', "&quot;");
}

function camelToKebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function formatStyleObject(style: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(style)) {
    if (v === undefined || v === null || v === false) continue;
    const key = k.startsWith("--") ? k : camelToKebab(k);
    parts.push(`${key}:${String(v)}`);
  }
  return parts.join(";");
}

export function isJsxVNode(value: unknown): value is BunestJsxVNode {
  return (
    typeof value === "object" &&
    value !== null &&
    BUNEST_JSX_SYMBOL in value &&
    (value as Record<symbol, unknown>)[BUNEST_JSX_SYMBOL] === true
  );
}

export function createRawHtmlVNode(html: string): BunestJsxVNode {
  return {
    [BUNEST_JSX_SYMBOL]: true,
    html,
    toString() {
      return html;
    },
  };
}

function renderChild(child: unknown, rawText: boolean): string {
  if (child === null || child === undefined || typeof child === "boolean") {
    return "";
  }
  if (Array.isArray(child)) {
    return child.map((c) => renderChild(c, rawText)).join("");
  }
  if (isJsxVNode(child)) {
    return child.html;
  }
  const str = String(child);
  return rawText ? str : escapeHtmlText(str);
}

export const JsxFragment = Symbol.for("bunest.playground.jsx.fragment");

export function createJsxElement(
  type: unknown,
  props: Record<string, unknown> | null | undefined,
  ...children: unknown[]
): BunestJsxVNode {
  const flatChildren = children.length === 1 ? children[0] : children;

  if (type === JsxFragment) {
    return createRawHtmlVNode(renderChild(children, false));
  }

  if (typeof type === "function") {
    const mergedProps: Record<string, unknown> = { ...(props ?? {}) };
    if (children.length > 0 && mergedProps.children === undefined) {
      mergedProps.children = flatChildren;
    }
    const rendered = (type as (p: Record<string, unknown>) => unknown)(
      mergedProps,
    );
    if (isJsxVNode(rendered)) return rendered;
    return createRawHtmlVNode(renderChild(rendered, false));
  }

  const tag = String(type);
  const lowerTag = tag.toLowerCase();
  const isRaw = RAW_TEXT_TAGS.has(lowerTag);

  let attrStr = "";
  let dangerousHtml: string | undefined;

  if (props && typeof props === "object") {
    for (const [rawKey, val] of Object.entries(props)) {
      if (
        rawKey === "children" ||
        rawKey === "key" ||
        val === undefined ||
        val === null ||
        val === false
      ) {
        continue;
      }
      if (
        rawKey === "dangerouslySetInnerHTML" &&
        typeof val === "object" &&
        val !== null &&
        "__html" in val
      ) {
        dangerousHtml = String((val as { __html: unknown }).__html ?? "");
        continue;
      }
      const attrName =
        rawKey === "className"
          ? "class"
          : rawKey === "htmlFor"
            ? "for"
            : rawKey;
      if (val === true) {
        attrStr += ` ${attrName}`;
      } else if (attrName === "style" && typeof val === "object") {
        const css = formatStyleObject(val as Record<string, unknown>);
        if (css) attrStr += ` style="${escapeHtmlAttr(css)}"`;
      } else {
        attrStr += ` ${attrName}="${escapeHtmlAttr(String(val))}"`;
      }
    }
  }

  if (VOID_TAGS.has(lowerTag)) {
    return createRawHtmlVNode(`<${tag}${attrStr} />`);
  }

  const inner =
    dangerousHtml !== undefined
      ? dangerousHtml
      : renderChild(children, isRaw);

  return createRawHtmlVNode(`<${tag}${attrStr}>${inner}</${tag}>`);
}

export function jsxVNodeToResponse(vnode: BunestJsxVNode): Response {
  const trimmed = vnode.html.trimStart();
  const html = /^<!doctype/i.test(trimmed)
    ? vnode.html
    : /^<html[\s>]/i.test(trimmed)
      ? `<!DOCTYPE html>\n${vnode.html}`
      : vnode.html;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export function parseDotEnv(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const cleaned = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIdx = cleaned.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = cleaned.slice(0, eqIdx).trim();
    let val = cleaned.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

export type PlaygroundFileKind = "code" | "json" | "env" | "text";

export function classifyFileExtension(filePath: string): PlaygroundFileKind {
  const lower = filePath.toLowerCase();
  const baseName = lower.split("/").pop() ?? lower;
  if (baseName === ".env" || baseName.startsWith(".env.") || lower.endsWith(".env")) {
    return "env";
  }
  if (lower.endsWith(".json")) {
    return "json";
  }
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(lower)) {
    return "code";
  }
  return "text";
}
