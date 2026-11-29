import type {
  AgentErrorTrace,
  NormalizedProvider,
  Scope,
  SerializedGraphJson,
} from "@bunest/core";

export interface DevtoolsDependencyCycle {
  readonly kind: "module" | "provider";
  /** Prefixed graph node IDs forming the closed cycle (e.g. `["mod:A", "mod:B", "mod:A"]`). */
  readonly nodes: readonly string[];
  /** Human-readable node names forming the closed cycle (e.g. `["ModA", "ModB", "ModA"]`). */
  readonly labels: readonly string[];
  /** Directed edges participating in this cycle. */
  readonly edges: ReadonlyArray<{
    readonly from: string;
    readonly to: string;
  }>;
}

export interface DevtoolsModuleNode {
  readonly id: string;
  readonly name: string;
  readonly isGlobal: boolean;
  readonly isDynamic: boolean;
  readonly imports: readonly string[];
  readonly exports: readonly string[];
  readonly reExports: readonly string[];
  readonly controllers: readonly string[];
  readonly providers: readonly string[];
  readonly initTimeMs?: number;
}

export interface DevtoolsGraphEdge {
  readonly from: string;
  readonly to: string;
  readonly type: "import" | "re-export" | "provider-dependency";
}

export interface DevtoolsProviderNode {
  readonly id: string;
  readonly moduleId: string;
  readonly moduleName: string;
  readonly token: string;
  readonly kind: NormalizedProvider["kind"];
  readonly scope: Scope;
  readonly isExported: boolean;
  readonly dependencies: readonly string[];
  readonly initTimeMs?: number;
}

export interface DevtoolsControllerNode {
  readonly moduleId: string;
  readonly moduleName: string;
  readonly name: string;
  readonly path: string | readonly string[];
  readonly scope: Scope;
  readonly routeCount: number;
  readonly initTimeMs?: number;
}

export interface DevtoolsRouteNode {
  readonly method: string;
  readonly path: string;
  readonly fullPath: string;
  readonly controller: string;
  readonly handler: string;
  readonly parameters: ReadonlyArray<{
    index: number;
    source: string;
    key?: string;
    metatype?: string;
  }>;
  readonly guards: readonly string[];
  readonly pipes: readonly string[];
  readonly interceptors: readonly string[];
  readonly filters: readonly string[];
  readonly httpCode?: number;
  readonly isSse: boolean;
}

export interface DevtoolsApplicationGraph {
  readonly generatedAt: string;
  readonly modules: readonly DevtoolsModuleNode[];
  readonly edges: readonly DevtoolsGraphEdge[];
  readonly providers: readonly DevtoolsProviderNode[];
  readonly controllers: readonly DevtoolsControllerNode[];
  readonly routes: readonly DevtoolsRouteNode[];
  readonly cycles?: readonly DevtoolsDependencyCycle[];
  readonly errors?: readonly AgentErrorTrace[];
  readonly serializedGraph?: SerializedGraphJson;
}
