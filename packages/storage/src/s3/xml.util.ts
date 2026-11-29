import { escapeHtml, escapeRegExp, isObject } from "@bunest/core/common";

/** Primitive value produced by `Bun.XML.parse()`. */
export type XmlPrimitive = string | number | boolean | null;

/** Recursive node value produced by `Bun.XML.parse()`. */
export type XmlValue = XmlPrimitive | XmlNode | XmlValue[];

/** Parsed XML element object map. */
export interface XmlNode {
  [key: string]: XmlValue | undefined;
}

export function decodeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function encodeXml(text: string): string {
  return escapeHtml(text).replaceAll("&#x27;", "&apos;");
}

function isXmlNode(value: XmlValue | undefined): value is XmlNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses an S3 XML response document via Bun's native `Bun.XML.parse()`.
 * Returns `undefined` when the input is empty or not valid XML.
 */
export function parseS3Xml(xml: string): XmlNode | undefined {
  const trimmed = xml.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = Bun.XML.parse(trimmed);
    return isObject(parsed) ? (parsed as XmlNode) : undefined;
  } catch {
    return undefined;
  }
}

function findFirstTagValue(
  node: XmlValue | undefined,
  tag: string,
): string | undefined {
  if (node === null || node === undefined) return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findFirstTagValue(item, tag);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  if (!isXmlNode(node)) return undefined;
  if (Object.hasOwn(node, tag)) {
    const val = node[tag];
    if (val === null || val === undefined) return "";
    if (
      typeof val === "string" ||
      typeof val === "number" ||
      typeof val === "boolean"
    ) {
      return String(val);
    }
    if (Array.isArray(val) && val.length > 0) {
      const first = val[0];
      if (
        typeof first === "string" ||
        typeof first === "number" ||
        typeof first === "boolean"
      ) {
        return String(first);
      }
    }
  }
  for (const child of Object.values(node)) {
    const hit = findFirstTagValue(child, tag);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** Extracts all objects/records matching `<tag>` via native `Bun.XML.parse()`. */
export function xmlNodes(xml: string, tag: string): XmlNode[] {
  const parsed = parseS3Xml(xml);
  if (!parsed) return [];
  const results: XmlNode[] = [];
  const visit = (node: XmlValue | undefined): void => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (!isXmlNode(node)) return;
    if (Object.hasOwn(node, tag)) {
      const val = node[tag];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (isXmlNode(item)) {
            results.push(item);
          }
        }
      } else if (isXmlNode(val)) {
        results.push(val);
      }
    }
    for (const child of Object.values(node)) {
      visit(child);
    }
  };
  visit(parsed);
  return results;
}

/** The inner XML of every `<tag>` element (and `''` for `<tag/>`). */
export function xmlElements(xml: string, tag: string): string[] {
  const escaped = escapeRegExp(tag);
  const re = new RegExp(
    `<${escaped}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</${escaped}>)`,
    "g",
  );
  const out: string[] = [];
  for (const match of xml.matchAll(re)) {
    out.push(match[1] ?? "");
  }
  return out;
}

/** The decoded text of the first `<tag>` element (powered by `Bun.XML.parse()`). */
export function xmlText(xml: string, tag: string): string | undefined {
  const parsed = parseS3Xml(xml);
  if (parsed) {
    const found = findFirstTagValue(parsed, tag);
    if (found !== undefined) return found;
  }
  const elements = xmlElements(xml, tag);
  if (elements.length === 0) {
    return undefined;
  }
  return decodeXml(elements[0]!);
}
