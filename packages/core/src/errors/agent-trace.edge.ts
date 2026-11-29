/**
 * Minimal Edge stub for `agent-trace.ts` (ADR-021).
 *
 * Selected automatically by `bunest build --preset=cloudflare` and
 * `bunest build --preset=deno-deploy` so Edge V8 isolate bundles drop dev-only
 * filesystem JSONL tracing and stack-frame parsing (`agent-trace.ts`).
 */
import {
  createServerlessError,
  isEdgeRuntime,
} from "../common/runtime/runtime-compat";

export type PipelineTraceStage =
  | "routing"
  | "security"
  | "middleware"
  | "guard"
  | "interceptor"
  | "param"
  | "pipe"
  | "handler"
  | "serialization"
  | "filter"
  | "unknown";

export interface AgentStackFrame {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly fn?: string;
}

export interface AgentErrorTrace {
  readonly id: string;
  readonly timestamp: string;
  readonly method: string;
  readonly path: string;
  readonly statusCode: number;
  readonly stage: PipelineTraceStage;
  readonly controller?: string;
  readonly handler?: string;
  readonly code?: string;
  readonly name: string;
  readonly message: string;
  readonly details?: unknown;
  readonly fixes?: readonly string[];
  readonly docs?: string;
  readonly appFrames: readonly AgentStackFrame[];
}

export interface BuildAgentErrorTraceInput {
  readonly id?: string;
  readonly method: string;
  readonly path: string;
  readonly statusCode: number;
  readonly stage?: PipelineTraceStage;
  readonly controller?: string;
  readonly handler?: string;
  readonly error: unknown;
  readonly cwd?: string;
}

export interface AgentTraceStoreOptions {
  readonly maxEntries?: number;
  readonly filePath?: string;
  readonly cwd?: string;
}

export function extractAppStackFrames(
  _stack: string | undefined,
  _cwd = "",
  _maxFrames = 8,
): AgentStackFrame[] {
  return [];
}

export function generateTraceRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

export function buildAgentErrorTrace(
  input: BuildAgentErrorTraceInput,
): AgentErrorTrace {
  const err = input.error;
  return {
    id: input.id ?? generateTraceRequestId(),
    timestamp: new Date().toISOString(),
    method: input.method.toUpperCase(),
    path: input.path,
    statusCode: input.statusCode,
    stage: input.stage ?? "unknown",
    ...(input.controller ? { controller: input.controller } : {}),
    ...(input.handler ? { handler: input.handler } : {}),
    name: err instanceof Error ? err.name : "Error",
    message: err instanceof Error ? err.message : String(err),
    appFrames: [],
  };
}

export function formatAgentErrorTrace(trace: AgentErrorTrace): string {
  return `[${trace.id}] ${trace.statusCode} ${trace.method} ${trace.path} ${trace.name}: ${trace.message}`;
}

export class AgentErrorTraceStore {
  public readonly cwd: string;

  constructor(options: AgentTraceStoreOptions = {}) {
    if (options.filePath || isEdgeRuntime()) {
      throw createServerlessError(
        "BUNEST_E061",
        'Dev diagnostics ("AgentErrorTraceStore") is not supported in Edge isolate runtimes. Remove `app.enableDevDiagnostics()` or run on a Tier-1 Bun runtime.',
        {
          operation: "AgentErrorTraceStore",
          ...(options.filePath ? { filePath: options.filePath } : {}),
        },
      );
    }
    this.cwd = options.cwd ?? "";
  }

  record(_trace: AgentErrorTrace): void {}

  async flush(): Promise<void> {}

  list(_limit = 20): readonly AgentErrorTrace[] {
    return [];
  }

  getById(_id: string): AgentErrorTrace | undefined {
    return undefined;
  }

  clear(): void {}

  formatForAgent(_limit = 10): string {
    return "No runtime error traces recorded.";
  }
}

export function readAgentErrorTracesFromFile(
  filePath: string,
  _limit = 20,
): Promise<AgentErrorTrace[]> {
  return Promise.reject(
    createServerlessError(
      "BUNEST_E061",
      `Reading error trace file "${filePath}" is not supported in Edge isolate runtimes.`,
      { operation: "readAgentErrorTracesFromFile", filePath },
    ),
  );
}
