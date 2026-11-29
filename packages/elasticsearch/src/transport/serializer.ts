import {
  isString,
  parseJsonl,
  trimPrefix,
  type JsonObject,
  type JsonValue,
} from "@bunest/core/common";
import type { EsQueryParams } from "../interfaces/elasticsearch-types.interface";

function stripDangerousKeys<T>(
  value: T,
  mode: boolean | "proto" | "constructor",
): T {
  if (mode === true || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, mode)) as T;
  }
  const obj = value as JsonObject;
  for (const key of Object.keys(obj)) {
    if (
      (key === "__proto__" && (mode === false || mode === "proto")) ||
      (key === "constructor" && (mode === false || mode === "constructor"))
    ) {
      delete obj[key];
      continue;
    }
    obj[key] = stripDangerousKeys(obj[key], mode);
  }
  return obj as T;
}

export class ElasticsearchSerializer {
  private readonly disableProtection: boolean | "proto" | "constructor";

  constructor(
    disablePrototypePoisoningProtection:
      | boolean
      | "proto"
      | "constructor" = false,
  ) {
    this.disableProtection = disablePrototypePoisoningProtection;
  }

  serialize(value: JsonValue | object | undefined): string {
    return isString(value) ? value : JSON.stringify(value);
  }

  ndserialize(items: ReadonlyArray<JsonValue | object>): string {
    if (items.length === 0) {
      return "";
    }
    return (
      items
        .map((item) => (isString(item) ? item : JSON.stringify(item)))
        .join("\n") + "\n"
    );
  }

  deserialize<T = JsonValue>(text: string): T {
    if (!text) {
      const empty: string | T = "";
      return empty as T;
    }
    const parsed = JSON.parse(text) as T;
    return stripDangerousKeys(parsed, this.disableProtection);
  }

  deserializeNdjson<T = JsonValue[]>(text: string): T {
    if (!text) {
      const empty: JsonValue[] | T = [];
      return empty as T;
    }
    const parsed = parseJsonl(text) as T;
    return stripDangerousKeys(parsed, this.disableProtection);
  }

  qserialize(query?: EsQueryParams | string): string {
    if (!query) return "";
    if (isString(query)) {
      return trimPrefix(query, "?");
    }
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        params.set(key, value.map(String).join(","));
      } else {
        params.set(key, String(value));
      }
    }
    return params.toString();
  }
}
