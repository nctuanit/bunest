/**
 * Self-contained browser/worker message protocol for Bunest Interactive Playground.
 * Structurally compatible with `@bunest/core`, `@bunest/observability/devtools`,
 * and `@bunest/swagger` without pulling Bun runtime types into browser DOM checks.
 */

export type PlaygroundJsonPrimitive = string | number | boolean | null;
export type PlaygroundJsonArray = PlaygroundJsonValue[];
export type PlaygroundJsonObject = {
  [key: string]: PlaygroundJsonValue | undefined;
};
export type PlaygroundJsonValue =
  | PlaygroundJsonPrimitive
  | PlaygroundJsonObject
  | PlaygroundJsonArray;

export type PlaygroundStageNumber =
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

export type PlaygroundStageStatus =
  | "passed"
  | "skipped"
  | "short-circuited"
  | "failed";

export interface PlaygroundPipelineStageEvent {
  readonly num: PlaygroundStageNumber;
  readonly id: string;
  readonly name: string;
  readonly status: PlaygroundStageStatus;
  readonly durationMs: number;
  readonly summary: string;
  readonly detail?: PlaygroundJsonObject;
}

export interface PlaygroundRouteDiagnostic {
  readonly method: string;
  readonly path: string;
  readonly fullPath: string;
  readonly controller: string;
  readonly handler: string;
  readonly lane: "native-zig" | "fallback-radix";
  readonly fallbackReason?: string;
  readonly requiresRequestScope: boolean;
  readonly guards: readonly string[];
  readonly interceptors: readonly string[];
  readonly pipes: readonly string[];
  readonly filters: readonly string[];
  readonly parameters: readonly {
    readonly index: number;
    readonly source: string;
    readonly key?: string;
    readonly metatype?: string;
  }[];
  readonly httpCode?: number;
  readonly isSse: boolean;
}

export interface PlaygroundDevtoolsGraph {
  readonly generatedAt: string;
  readonly modules: readonly {
    readonly id: string;
    readonly name: string;
    readonly isGlobal: boolean;
    readonly isDynamic: boolean;
    readonly imports: readonly string[];
    readonly exports: readonly string[];
    readonly controllers: readonly string[];
    readonly providers: readonly string[];
    readonly initTimeMs?: number;
  }[];
  readonly edges: readonly {
    readonly from: string;
    readonly to: string;
    readonly type: "import" | "re-export" | "provider-dependency";
  }[];
  readonly providers: readonly {
    readonly id: string;
    readonly moduleId: string;
    readonly moduleName: string;
    readonly token: string;
    readonly kind: string;
    readonly scope: string;
    readonly isExported: boolean;
    readonly dependencies: readonly string[];
    readonly initTimeMs?: number;
  }[];
  readonly controllers: readonly {
    readonly moduleId: string;
    readonly moduleName: string;
    readonly name: string;
    readonly path: string | readonly string[];
    readonly scope: string;
    readonly routeCount: number;
    readonly initTimeMs?: number;
  }[];
  readonly serializedGraph?: {
    readonly nodes: Readonly<
      Record<
        string,
        {
          readonly label: string;
          readonly metadata?: { readonly type?: string };
        }
      >
    >;
    readonly edges: Readonly<
      Record<string, { readonly source: string; readonly target: string }>
    >;
  };
}

export interface PlaygroundOpenApiSchema {
  readonly $ref?: string;
  readonly type?: string | readonly string[];
  readonly description?: string;
  readonly example?: unknown;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, PlaygroundOpenApiSchema>>;
}

export interface PlaygroundOpenApiParameter {
  readonly name: string;
  readonly in: string;
}

export interface PlaygroundOpenApiResponse {
  readonly description?: string;
}

export interface PlaygroundOpenApiOperation {
  readonly summary?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly parameters?: readonly PlaygroundOpenApiParameter[];
  readonly requestBody?: {
    readonly content?: Readonly<
      Record<string, { readonly schema?: PlaygroundOpenApiSchema }>
    >;
  };
  readonly responses?: Readonly<Record<string, PlaygroundOpenApiResponse>>;
}

export interface PlaygroundOpenApiDocument {
  readonly openapi: string;
  readonly info: { readonly title: string; readonly version: string };
  readonly paths: Readonly<
    Record<string, Readonly<Record<string, PlaygroundOpenApiOperation | undefined>>>
  >;
  readonly components?: {
    readonly schemas?: Readonly<Record<string, PlaygroundOpenApiSchema>>;
  };
}

export interface PlaygroundFile {
  readonly path: string;
  readonly content: string;
  /** Optional pre-emitted CommonJS JS produced by Monaco's official TypeScript 5.9 compiler. */
  readonly compiledJs?: string;
}

export interface PlaygroundConsoleEntry {
  readonly id: number;
  readonly level: "log" | "info" | "warn" | "error" | "debug";
  readonly timestamp: string;
  readonly source: "bunest" | "user" | "system" | "browser";
  readonly message: string;
}

export interface PlaygroundPartialGraphNode {
  readonly id: string;
  readonly name: string;
  readonly kind: "module" | "controller" | "provider";
  readonly scope?: string;
  readonly moduleName: string;
  readonly isError?: boolean;
}

export interface PlaygroundPartialGraphEdge {
  readonly from: string;
  readonly to: string;
  readonly type: "import" | "provides" | "provider-dependency";
  readonly isError?: boolean;
}

export interface PlaygroundPartialGraph {
  readonly nodes: readonly PlaygroundPartialGraphNode[];
  readonly edges: readonly PlaygroundPartialGraphEdge[];
  readonly errorTokens: readonly string[];
}

export interface PlaygroundIsolateMetrics {
  readonly state: "cold" | "warm";
  readonly snapshotHit: boolean;
  readonly cacheHits: number;
  readonly totalCodeFiles: number;
  readonly lazyPackagesLoaded: readonly string[];
  readonly deferredOpenApi: boolean;
  readonly requestCount: number;
}

export interface PlaygroundBootSuccess {
  readonly ok: true;
  readonly bootMs: number;
  readonly transpileMs: number;
  readonly routes: readonly PlaygroundRouteDiagnostic[];
  readonly graph: PlaygroundDevtoolsGraph;
  readonly openapi: PlaygroundOpenApiDocument | null;
  readonly logs: readonly PlaygroundConsoleEntry[];
  readonly isolate?: PlaygroundIsolateMetrics;
}

export interface PlaygroundBootFailure {
  readonly ok: false;
  readonly phase: "transpile" | "evaluate" | "bootstrap";
  readonly name: string;
  readonly message: string;
  readonly code?: string;
  readonly title?: string;
  readonly summary?: string;
  readonly fixes?: readonly string[];
  readonly example?: string;
  readonly docsUrl?: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  readonly stack?: string;
  readonly partialGraph?: PlaygroundPartialGraph;
  readonly logs: readonly PlaygroundConsoleEntry[];
}

export type PlaygroundBootResult = PlaygroundBootSuccess | PlaygroundBootFailure;

export interface PlaygroundHttpRequestInput {
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

export interface PlaygroundHttpResult {
  readonly ok: true;
  readonly status: number;
  readonly statusText: string;
  readonly durationMs: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyText: string;
  readonly isJson: boolean;
  readonly stages: readonly PlaygroundPipelineStageEvent[];
  readonly logs: readonly PlaygroundConsoleEntry[];
  readonly requestMeta?: PlaygroundJsonObject;
  readonly directChannel?: boolean;
}

export interface PlaygroundHttpErrorResult {
  readonly ok: false;
  readonly message: string;
  readonly stack?: string;
  readonly logs: readonly PlaygroundConsoleEntry[];
}

export type PlaygroundRequestResponse =
  | PlaygroundHttpResult
  | PlaygroundHttpErrorResult;

export type PlaygroundWorkerRequest =
  | {
      readonly id: number;
      readonly type: "WARM";
    }
  | {
      readonly id: number;
      readonly type: "BOOT";
      readonly files: readonly PlaygroundFile[];
      readonly deferOpenApi?: boolean;
      readonly force?: boolean;
    }
  | {
      readonly id: number;
      readonly type: "REQUEST";
      readonly request: PlaygroundHttpRequestInput;
    }
  | {
      readonly id: number;
      readonly type: "GET_OPENAPI";
    }
  | {
      readonly id: number;
      readonly type: "ATTACH_PREVIEW_PORT";
      readonly channelToken: string;
    }
  | {
      readonly id: number;
      readonly type: "RESET";
    };

export type PlaygroundWorkerResponse =
  | {
      readonly id: number;
      readonly type: "WARM_OK";
      readonly warmMs: number;
    }
  | {
      readonly id: number;
      readonly type: "BOOT_RESULT";
      readonly result: PlaygroundBootResult;
    }
  | {
      readonly id: number;
      readonly type: "REQUEST_RESULT";
      readonly result: PlaygroundRequestResponse;
    }
  | {
      readonly id: number;
      readonly type: "OPENAPI_RESULT";
      readonly openapi: PlaygroundOpenApiDocument | null;
    }
  | {
      readonly id: 0;
      readonly type: "PREVIEW_TRACE";
      readonly method: string;
      readonly path: string;
      readonly result: PlaygroundRequestResponse;
    }
  | {
      readonly id: number;
      readonly type: "RESET_OK";
    };
