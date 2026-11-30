import {
  HttpException,
  StreamableFile,
  type JsonArray,
  type JsonObject,
  type JsonValue,
} from "../../common/index";
import type { RequestContext } from "../context/request-context";

/**
 * Canonical 11-stage HTTP execution pipeline identifiers plus the Exception Filter boundary (ADR-008).
 */
export type PipelineStageNumber =
  | "01"
  | "02"
  | "03"
  | "04"
  | "05"
  | "06"
  | "07"
  | "08"
  | "09"
  | "10"
  | "11"
  | "EX";

export type PipelineStageStatus =
  | "passed"
  | "skipped"
  | "short-circuited"
  | "failed";

export interface PipelineStageEvent {
  readonly num: PipelineStageNumber;
  readonly id: string;
  readonly name: string;
  readonly status: PipelineStageStatus;
  readonly durationMs: number;
  readonly summary: string;
  readonly detail?: JsonObject;
}

export type PipelineTraceHook = (
  event: PipelineStageEvent,
  ctx: RequestContext,
) => void;

export type CompiledRouteLane = "native-zig" | "fallback-radix";

export interface CompiledRouteParameterDiagnostic {
  readonly index: number;
  readonly source: string;
  readonly key?: string;
  readonly metatype?: string;
}

export interface CompiledRouteDiagnostic {
  readonly method: string;
  readonly path: string;
  readonly fullPath: string;
  readonly controller: string;
  readonly handler: string;
  readonly lane: CompiledRouteLane;
  readonly fallbackReason?: string;
  readonly requiresRequestScope: boolean;
  readonly guards: readonly string[];
  readonly interceptors: readonly string[];
  readonly pipes: readonly string[];
  readonly filters: readonly string[];
  readonly parameters: readonly CompiledRouteParameterDiagnostic[];
  readonly httpCode?: number;
  readonly isSse: boolean;
}

export interface ParamPipeTraceStep {
  readonly pipeName: string;
  readonly before: JsonValue;
  readonly after: JsonValue;
  readonly durationMs: number;
}

export interface ParamResolutionTrace {
  readonly index: number;
  readonly source: string;
  readonly key?: string;
  readonly metatype?: string;
  readonly extracted: JsonValue;
  readonly finalValue: JsonValue;
  readonly extractMs: number;
  readonly pipesMs: number;
  readonly pipes: readonly ParamPipeTraceStep[];
}

export interface ParamTraceCollector {
  readonly onParamResolved: (trace: ParamResolutionTrace) => void;
  readonly onParamFailed: (
    index: number,
    source: string,
    key: string | undefined,
    pipeName: string | undefined,
    extracted: JsonValue,
    durationMs: number,
  ) => void;
}

type InspectableTraceInput =
  | JsonValue
  | object
  | ((...args: never[]) => void)
  | symbol
  | bigint
  | undefined;

const MAX_TRACE_DEPTH = 3;
const MAX_TRACE_KEYS = 20;
const MAX_TRACE_ARRAY_ITEMS = 12;
const MAX_TRACE_STRING_LEN = 240;

export function traceNowMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function roundTraceMs(ms: number): number {
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.round(ms * 1000) / 1000;
}

export function formatTraceTargetName(target: InspectableTraceInput): string {
  if (typeof target === "function") {
    return target.name || "<anonymous>";
  }
  if (typeof target === "object" && target !== null) {
    const ctorName = target.constructor?.name;
    if (ctorName && ctorName !== "Object") {
      return ctorName;
    }
    return "<instance>";
  }
  return String(target);
}

/**
 * Safely converts an arbitrary runtime value into a bounded JSON-serializable preview
 * suitable for X-Ray pipeline inspection without circular-reference crashes.
 */
export function summarizeTraceValue(
  value: InspectableTraceInput,
  depth = 0,
  seen: WeakSet<object> = new WeakSet<object>(),
): JsonValue {
  if (value === null) return null;
  if (value === undefined) return "[undefined]";
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "bigint") return `${value.toString()}n`;
  if (typeof value === "symbol") return value.toString();
  if (typeof value === "function") {
    return `[Function ${value.name || "anonymous"}]`;
  }
  if (typeof value === "string") {
    return value.length > MAX_TRACE_STRING_LEN
      ? `${value.slice(0, MAX_TRACE_STRING_LEN)}… (${value.length} chars)`
      : value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof RegExp) {
    return value.toString();
  }
  if (value instanceof Response) {
    return {
      __type: "Response",
      status: value.status,
      contentType: value.headers.get("content-type") ?? undefined,
    };
  }
  if (value instanceof Request) {
    return {
      __type: "Request",
      method: value.method,
      url: value.url,
    };
  }
  if (value instanceof Headers) {
    const out: JsonObject = {};
    value.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  if (value instanceof StreamableFile) {
    return "[StreamableFile]";
  }
  if (typeof ReadableStream !== "undefined" && value instanceof ReadableStream) {
    return "[ReadableStream]";
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return `[Blob ${value.size}B ${value.type || "application/octet-stream"}]`;
  }
  if (value instanceof HttpException) {
    const resp = value.getResponse();
    return {
      name: value.name,
      status: value.getStatus(),
      response: summarizeTraceValue(
        resp as InspectableTraceInput,
        depth + 1,
        seen,
      ),
    };
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  if (depth >= MAX_TRACE_DEPTH) {
    return Array.isArray(value)
      ? `[Array(${value.length})]`
      : `[${formatTraceTargetName(value)}]`;
  }

  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const arr: JsonArray = [];
    const limit = Math.min(value.length, MAX_TRACE_ARRAY_ITEMS);
    for (let i = 0; i < limit; i++) {
      arr.push(
        summarizeTraceValue(
          value[i] as InspectableTraceInput,
          depth + 1,
          seen,
        ),
      );
    }
    if (value.length > limit) {
      arr.push(`… +${value.length - limit} more`);
    }
    return arr;
  }

  if (value instanceof Map) {
    const out: JsonObject = {};
    let count = 0;
    for (const [k, v] of value.entries()) {
      if (count >= MAX_TRACE_KEYS) {
        out["…"] = `+${value.size - count} more`;
        break;
      }
      out[String(k)] = summarizeTraceValue(
        v as InspectableTraceInput,
        depth + 1,
        seen,
      );
      count++;
    }
    return out;
  }

  if (value instanceof Set) {
    const arr: JsonArray = [];
    let count = 0;
    for (const item of value.values()) {
      if (count >= MAX_TRACE_ARRAY_ITEMS) {
        arr.push(`… +${value.size - count} more`);
        break;
      }
      arr.push(
        summarizeTraceValue(item as InspectableTraceInput, depth + 1, seen),
      );
      count++;
    }
    return arr;
  }

  const out: JsonObject = {};
  const keys = Object.keys(value);
  const limit = Math.min(keys.length, MAX_TRACE_KEYS);
  for (let i = 0; i < limit; i++) {
    const key = keys[i]!;
    try {
      const prop = Reflect.get(value, key) as InspectableTraceInput;
      out[key] = summarizeTraceValue(prop, depth + 1, seen);
    } catch {
      out[key] = "[Unreadable]";
    }
  }
  if (keys.length > limit) {
    out["…"] = `+${keys.length - limit} more keys`;
  }
  return out;
}
