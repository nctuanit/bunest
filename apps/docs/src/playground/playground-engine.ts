/**
 * Core Bunest Interactive Playground runtime engine (Cloudflare Workers isolate architecture).
 *
 * Runs completely in-memory (inside a browser Web Worker or directly in `bun test`)
 * with a thin-core base isolate (~50% smaller cold download), shared-core on-demand
 * lazy `@bunest/*` package chunks, content-hash incremental compilation caching,
 * lazy OpenAPI generation, and Cloudflare-Workers-style Edge KV / Cache / `waitUntil`.
 */
import * as BunestCore from "@bunest/core";
import * as BunestCoreCommon from "@bunest/core/common";
import * as BunestCoreHttp from "@bunest/core/http";
import * as BunestCoreServerless from "@bunest/core/serverless";
import * as BunestDevtools from "@bunest/observability/devtools";
import * as BunestSwagger from "@bunest/swagger";
import * as BunestValidation from "@bunest/validation";
import * as BunestValidationSchema from "@bunest/validation/schema";
import {
  parseTypeScript,
  type RawCallExpression,
  type RawClassDeclaration,
  type RawConstructorDeclaration,
  type RawObjectLiteralExpression,
  type RawPropertyAssignment,
  type RawTypeReference,
} from "../../../../packages/cli/src/ast/parser";
import { SyntaxKind } from "../../../../packages/cli/src/ast/syntax-kind";
import {
  JsxFragment,
  classifyFileExtension,
  createJsxElement,
  createRawHtmlVNode,
  isJsxVNode,
  jsxVNodeToResponse,
  parseDotEnv,
} from "./jsx-runtime";
import type {
  PlaygroundBootResult,
  PlaygroundBootSuccess,
  PlaygroundConsoleEntry,
  PlaygroundFile,
  PlaygroundHttpRequestInput,
  PlaygroundOpenApiDocument,
  PlaygroundPartialGraph,
  PlaygroundPartialGraphEdge,
  PlaygroundPartialGraphNode,
  PlaygroundRequestResponse,
} from "./protocol";
import {
  TS_DECORATOR_HELPERS,
  transpileTypeScriptModule,
} from "./ts-transpiler";

const {
  BunestApplication,
  BunestFactory,
  METADATA_KEYS,
  MetadataRegistry,
  getErrorCatalogEntry,
  isFunctionalRouteGroup,
  toBunestErrorReport,
} = BunestCore;

const { DevtoolsService } = BunestDevtools;
const { DocumentBuilder, SwaggerModule } = BunestSwagger;

// Register live core singletons so on-demand lazy `@bunest/*` chunks share the
// exact same MetadataRegistry, DI symbols, and HTTP exception classes.
const SHARED_CORE_MODULES: Readonly<Record<string, Record<string, unknown>>> = {
  "@bunest/core": BunestCore,
  "@bunest/core/common": BunestCoreCommon,
  "@bunest/core/http": BunestCoreHttp,
  "@bunest/core/serverless": BunestCoreServerless,
  "@bunest/validation": BunestValidation,
  "@bunest/validation/schema": BunestValidationSchema,
  "@bunest/swagger": BunestSwagger,
  "@bunest/observability/devtools": BunestDevtools,
};

const globalRegistryHost = globalThis as unknown as {
  __bunestSharedModules?: Readonly<Record<string, Record<string, unknown>>>;
  __bunestLazyPackages?: Record<string, Record<string, unknown>>;
  EDGE_KV?: EdgeKvNamespace;
  EDGE_CACHE?: EdgeCacheLike;
  waitUntil?: (promise: Promise<unknown>) => void;
};
globalRegistryHost.__bunestSharedModules = SHARED_CORE_MODULES;

const LAZY_SPECIFIER_TO_CHUNK: Readonly<Record<string, string>> = {
  "@bunest/security": "security",
  "@bunest/graphql": "graphql",
  "@bunest/resilience": "resilience",
  "@bunest/cache": "cache",
  "@bunest/messaging": "messaging",
  "@bunest/messaging/events": "messaging",
  "@bunest/messaging/cqrs": "messaging",
  "@bunest/mail": "mail",
  "@bunest/storage": "storage",
  "@bunest/workflows": "workflows",
  "@bunest/ai": "ai",
  "@bunest/testing": "testing",
  "@bunest/observability": "observability",
};

const BUNEST_IMPORT_SCAN_RE = /["'](@bunest\/[a-z0-9-]+(?:\/[a-z0-9-]+)?)["']/g;
const MAX_COMPILED_CACHE_ENTRIES = 64;

/** Fast 32-bit FNV-1a content hash for incremental compilation & snapshot deduplication. */
function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function lruSet<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export interface EdgeKvNamespace {
  get(key: string): Promise<string | null>;
  getJson<T = unknown>(key: string): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string; expiration?: number }> }>;
  clear(): void;
}

export interface EdgeCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete(request: Request | string): Promise<boolean>;
  clear(): void;
}

function createEdgeKvStore(): EdgeKvNamespace {
  const store = new Map<string, { value: string; expiresAt?: number }>();
  const isExpired = (entry: { expiresAt?: number }): boolean =>
    entry.expiresAt !== undefined && Date.now() >= entry.expiresAt;

  return {
    async get(key: string): Promise<string | null> {
      const entry = store.get(key);
      if (!entry) return null;
      if (isExpired(entry)) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async getJson<T = unknown>(key: string): Promise<T | null> {
      const raw = await this.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
      const expiresAt =
        options?.expirationTtl && options.expirationTtl > 0
          ? Date.now() + options.expirationTtl * 1000
          : undefined;
      store.set(key, { value, expiresAt });
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
    async list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string; expiration?: number }> }> {
      const prefix = options?.prefix ?? "";
      const keys: Array<{ name: string; expiration?: number }> = [];
      for (const [name, entry] of store.entries()) {
        if (isExpired(entry)) {
          store.delete(name);
          continue;
        }
        if (!prefix || name.startsWith(prefix)) {
          keys.push({
            name,
            ...(entry.expiresAt !== undefined
              ? { expiration: Math.floor(entry.expiresAt / 1000) }
              : {}),
          });
        }
      }
      return { keys };
    },
    clear(): void {
      store.clear();
    },
  };
}

function createEdgeCacheStore(): EdgeCacheLike {
  const entries = new Map<
    string,
    { status: number; statusText: string; headers: Array<[string, string]>; body: ArrayBuffer }
  >();
  const keyFor = (req: Request | string): string =>
    typeof req === "string" ? req : `${req.method.toUpperCase()}:${req.url}`;

  return {
    async match(request: Request | string): Promise<Response | undefined> {
      const hit = entries.get(keyFor(request));
      if (!hit) return undefined;
      return new Response(hit.body.slice(0), {
        status: hit.status,
        statusText: hit.statusText,
        headers: hit.headers,
      });
    },
    async put(request: Request | string, response: Response): Promise<void> {
      const cloned = response.clone();
      const body = await cloned.arrayBuffer();
      const headers: Array<[string, string]> = [];
      cloned.headers.forEach((v, k) => headers.push([k, v]));
      entries.set(keyFor(request), {
        status: cloned.status,
        statusText: cloned.statusText,
        headers,
        body,
      });
    },
    async delete(request: Request | string): Promise<boolean> {
      return entries.delete(keyFor(request));
    },
    clear(): void {
      entries.clear();
    },
  };
}

export interface PlaygroundBootOptions {
  /** Skip eager SwaggerModule.createDocument() during mid-keystroke live typing. */
  readonly deferOpenApi?: boolean;
  /** Force a full re-boot even if the workspace content hash matches the live isolate. */
  readonly force?: boolean;
}

export interface PlaygroundEngineOptions {
  /** Custom chunk loader (e.g. Worker `importScripts("./pg-pkgs/<id>.js")`). */
  readonly loadLazyChunk?: (chunkId: string) => void | Promise<void>;
}

const CANONICAL_PIPELINE_ORDER: readonly {
  readonly num: BunestCore.PipelineStageNumber;
  readonly id: string;
  readonly name: string;
}[] = [
  { num: "01", id: "route-match", name: "Route Match" },
  { num: "02", id: "request-context", name: "RequestContext Init" },
  { num: "03", id: "security", name: "Security & CORS" },
  { num: "04", id: "middleware", name: "Middleware" },
  { num: "05", id: "guards", name: "Guards" },
  { num: "06", id: "interceptors-before", name: "Interceptors [Before]" },
  { num: "07", id: "params", name: "Parameter Extraction" },
  { num: "08", id: "pipes", name: "Pipes & Validation" },
  { num: "09", id: "handler", name: "Controller Handler" },
  { num: "10", id: "interceptors-after", name: "Interceptors [After]" },
  { num: "11", id: "serialization", name: "Response Serialization" },
  { num: "EX", id: "exception-filter", name: "Exception Filters" },
];

function nowMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function roundMs(ms: number): number {
  return Math.round(Math.max(0, ms) * 100) / 100;
}

function formatLogArg(arg: unknown): string {
  if (typeof arg === "string") return arg;
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg, null, 2);
  } catch {
    return String(arg);
  }
}

function normalizeVirtualPath(rawPath: string): string {
  const clean = rawPath
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");
  const baseName = clean.split("/").pop() ?? clean;
  // Preserve dot-files like `.env` and any file that already carries an extension
  if (baseName.startsWith(".") || baseName.includes(".")) {
    return clean;
  }
  return `${clean}.ts`;
}

function resolveRelativeVirtualPath(
  fromFile: string,
  specifier: string,
  fileMap: ReadonlyMap<string, string>,
): string | undefined {
  const fromParts = fromFile.replace(/\\/g, "/").split("/");
  fromParts.pop();
  const specParts = specifier.replace(/\\/g, "/").split("/");
  const combined = [...fromParts];
  for (const part of specParts) {
    if (!part || part === ".") continue;
    if (part === "..") combined.pop();
    else combined.push(part);
  }
  const base = combined.join("/");
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    `${base}.json`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
    `${base}/index.jsx`,
  ];
  for (const cand of candidates) {
    if (fileMap.has(cand)) return cand;
  }
  return undefined;
}

function extractLineColFromStack(
  stack: string | undefined,
  files: readonly PlaygroundFile[],
): { file?: string; line?: number; column?: number } {
  if (!stack) return {};
  const fileNames = new Set(files.map((f) => normalizeVirtualPath(f.path)));
  for (const line of stack.split(/\r?\n/)) {
    for (const fName of fileNames) {
      const idx = line.indexOf(fName);
      if (idx === -1) continue;
      const tail = line.slice(idx + fName.length);
      const match = /^:(\d+)(?::(\d+))?/.exec(tail);
      if (match) {
        return {
          file: fName,
          line: Math.max(1, Number(match[1]) - 1),
          column: match[2] ? Number(match[2]) : 1,
        };
      }
    }
  }
  return {};
}

/**
 * Builds a best-effort static module/provider/controller graph from the user's AST
 * when bootstrap fails fast (e.g. ScopeLeakException, CircularDependencyException,
 * UnknownDependencyException), marking classes mentioned in the error as `isError`.
 */
function buildPartialAstGraph(
  files: readonly PlaygroundFile[],
  errorMessage: string,
): PlaygroundPartialGraph | undefined {
  const nodes: PlaygroundPartialGraphNode[] = [];
  const edges: PlaygroundPartialGraphEdge[] = [];
  const classKinds = new Map<
    string,
    { kind: "module" | "controller" | "provider"; scope?: string }
  >();
  const classDeps = new Map<string, string[]>();
  const moduleMeta = new Map<
    string,
    { imports: string[]; controllers: string[]; providers: string[] }
  >();

  for (const file of files) {
    if (classifyFileExtension(file.path) !== "code") continue;
    let ast;
    try {
      ast = parseTypeScript(file.content, file.path);
    } catch {
      continue;
    }

    for (const stmt of ast.statements) {
      if (stmt.kind !== SyntaxKind.ClassDeclaration) continue;
      const cls = stmt as RawClassDeclaration;
      const name = cls.name?.text;
      if (!name) continue;

      let kind: "module" | "controller" | "provider" | undefined;
      let scope = "SINGLETON";

      for (const dec of cls.decorators) {
        const decText = file.content.slice(dec.expression.start, dec.expression.end);
        if (decText.startsWith("Module")) {
          kind = "module";
          if (dec.expression.kind === SyntaxKind.CallExpression) {
            const call = dec.expression as RawCallExpression;
            const arg0 = call.arguments[0];
            if (arg0 && arg0.kind === SyntaxKind.ObjectLiteralExpression) {
              const obj = arg0 as RawObjectLiteralExpression;
              const meta = {
                imports: [] as string[],
                controllers: [] as string[],
                providers: [] as string[],
              };
              for (const prop of obj.properties) {
                if (prop.kind !== SyntaxKind.PropertyAssignment) continue;
                const pa = prop as RawPropertyAssignment;
                const key = file.content.slice(pa.name.start, pa.name.end).trim();
                const valText = file.content.slice(
                  pa.initializer.start,
                  pa.initializer.end,
                );
                const idents = [
                  ...valText.matchAll(/\b([A-Z][A-Za-z0-9_]*)\b/g),
                ].map((m) => m[1]!);
                if (key === "imports") meta.imports.push(...idents);
                else if (key === "controllers") meta.controllers.push(...idents);
                else if (key === "providers") meta.providers.push(...idents);
              }
              moduleMeta.set(name, meta);
            }
          }
        } else if (decText.startsWith("Controller")) {
          kind = "controller";
          if (decText.includes("Scope.REQUEST")) scope = "REQUEST";
          else if (decText.includes("Scope.TRANSIENT")) scope = "TRANSIENT";
        } else if (decText.startsWith("Injectable")) {
          kind = kind ?? "provider";
          if (decText.includes("Scope.REQUEST")) scope = "REQUEST";
          else if (decText.includes("Scope.TRANSIENT")) scope = "TRANSIENT";
        }
      }

      if (!kind) continue;
      classKinds.set(name, { kind, scope });

      const deps: string[] = [];
      for (const ctor of cls.constructors as RawConstructorDeclaration[]) {
        for (const p of ctor.parameters) {
          if (p.typeNode && p.typeNode.kind === SyntaxKind.TypeReference) {
            const ref = p.typeNode as RawTypeReference;
            const depName = file.content
              .slice(ref.typeName.start, ref.typeName.end)
              .trim();
            if (depName && /^[A-Z]/.test(depName)) {
              deps.push(depName);
            }
          }
        }
      }
      classDeps.set(name, deps);
    }
  }

  if (classKinds.size === 0) return undefined;

  const errorTokens: string[] = [];
  for (const name of classKinds.keys()) {
    if (errorMessage.includes(name)) {
      errorTokens.push(name);
    }
  }
  const errorTokenSet = new Set(errorTokens);

  const ownerByClass = new Map<string, string>();
  for (const [modName, meta] of moduleMeta.entries()) {
    for (const c of meta.controllers) ownerByClass.set(c, modName);
    for (const p of meta.providers) ownerByClass.set(p, modName);
  }

  for (const [name, info] of classKinds.entries()) {
    const modName = info.kind === "module" ? name : (ownerByClass.get(name) ?? "AppModule");
    nodes.push({
      id: `${info.kind}:${name}`,
      name,
      kind: info.kind,
      scope: info.scope,
      moduleName: modName,
      isError: errorTokenSet.has(name),
    });
  }

  for (const [modName, meta] of moduleMeta.entries()) {
    const fromId = `module:${modName}`;
    for (const imp of meta.imports) {
      if (classKinds.has(imp)) {
        edges.push({
          from: fromId,
          to: `module:${imp}`,
          type: "import",
          isError: errorTokenSet.has(modName) && errorTokenSet.has(imp),
        });
      }
    }
    for (const c of meta.controllers) {
      if (classKinds.has(c)) {
        edges.push({ from: fromId, to: `controller:${c}`, type: "provides" });
      }
    }
    for (const p of meta.providers) {
      if (classKinds.has(p)) {
        edges.push({ from: fromId, to: `provider:${p}`, type: "provides" });
      }
    }
  }

  for (const [clsName, deps] of classDeps.entries()) {
    const info = classKinds.get(clsName);
    if (!info) continue;
    const fromId = `${info.kind}:${clsName}`;
    for (const dep of deps) {
      const depInfo = classKinds.get(dep);
      const toId = depInfo ? `${depInfo.kind}:${dep}` : `provider:${dep}`;
      if (!depInfo) {
        // Missing/unregistered dependency node
        if (!nodes.some((n) => n.id === toId)) {
          nodes.push({
            id: toId,
            name: dep,
            kind: "provider",
            moduleName: "Unresolved",
            isError: true,
          });
        }
      }
      edges.push({
        from: fromId,
        to: toId,
        type: "provider-dependency",
        isError:
          !depInfo || (errorTokenSet.has(clsName) && errorTokenSet.has(dep)),
      });
    }
  }

  return { nodes, edges, errorTokens };
}

/**
 * Completes the 12-slot ADR-008 timeline so unreached stages after a failure or
 * short-circuit render cleanly as `skipped` with an explanatory reason.
 */
function normalizePipelineTimeline(
  emitted: readonly BunestCore.PipelineStageEvent[],
): BunestCore.PipelineStageEvent[] {
  const byNum = new Map<
    BunestCore.PipelineStageNumber,
    BunestCore.PipelineStageEvent
  >();
  for (const ev of emitted) {
    byNum.set(ev.num, ev);
  }

  // Find first stage that failed or short-circuited
  let stopper: BunestCore.PipelineStageEvent | undefined;
  for (const spec of CANONICAL_PIPELINE_ORDER) {
    if (spec.num === "EX") continue;
    const ev = byNum.get(spec.num);
    if (ev && (ev.status === "failed" || ev.status === "short-circuited")) {
      stopper = ev;
      break;
    }
  }

  const normalized: BunestCore.PipelineStageEvent[] = [];
  for (const spec of CANONICAL_PIPELINE_ORDER) {
    const existing = byNum.get(spec.num);
    if (existing) {
      normalized.push(existing);
      continue;
    }
    if (spec.num === "EX") {
      normalized.push({
        num: "EX",
        id: spec.id,
        name: spec.name,
        status: "skipped",
        durationMs: 0,
        summary: "No exception thrown during request execution",
      });
      continue;
    }
    normalized.push({
      num: spec.num,
      id: spec.id,
      name: spec.name,
      status: "skipped",
      durationMs: 0,
      summary: stopper
        ? `Skipped because Stage ${stopper.num} (${stopper.name}) ${stopper.status === "failed" ? "threw an exception" : "short-circuited the pipeline"}`
        : "Not executed for this request",
    });
  }

  return normalized;
}

type CompiledCjsModuleFn = (
  exports: Record<string, unknown>,
  require: (spec: string) => Record<string, unknown>,
  module: { exports: Record<string, unknown> },
  console: Record<"log" | "info" | "warn" | "error" | "debug", (...args: unknown[]) => void>,
  __jsx: typeof createJsxElement,
  __Fragment: typeof JsxFragment,
  h: typeof createJsxElement,
  EDGE_KV: EdgeKvNamespace,
  EDGE_CACHE: EdgeCacheLike,
  caches: { readonly default: EdgeCacheLike },
  waitUntil: (promise: Promise<unknown>) => void,
) => void;

type CompiledEsmModuleFn = (
  __require: (spec: string) => Record<string, unknown>,
  __export: (name: string, val: unknown) => void,
  __exportStar: (mod: Record<string, unknown>) => void,
  console: Record<"log" | "info" | "warn" | "error" | "debug", (...args: unknown[]) => void>,
  __jsx: typeof createJsxElement,
  __Fragment: typeof JsxFragment,
  h: typeof createJsxElement,
  EDGE_KV: EdgeKvNamespace,
  EDGE_CACHE: EdgeCacheLike,
  caches: { readonly default: EdgeCacheLike },
  waitUntil: (promise: Promise<unknown>) => void,
) => void;

export class PlaygroundEngine {
  private currentApp: BunestCore.BunestApplication | null = null;
  private activeTraceEvents: BunestCore.PipelineStageEvent[] = [];
  private activeLogSink: PlaygroundConsoleEntry[] = [];
  private logSeq = 0;
  private injectedEnvKeys: string[] = [];

  // Cloudflare-Workers-style isolate caches, telemetry & edge primitives
  private readonly loadLazyChunk?: (chunkId: string) => void | Promise<void>;
  private readonly loadedLazyChunks = new Set<string>();
  private readonly lazyPackages = new Map<string, Record<string, unknown>>();
  private readonly transpileCache = new Map<string, string>();
  private readonly compiledCjsFnCache = new Map<string, CompiledCjsModuleFn>();
  private readonly compiledEsmFnCache = new Map<string, CompiledEsmModuleFn>();
  private readonly edgeKv: EdgeKvNamespace = createEdgeKvStore();
  private readonly edgeCache: EdgeCacheLike = createEdgeCacheStore();
  private isolateAbortController: AbortController | null = null;
  private lastSnapshotHash: string | null = null;
  private lastBootSuccess: PlaygroundBootSuccess | null = null;
  private cachedOpenApi: PlaygroundOpenApiDocument | null | undefined = undefined;
  private bootCount = 0;
  private requestCount = 0;

  constructor(options: PlaygroundEngineOptions = {}) {
    this.loadLazyChunk = options.loadLazyChunk;
    globalRegistryHost.EDGE_KV = this.edgeKv;
    globalRegistryHost.EDGE_CACHE = this.edgeCache;
    globalRegistryHost.waitUntil = (promise: Promise<unknown>) => {
      void Promise.resolve(promise).catch((err) => {
        this.pushLog(
          "error",
          "system",
          `waitUntil() rejected: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    };
  }

  private pushLog(
    level: PlaygroundConsoleEntry["level"],
    source: PlaygroundConsoleEntry["source"],
    message: string,
  ): void {
    this.activeLogSink.push({
      id: ++this.logSeq,
      level,
      source,
      timestamp: new Date().toISOString().slice(11, 23),
      message,
    });
  }

  async close(): Promise<void> {
    if (this.isolateAbortController) {
      this.isolateAbortController.abort();
      this.isolateAbortController = null;
    }
    if (this.currentApp) {
      try {
        await this.currentApp.close();
      } catch {
        // Ignore teardown errors from broken user hooks
      }
      this.currentApp = null;
    }
    this.cachedOpenApi = undefined;
  }

  /** Resets persistent Edge KV, Edge Cache, and snapshot cache on explicit RESET. */
  resetEdgeState(): void {
    this.edgeKv.clear();
    this.edgeCache.clear();
    this.lastSnapshotHash = null;
    this.lastBootSuccess = null;
    this.cachedOpenApi = undefined;
    this.requestCount = 0;
  }

  /** Lazily computes & caches the live OpenAPI 3.1 document when deferred during typing. */
  getOpenApiDocument(): PlaygroundOpenApiDocument | null {
    if (this.cachedOpenApi !== undefined) {
      return this.cachedOpenApi;
    }
    if (!this.currentApp) {
      return null;
    }
    let openapi: PlaygroundOpenApiDocument | null = null;
    try {
      const swaggerCfg = new DocumentBuilder()
        .setTitle("Bunest Playground API")
        .setDescription(
          "Auto-generated live OpenAPI 3.1 document from your @Controller and @Prop decorators.",
        )
        .setVersion("0.1.0")
        .build();
      const doc = SwaggerModule.createDocument(this.currentApp, swaggerCfg);
      openapi = JSON.parse(JSON.stringify(doc)) as PlaygroundOpenApiDocument;
    } catch {
      openapi = null;
    }
    this.cachedOpenApi = openapi;
    if (this.lastBootSuccess) {
      this.lastBootSuccess = {
        ...this.lastBootSuccess,
        openapi,
        isolate: this.lastBootSuccess.isolate
          ? { ...this.lastBootSuccess.isolate, deferredOpenApi: false }
          : undefined,
      };
    }
    return openapi;
  }

  private async ensureLazyPackages(
    files: readonly { readonly content: string; readonly compiledJs?: string }[],
  ): Promise<string[]> {
    const neededSpecifiers = new Set<string>();
    for (const f of files) {
      const scanText = f.compiledJs ? `${f.content}\n${f.compiledJs}` : f.content;
      BUNEST_IMPORT_SCAN_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = BUNEST_IMPORT_SCAN_RE.exec(scanText)) !== null) {
        const spec = m[1];
        if (spec && spec in LAZY_SPECIFIER_TO_CHUNK) {
          neededSpecifiers.add(spec);
        }
      }
    }

    const newlyLoaded: string[] = [];
    for (const spec of neededSpecifiers) {
      if (this.lazyPackages.has(spec)) continue;
      const preloaded = globalRegistryHost.__bunestLazyPackages?.[spec];
      if (preloaded) {
        this.lazyPackages.set(spec, preloaded);
        continue;
      }

      const chunkId = LAZY_SPECIFIER_TO_CHUNK[spec];
      if (!chunkId) continue;

      if (this.loadLazyChunk) {
        if (!this.loadedLazyChunks.has(chunkId)) {
          await this.loadLazyChunk(chunkId);
          this.loadedLazyChunks.add(chunkId);
        }
        const loaded = globalRegistryHost.__bunestLazyPackages?.[spec];
        if (loaded) {
          this.lazyPackages.set(spec, loaded);
          newlyLoaded.push(spec);
          continue;
        }
      }

      // Non-worker runtime fallback (e.g. `bun test` executing PlaygroundEngine directly)
      try {
        const runtimeImport = new Function(
          "s",
          "return import(s);",
        ) as (s: string) => Promise<Record<string, unknown>>;
        const mod = await runtimeImport(spec);
        this.lazyPackages.set(spec, mod);
        newlyLoaded.push(spec);
      } catch {
        // Handled cleanly as an unsupported package error during module evaluation
      }
    }

    return newlyLoaded;
  }

  async boot(
    files: readonly PlaygroundFile[],
    options: PlaygroundBootOptions = {},
  ): Promise<PlaygroundBootResult> {
    const snapshotSig = files
      .map(
        (f) =>
          `${normalizeVirtualPath(f.path)}:${fnv1aHash(f.content)}:${f.compiledJs ? fnv1aHash(f.compiledJs) : ""}`,
      )
      .join("|");
    const snapshotHash = fnv1aHash(snapshotSig);

    // Zero-cost Warm Isolate Snapshot Hit (identical code already booted)
    if (
      !options.force &&
      this.currentApp &&
      this.lastBootSuccess &&
      this.lastSnapshotHash === snapshotHash
    ) {
      const openapi =
        !options.deferOpenApi && this.cachedOpenApi === undefined
          ? this.getOpenApiDocument()
          : this.lastBootSuccess.openapi;
      return {
        ...this.lastBootSuccess,
        bootMs: 0,
        transpileMs: 0,
        openapi,
        isolate: {
          state: "warm",
          snapshotHit: true,
          cacheHits: this.lastBootSuccess.isolate?.totalCodeFiles ?? files.length,
          totalCodeFiles:
            this.lastBootSuccess.isolate?.totalCodeFiles ?? files.length,
          lazyPackagesLoaded: [...this.lazyPackages.keys()],
          deferredOpenApi: openapi === null && Boolean(options.deferOpenApi),
          requestCount: this.requestCount,
        },
      };
    }

    const isolateState: "cold" | "warm" = this.bootCount === 0 ? "cold" : "warm";
    this.bootCount++;
    await this.close();
    this.isolateAbortController = new AbortController();
    (
      globalThis as unknown as { __isolateSignal?: AbortSignal }
    ).__isolateSignal = this.isolateAbortController.signal;

    const logs: PlaygroundConsoleEntry[] = [];
    this.activeLogSink = logs;
    const pushLog = (
      level: PlaygroundConsoleEntry["level"],
      source: PlaygroundConsoleEntry["source"],
      message: string,
    ): void => this.pushLog(level, source, message);

    const userConsole = {
      log: (...args: unknown[]) =>
        pushLog("log", "user", args.map(formatLogArg).join(" ")),
      info: (...args: unknown[]) =>
        pushLog("info", "user", args.map(formatLogArg).join(" ")),
      warn: (...args: unknown[]) =>
        pushLog("warn", "user", args.map(formatLogArg).join(" ")),
      error: (...args: unknown[]) =>
        pushLog("error", "user", args.map(formatLogArg).join(" ")),
      debug: (...args: unknown[]) =>
        pushLog("debug", "user", args.map(formatLogArg).join(" ")),
    };

    const bunestLogger: BunestCore.LoggerService = {
      log: (message: unknown, context?: string) =>
        pushLog(
          "info",
          "bunest",
          `${context ? `[${context}] ` : ""}${formatLogArg(message)}`,
        ),
      error: (message: unknown, trace?: string, context?: string) =>
        pushLog(
          "error",
          "bunest",
          `${context ? `[${context}] ` : ""}${formatLogArg(message)}${trace ? `\n${trace}` : ""}`,
        ),
      warn: (message: unknown, context?: string) =>
        pushLog(
          "warn",
          "bunest",
          `${context ? `[${context}] ` : ""}${formatLogArg(message)}`,
        ),
      debug: (message: unknown, context?: string) =>
        pushLog(
          "debug",
          "bunest",
          `${context ? `[${context}] ` : ""}${formatLogArg(message)}`,
        ),
      verbose: (message: unknown, context?: string) =>
        pushLog(
          "debug",
          "bunest",
          `${context ? `[${context}] ` : ""}${formatLogArg(message)}`,
        ),
    };

    // 1. Normalize, inject .env files, and prepare code & asset modules
    const transpileStart = nowMs();
    if (typeof process !== "undefined" && process.env) {
      for (const prevKey of this.injectedEnvKeys) {
        delete process.env[prevKey];
      }
      this.injectedEnvKeys = [];
    }

    const normalizedFiles = files.map((f) => ({
      path: normalizeVirtualPath(f.path),
      content: f.content,
      compiledJs: f.compiledJs,
      kind: classifyFileExtension(normalizeVirtualPath(f.path)),
    }));
    const rawFileMap = new Map<string, string>();
    const assetModuleMap = new Map<string, Record<string, unknown>>();
    const compiledFileMap = new Map<
      string,
      {
        readonly code: string;
        readonly hash: string;
        readonly format: "cjs" | "esm-compat";
      }
    >();
    let hasJsxFiles = false;
    let totalCodeFiles = 0;
    let cacheHits = 0;

    for (const f of normalizedFiles) {
      rawFileMap.set(f.path, f.content);

      if (f.kind === "env") {
        const parsedEnv = parseDotEnv(f.content);
        if (typeof process !== "undefined" && process.env) {
          for (const [k, v] of Object.entries(parsedEnv)) {
            process.env[k] = v;
            this.injectedEnvKeys.push(k);
          }
        }
        assetModuleMap.set(f.path, {
          __esModule: true,
          default: parsedEnv,
          ...parsedEnv,
        });
        continue;
      }

      if (f.kind === "json") {
        try {
          const parsed = JSON.parse(f.content) as unknown;
          const modObj: Record<string, unknown> = {
            __esModule: true,
            default: parsed,
          };
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            Object.assign(modObj, parsed);
          }
          assetModuleMap.set(f.path, modObj);
        } catch (jsonErr) {
          return {
            ok: false,
            phase: "transpile",
            name: "SyntaxError",
            message: `Invalid JSON in ${f.path}: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`,
            file: f.path,
            line: 1,
            column: 1,
            logs,
          };
        }
        continue;
      }

      if (f.kind === "text") {
        assetModuleMap.set(f.path, {
          __esModule: true,
          default: f.content,
          content: f.content,
        });
        continue;
      }

      totalCodeFiles++;
      if (/\.[jt]sx$/i.test(f.path)) {
        hasJsxFiles = true;
      }

      // Prefer official Microsoft TypeScript 5.9 emit when supplied by Monaco Editor
      if (typeof f.compiledJs === "string" && f.compiledJs.length > 0) {
        const cjsHash = fnv1aHash(f.compiledJs);
        if (this.compiledCjsFnCache.has(`${f.path}\0${cjsHash}`)) {
          cacheHits++;
        }
        compiledFileMap.set(f.path, {
          code: f.compiledJs,
          hash: cjsHash,
          format: "cjs",
        });
        continue;
      }

      const srcKey = `${f.path}\0${fnv1aHash(f.content)}`;
      const cachedCode = this.transpileCache.get(srcKey);
      if (cachedCode !== undefined) {
        cacheHits++;
        compiledFileMap.set(f.path, {
          code: cachedCode,
          hash: fnv1aHash(cachedCode),
          format: "esm-compat",
        });
        continue;
      }

      const res = transpileTypeScriptModule(f.content, f.path);
      if (res.diagnostics.length > 0) {
        const first = res.diagnostics[0]!;
        return {
          ok: false,
          phase: "transpile",
          name: "SyntaxError",
          message: first.message,
          file: first.file,
          line: first.line,
          column: first.column,
          logs,
        };
      }
      lruSet(this.transpileCache, srcKey, res.code, MAX_COMPILED_CACHE_ENTRIES);
      compiledFileMap.set(f.path, {
        code: res.code,
        hash: fnv1aHash(res.code),
        format: "esm-compat",
      });
    }
    const transpileMs = roundMs(nowMs() - transpileStart);

    // 1b. Lazily load any optional `@bunest/*` extension packages imported by user code
    await this.ensureLazyPackages(normalizedFiles);

    // 2. Build sandboxed @bunest/* virtual module registry (thin core + on-demand lazy packages)
    let capturedAppFromFactory: BunestCore.BunestApplication | null = null;
    const wrapAppForSandbox = (
      app: BunestCore.BunestApplication,
    ): BunestCore.BunestApplication => {
      capturedAppFromFactory = app;
      // Allow docs snippets calling `await app.listen(3000)` to run cleanly in browser!
      const originalListen = app.listen.bind(app);
      app.listen = (async (port?: number | BunestCore.ListenOptions) => {
        await app.init();
        const portLabel =
          typeof port === "number"
            ? port
            : typeof port === "object" && port?.port !== undefined
              ? port.port
              : 3000;
        pushLog(
          "info",
          "system",
          `Intercepted app.listen(${portLabel}) in browser sandbox — app is ready for virtual HTTP requests.`,
        );
        return {
          port: typeof portLabel === "number" ? portLabel : 3000,
          hostname: "bunest.local",
          url: `http://bunest.local:${portLabel}`,
        };
      }) as typeof originalListen;
      return app;
    };

    const sandboxFactory = {
      ...BunestFactory,
      create: async (
        rootModule: BunestCore.Type<unknown> | BunestCore.DynamicModule,
        options?: BunestCore.BunestApplicationOptions,
      ) => {
        const app = await BunestFactory.create(rootModule, {
          ...options,
          logger: options?.logger ?? bunestLogger,
        });
        return wrapAppForSandbox(app);
      },
      createRoutes: async (
        routes: Parameters<typeof BunestFactory.createRoutes>[0],
        options?: Parameters<typeof BunestFactory.createRoutes>[1],
      ) => {
        const app = await BunestFactory.createRoutes(routes, {
          ...options,
          logger: options?.logger ?? bunestLogger,
        });
        return wrapAppForSandbox(app);
      },
    };

    const jsxModuleExports: Record<string, unknown> = {
      __esModule: true,
      createElement: createJsxElement,
      h: createJsxElement,
      Fragment: JsxFragment,
      raw: createRawHtmlVNode,
      renderToHtml: (node: unknown) =>
        isJsxVNode(node) ? node.html : String(node ?? ""),
      toHtmlResponse: (node: unknown) =>
        isJsxVNode(node)
          ? jsxVNodeToResponse(node)
          : new Response(String(node ?? ""), {
              headers: { "content-type": "text/html; charset=utf-8" },
            }),
      default: {
        createElement: createJsxElement,
        h: createJsxElement,
        Fragment: JsxFragment,
        raw: createRawHtmlVNode,
      },
    };

    const packageRegistry: Record<string, Record<string, unknown>> = {
      "@bunest/core": { ...BunestCore, BunestFactory: sandboxFactory },
      "@bunest/core/common": BunestCoreCommon,
      "@bunest/core/http": BunestCoreHttp,
      "@bunest/core/serverless": BunestCoreServerless,
      "@bunest/validation": BunestValidation,
      "@bunest/validation/schema": BunestValidationSchema,
      "@bunest/swagger": BunestSwagger,
      "@bunest/observability/devtools": BunestDevtools,
      "bunest/jsx": jsxModuleExports,
      react: jsxModuleExports,
    };
    for (const [spec, mod] of this.lazyPackages.entries()) {
      packageRegistry[spec] = mod;
    }

    // 3. Evaluate virtual modules cleanly with circular-import-safe module cache
    const evaluatedCache = new Map<string, Record<string, unknown>>();
    const evaluateFile = (filePath: string): Record<string, unknown> => {
      const existing = evaluatedCache.get(filePath);
      if (existing) return existing;

      const assetMod = assetModuleMap.get(filePath);
      if (assetMod) {
        evaluatedCache.set(filePath, assetMod);
        return assetMod;
      }

      const compiled = compiledFileMap.get(filePath);
      if (!compiled) {
        throw new Error(`Module not found: "${filePath}"`);
      }

      const exportsObj: Record<string, unknown> = {};
      const moduleObj = { exports: exportsObj };
      evaluatedCache.set(filePath, exportsObj);

      const __export = (name: string, value: unknown): void => {
        moduleObj.exports[name] = value;
      };
      const __exportStar = (sourceMod: Record<string, unknown>): void => {
        if (!sourceMod || typeof sourceMod !== "object") return;
        for (const key of Object.keys(sourceMod)) {
          if (key !== "default") {
            moduleObj.exports[key] = sourceMod[key];
          }
        }
      };
      const __require = (specifier: string): Record<string, unknown> => {
        const pkg = packageRegistry[specifier];
        if (pkg) return pkg;
        if (specifier.startsWith(".") || specifier.startsWith("/")) {
          const resolved = resolveRelativeVirtualPath(
            filePath,
            specifier,
            rawFileMap,
          );
          if (!resolved) {
            throw new Error(
              `Cannot resolve import "${specifier}" from "${filePath}". Available files: ${[...rawFileMap.keys()].join(", ")}`,
            );
          }
          return evaluateFile(resolved);
        }
        throw new Error(
          `Package "${specifier}" is not bundled in the browser Playground. Supported packages: ${Object.keys(packageRegistry).join(", ")}`,
        );
      };

      const edgeCachesObj = { default: this.edgeCache };
      const waitUntilFn = (promise: Promise<unknown>): void => {
        void Promise.resolve(promise).catch((err) => {
          this.pushLog(
            "error",
            "system",
            `waitUntil() rejected: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      };

      if (compiled.format === "cjs") {
        // Real Microsoft TypeScript 5.9 CommonJS emit (with V8 Function code cache)
        const fnCacheKey = `${filePath}\0${compiled.hash}`;
        let fnCjs = this.compiledCjsFnCache.get(fnCacheKey);
        if (!fnCjs) {
          const wrappedCjs = `"use strict";\n${compiled.code}\n//# sourceURL=${filePath}`;
          try {
            fnCjs = new Function(
              "exports",
              "require",
              "module",
              "console",
              "__jsx",
              "__Fragment",
              "h",
              "EDGE_KV",
              "EDGE_CACHE",
              "caches",
              "waitUntil",
              wrappedCjs,
            ) as CompiledCjsModuleFn;
            lruSet(
              this.compiledCjsFnCache,
              fnCacheKey,
              fnCjs,
              MAX_COMPILED_CACHE_ENTRIES,
            );
          } catch (syntaxErr) {
            const err = syntaxErr as Error;
            const loc = extractLineColFromStack(err.stack, normalizedFiles);
            throw Object.assign(
              new Error(`Compile error in ${filePath}: ${err.message}`),
              {
                __phase: "transpile",
                __file: loc.file ?? filePath,
                __line: loc.line,
                __column: loc.column,
              },
            );
          }
        }
        try {
          fnCjs(
            exportsObj,
            __require,
            moduleObj,
            userConsole,
            createJsxElement,
            JsxFragment,
            createJsxElement,
            this.edgeKv,
            this.edgeCache,
            edgeCachesObj,
            waitUntilFn,
          );
        } catch (evalErr) {
          const err =
            evalErr instanceof Error ? evalErr : new Error(String(evalErr));
          const loc = extractLineColFromStack(err.stack, normalizedFiles);
          throw Object.assign(err, {
            __phase: (err as { __phase?: string }).__phase ?? "evaluate",
            __file: (err as { __file?: string }).__file ?? loc.file ?? filePath,
            __line: (err as { __line?: number }).__line ?? loc.line,
            __column: (err as { __column?: number }).__column ?? loc.column,
          });
        }
        evaluatedCache.set(filePath, moduleObj.exports);
        return moduleObj.exports;
      }

      const esmCacheKey = `${filePath}\0${compiled.hash}`;
      let fn = this.compiledEsmFnCache.get(esmCacheKey);
      if (!fn) {
        const wrappedSource = `"use strict";\n${TS_DECORATOR_HELPERS}\n${compiled.code}\n//# sourceURL=${filePath}`;
        try {
          fn = new Function(
            "__require",
            "__export",
            "__exportStar",
            "console",
            "__jsx",
            "__Fragment",
            "h",
            "EDGE_KV",
            "EDGE_CACHE",
            "caches",
            "waitUntil",
            wrappedSource,
          ) as CompiledEsmModuleFn;
          lruSet(
            this.compiledEsmFnCache,
            esmCacheKey,
            fn,
            MAX_COMPILED_CACHE_ENTRIES,
          );
        } catch (syntaxErr) {
          const err = syntaxErr as Error;
          const loc = extractLineColFromStack(err.stack, normalizedFiles);
          throw Object.assign(
            new Error(`Compile error in ${filePath}: ${err.message}`),
            {
              __phase: "transpile",
              __file: loc.file ?? filePath,
              __line: loc.line,
              __column: loc.column,
            },
          );
        }
      }

      try {
        fn(
          __require,
          __export,
          __exportStar,
          userConsole,
          createJsxElement,
          JsxFragment,
          createJsxElement,
          this.edgeKv,
          this.edgeCache,
          edgeCachesObj,
          waitUntilFn,
        );
      } catch (evalErr) {
        const err = evalErr instanceof Error ? evalErr : new Error(String(evalErr));
        const loc = extractLineColFromStack(err.stack, normalizedFiles);
        throw Object.assign(err, {
          __phase: (err as { __phase?: string }).__phase ?? "evaluate",
          __file: (err as { __file?: string }).__file ?? loc.file ?? filePath,
          __line: (err as { __line?: number }).__line ?? loc.line,
          __column: (err as { __column?: number }).__column ?? loc.column,
        });
      }

      return moduleObj.exports;
    };

    const bootStart = nowMs();
    try {
      // Evaluate entry candidates first (main.ts(x) / app.module.ts(x) / all code files)
      const allExports = new Map<string, Record<string, unknown>>();
      const orderedPaths = [...compiledFileMap.keys()].sort((a, b) => {
        const rank = (p: string): number =>
          /^main\.[jt]sx?$/.test(p)
            ? 0
            : /^app\.module\.[jt]sx?$/.test(p)
              ? 1
              : /\.module\.[jt]sx?$/.test(p)
                ? 2
                : 3;
        return rank(a) - rank(b);
      });

      for (const path of orderedPaths) {
        allExports.set(path, evaluateFile(path));
      }

      // 4. Locate Bunest entry point: bootstrap() -> app instance -> FunctionalRouteGroup -> AppModule
      let app: BunestCore.BunestApplication | null = capturedAppFromFactory;

      const mainExports =
        allExports.get("main.ts") ??
        allExports.get("main.tsx") ??
        allExports.get("main.js") ??
        allExports.get("main.jsx");
      if (!app && mainExports) {
        if (typeof mainExports.bootstrap === "function") {
          const maybeApp = await (mainExports.bootstrap as () => unknown)();
          if (maybeApp instanceof BunestApplication) {
            app = maybeApp;
          } else if (capturedAppFromFactory) {
            app = capturedAppFromFactory;
          }
        } else if (mainExports.app instanceof BunestApplication) {
          app = mainExports.app;
        }
      }

      // Check for FunctionalRouteGroup export (`defineRoutes(...)`)
      if (!app) {
        for (const modExports of allExports.values()) {
          for (const val of Object.values(modExports)) {
            if (isFunctionalRouteGroup(val)) {
              app = await sandboxFactory.createRoutes(val);
              break;
            }
          }
          if (app) break;
        }
      }

      // Check for `@Module()` class (prefer `AppModule` or default export in `app.module.ts(x)`)
      if (!app) {
        let rootModule: BunestCore.Type<unknown> | undefined;
        let configureFn:
          | ((app: BunestCore.BunestApplication) => unknown)
          | undefined;

        const appModExports =
          allExports.get("app.module.ts") ?? allExports.get("app.module.tsx");
        if (appModExports) {
          if (typeof appModExports.AppModule === "function") {
            rootModule = appModExports.AppModule as BunestCore.Type<unknown>;
          } else if (typeof appModExports.default === "function") {
            rootModule = appModExports.default as BunestCore.Type<unknown>;
          }
          if (typeof appModExports.configureApp === "function") {
            configureFn = appModExports.configureApp as (
              a: BunestCore.BunestApplication,
            ) => unknown;
          } else if (typeof appModExports.configure === "function") {
            configureFn = appModExports.configure as (
              a: BunestCore.BunestApplication,
            ) => unknown;
          }
        }

        if (!rootModule) {
          for (const modExports of allExports.values()) {
            for (const [expName, val] of Object.entries(modExports)) {
              if (
                typeof val === "function" &&
                MetadataRegistry.has(METADATA_KEYS.MODULE, val)
              ) {
                rootModule = val as BunestCore.Type<unknown>;
                if (expName === "AppModule") break;
              }
            }
            if (rootModule) break;
          }
        }

        if (!rootModule) {
          throw new Error(
            "No Bunest entry point found. Export an `@Module()` class (e.g. `export class AppModule {}`), a `defineRoutes(...)` route group, or an `async function bootstrap()` in `main.ts`.",
          );
        }

        app = await sandboxFactory.create(rootModule, { logger: bunestLogger });
        if (configureFn) {
          await configureFn(app);
        }
      }

      // Auto-convert JSX/TSX VNodes returned from controller handlers into text/html Responses
      if (hasJsxFiles) {
        app.useGlobalInterceptors({
          async intercept(_ctx, next) {
            const result = await next.handle();
            if (isJsxVNode(result)) {
              return jsxVNodeToResponse(result);
            }
            return result;
          },
        });
      }

      // 5. Attach live 11-stage PipelineTraceHook BEFORE init() compiles routes!
      app.getHttpAdapter().setPipelineTraceHook((event) => {
        this.activeTraceEvents.push(event);
      });
      await app.init();

      this.currentApp = app;

      // 6. Introspect live DI Graph, Compiled Route Diagnostics, and (optional lazy) OpenAPI 3.1 Spec
      const routes = await app
        .getHttpAdapter()
        .ensureCompiledRouteDiagnostics();
      const devtools = new DevtoolsService({ enabled: true, app });
      const graph = devtools.getGraph(app);

      let openapi: PlaygroundOpenApiDocument | null = null;
      if (options.deferOpenApi) {
        this.cachedOpenApi = undefined;
      } else {
        openapi = this.getOpenApiDocument();
      }

      const bootMs = roundMs(nowMs() - bootStart);
      pushLog(
        "info",
        "system",
        `Bootstrapped ${graph.modules.length} module(s), ${graph.providers.length} provider(s), ${routes.length} route(s) in ${bootMs}ms [${isolateState}${cacheHits > 0 ? `, ${cacheHits}/${totalCodeFiles} cached` : ""}]`,
      );

      const bootSuccess: PlaygroundBootSuccess = {
        ok: true,
        bootMs,
        transpileMs,
        routes,
        graph,
        openapi,
        logs,
        isolate: {
          state: isolateState,
          snapshotHit: false,
          cacheHits,
          totalCodeFiles,
          lazyPackagesLoaded: [...this.lazyPackages.keys()],
          deferredOpenApi: Boolean(options.deferOpenApi),
          requestCount: this.requestCount,
        },
      };
      this.lastSnapshotHash = snapshotHash;
      this.lastBootSuccess = bootSuccess;
      return bootSuccess;
    } catch (err) {
      this.lastSnapshotHash = null;
      this.lastBootSuccess = null;
      const errorObj = err instanceof Error ? err : new Error(String(err));
      const report = toBunestErrorReport(errorObj);
      const tagged = errorObj as Error & {
        __phase?: "transpile" | "evaluate" | "bootstrap";
        __file?: string;
        __line?: number;
        __column?: number;
      };
      const phase =
        report?.code
          ? "bootstrap"
          : tagged.__phase ?? "bootstrap";
      const loc =
        tagged.__file !== undefined
          ? {
              file: tagged.__file,
              line: tagged.__line,
              column: tagged.__column,
            }
          : extractLineColFromStack(errorObj.stack, normalizedFiles);

      pushLog("error", "bunest", `${errorObj.name}: ${errorObj.message}`);

      const catalogEntry = report ? getErrorCatalogEntry(report.code) : undefined;
      return {
        ok: false,
        phase,
        name: report?.name ?? errorObj.name,
        message: errorObj.message,
        ...(report
          ? {
              code: report.code,
              title: report.title,
              ...(catalogEntry?.summary ? { summary: catalogEntry.summary } : {}),
              fixes: report.fixes,
              ...(catalogEntry?.example ? { example: catalogEntry.example } : {}),
              docsUrl: report.docs,
            }
          : {}),
        ...(loc.file ? { file: loc.file } : {}),
        ...(loc.line ? { line: loc.line } : {}),
        ...(loc.column ? { column: loc.column } : {}),
        ...(errorObj.stack ? { stack: errorObj.stack } : {}),
        partialGraph: buildPartialAstGraph(normalizedFiles, errorObj.message),
        logs,
      };
    }
  }

  async sendRequest(
    input: PlaygroundHttpRequestInput,
    options: { readonly directChannel?: boolean } = {},
  ): Promise<PlaygroundRequestResponse> {
    const logs: PlaygroundConsoleEntry[] = [];
    if (!this.currentApp) {
      return {
        ok: false,
        message: "Application is not booted. Fix bootstrap errors and click Run.",
        logs,
      };
    }

    this.requestCount++;
    const method = (input.method || "GET").toUpperCase();
    const rawPath = (input.path || "/").trim();
    const fullUrl =
      rawPath.startsWith("http://") || rawPath.startsWith("https://")
        ? rawPath
        : `http://bunest.local${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`;

    const headers = new Headers();
    if (input.headers) {
      for (const [k, v] of Object.entries(input.headers)) {
        if (k.trim()) headers.set(k.trim(), v);
      }
    }

    const init: RequestInit = { method, headers };
    if (
      input.body !== undefined &&
      input.body.length > 0 &&
      method !== "GET" &&
      method !== "HEAD"
    ) {
      init.body = input.body;
      if (!headers.has("content-type")) {
        const trimmed = input.body.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          headers.set("content-type", "application/json");
        } else {
          headers.set("content-type", "text/plain; charset=utf-8");
        }
      }
    }

    this.activeTraceEvents = [];
    this.activeLogSink = logs;
    const start = nowMs();

    try {
      const req = new Request(fullUrl, init);
      const res = await this.currentApp.fetch(req);
      const durationMs = roundMs(nowMs() - start);
      const bodyText = await res.text();
      const respHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        respHeaders[k] = v;
      });
      const contentType = res.headers.get("content-type") ?? "";
      let isJson = contentType.includes("application/json");
      if (!isJson && bodyText.trim().length > 0) {
        try {
          JSON.parse(bodyText);
          isJson = true;
        } catch {
          isJson = false;
        }
      }

      const stages = normalizePipelineTimeline(this.activeTraceEvents);
      return {
        ok: true,
        status: res.status,
        statusText: res.statusText || "",
        durationMs,
        headers: respHeaders,
        bodyText,
        isJson,
        stages,
        logs,
        ...(options.directChannel ? { directChannel: true } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
        logs,
      };
    }
  }
}
