import { BODY_SANITIZED_SYMBOL } from "../../constants/tokens";
import type { ValidationError } from "../../interfaces/validation.interface";

/**
 * Property keys that can trigger prototype pollution attacks when present
 * as own properties on untrusted payloads (ADR-009).
 */
export const DANGEROUS_PROTOTYPE_KEYS = /* @__PURE__ */ Object.freeze([
  "__proto__",
  "constructor",
  "prototype",
] as const);

export type DangerousPrototypeKey = (typeof DANGEROUS_PROTOTYPE_KEYS)[number];

export interface DangerousKeyViolation {
  readonly path: string;
  readonly key: DangerousPrototypeKey;
  readonly segments: readonly (string | number)[];
}

export function isNonTraversableObject(value: object): boolean {
  if (
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value) ||
    value instanceof Map ||
    value instanceof Set ||
    value instanceof WeakMap ||
    value instanceof WeakSet
  ) {
    return true;
  }

  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return true;
  }
  if (typeof URL !== "undefined" && value instanceof URL) {
    return true;
  }
  if (
    typeof ReadableStream !== "undefined" &&
    value instanceof ReadableStream
  ) {
    return true;
  }
  if (typeof Response !== "undefined" && value instanceof Response) {
    return true;
  }
  if (typeof Request !== "undefined" && value instanceof Request) {
    return true;
  }

  return false;
}

/**
 * Returns `true` when `value` is a built-in non-record object (e.g. `Date`, `Map`,
 * `Promise`, `Error`, `Headers`, `FormData`, `Response`, `ReadableStream`) rather
 * than a plain object or user class instance.
 */
export function isNonRecordBuiltIn(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    return false;
  }
  if (
    isNonTraversableObject(value) ||
    value instanceof Promise ||
    value instanceof Error
  ) {
    return true;
  }
  if (typeof Headers !== "undefined" && value instanceof Headers) return true;
  if (typeof FormData !== "undefined" && value instanceof FormData) return true;
  return false;
}

/**
 * Scans `value` for own dangerous prototype keys unless it has already been
 * pre-sanitized by the HTTP body parser (`BODY_SANITIZED_SYMBOL`).
 */
export function findUnsanitizedDangerousKeys(
  value: unknown,
): DangerousKeyViolation[] | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    (value as Record<PropertyKey, unknown>)[BODY_SANITIZED_SYMBOL] === true
  ) {
    return undefined;
  }
  const violations = findDangerousKeys(value);
  return violations.length > 0 ? violations : undefined;
}

function appendSegment(parentPath: string, segment: string | number): string {
  if (typeof segment === "number") {
    return `${parentPath}[${segment}]`;
  }
  return parentPath.length > 0 ? `${parentPath}.${segment}` : segment;
}

/**
 * Recursively scans an untrusted value for own dangerous keys
 * (`"__proto__"`, `"constructor"`, `"prototype"`) using `Object.hasOwn`.
 * Guards against cyclic object graphs.
 */
export function findDangerousKeys(value: unknown): DangerousKeyViolation[] {
  const violations: DangerousKeyViolation[] = [];
  const activeAncestors = new Set<object>();

  const walk = (
    current: unknown,
    currentPath: string,
    segments: readonly (string | number)[],
  ): void => {
    if (typeof current !== "object" || current === null) {
      return;
    }

    if (activeAncestors.has(current)) {
      return;
    }

    activeAncestors.add(current);
    try {
      for (const dangerousKey of DANGEROUS_PROTOTYPE_KEYS) {
        if (Object.hasOwn(current, dangerousKey)) {
          violations.push({
            path: appendSegment(currentPath, dangerousKey),
            key: dangerousKey,
            segments: [...segments, dangerousKey],
          });
        }
      }

      if (isNonTraversableObject(current)) {
        return;
      }

      if (Array.isArray(current)) {
        for (let i = 0; i < current.length; i += 1) {
          walk(current[i], appendSegment(currentPath, i), [...segments, i]);
        }
        return;
      }

      const record = current as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        if (
          key === "__proto__" ||
          key === "constructor" ||
          key === "prototype"
        ) {
          continue;
        }
        walk(record[key], appendSegment(currentPath, key), [...segments, key]);
      }
    } finally {
      activeAncestors.delete(current);
    }
  };

  walk(value, "", []);
  return violations;
}

/**
 * Converts dangerous prototype-key violations into standard `class-validator`
 * `ValidationError` trees so both the default normalizer and custom
 * `exceptionFactory` callbacks receive a uniform error shape.
 */
export function buildDangerousKeyValidationErrors(
  violations: readonly DangerousKeyViolation[],
): ValidationError[] {
  return violations.map((violation) => {
    const leaf: ValidationError = {
      property: violation.key,
      children: [],
      constraints: {
        forbiddenKey: `property ${violation.key} is not allowed`,
      },
    };

    let current: ValidationError = leaf;
    for (let i = violation.segments.length - 2; i >= 0; i -= 1) {
      current = {
        property: String(violation.segments[i]),
        children: [current],
      };
    }

    return current;
  });
}

/**
 * Returns a sanitized copy of a plain payload with any own dangerous prototype
 * keys (`"__proto__"`, `"constructor"`, `"prototype"`) removed recursively.
 */
export function stripDangerousKeys<T>(value: T): T {
  const seen = new WeakMap<object, unknown>();

  const clone = (current: unknown): unknown => {
    if (typeof current !== "object" || current === null) {
      return current;
    }

    if (isNonTraversableObject(current)) {
      return current;
    }

    if (seen.has(current)) {
      return seen.get(current);
    }

    if (Array.isArray(current)) {
      const arr: unknown[] = [];
      seen.set(current, arr);
      for (let i = 0; i < current.length; i += 1) {
        arr.push(clone(current[i]));
      }
      return arr;
    }

    const proto = Object.getPrototypeOf(current);
    const out: Record<string, unknown> =
      proto === null ? Object.create(null) : {};
    seen.set(current, out);

    for (const key of Object.keys(current)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      out[key] = clone((current as Record<string, unknown>)[key]);
    }

    return out;
  };

  return clone(value) as T;
}
