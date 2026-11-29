/**
 * AI-actionable error catalog.
 *
 * Every bootstrap/routing exception thrown by `@bunest/core` carries a stable
 * `BUNEST_E*` code that maps to an entry here. Coding agents (and humans) can
 * rely on the code instead of parsing free-form messages, and use `fixes` as an
 * ordered list of remediation strategies.
 *
 * This module is pure data + helpers and MUST NOT import any exception class
 * (keeps the import graph acyclic). `docs/errors.md` is generated from it.
 */

export interface BunestErrorCatalogEntry {
  readonly code: string;
  /** Exception class name. */
  readonly name: string;
  readonly title: string;
  readonly summary: string;
  /** Ordered remediation strategies, most likely fix first. */
  readonly fixes: readonly string[];
  /** Minimal canonical code sample showing the most common fix. */
  readonly example?: string;
}

export const BUNEST_ERROR_DOCS_BASE_URL =
  "https://nctuanit.github.io/bunest/faq/common-errors";

export const BUNEST_ERROR_CATALOG = {
  BUNEST_E001: {
    code: "BUNEST_E001",
    name: "UnknownDependencyException",
    title: "Unknown dependency",
    summary:
      "The DI container cannot resolve a constructor parameter or property of a provider/controller in the given module.",
    fixes: [
      "Add the missing class to the `providers` array of the module that declares the requester.",
      "If the provider lives in another module, add it to that module's `exports` and add that module to `imports`.",
      "If the parameter type is an interface, union, or generic (erased at runtime), inject with `@Inject(TOKEN)` and register `{ provide: TOKEN, useClass | useValue | useFactory }`.",
      "Value-import the dependency class (never `import type`) so `design:paramtypes` keeps the runtime reference.",
      "If the dependency is genuinely optional, decorate the parameter with `@Optional()`.",
    ],
    example: `@Module({
  imports: [UsersModule],          // UsersModule must export UsersService
  providers: [OrdersService],
})
export class OrdersModule {}`,
  },
  BUNEST_E002: {
    code: "BUNEST_E002",
    name: "CircularDependencyException",
    title: "Circular dependency",
    summary:
      "Two or more providers (or modules) depend on each other, so neither can be constructed first.",
    fixes: [
      "Extract the shared logic into a third provider that both depend on (preferred).",
      "For providers: use `@Inject(forwardRef(() => OtherService))` on one side.",
      "For modules: use `forwardRef(() => OtherModule)` in one module's `imports`.",
    ],
    example: `constructor(
  @Inject(forwardRef(() => UsersService))
  private readonly users: UsersService,
) {}`,
  },
  BUNEST_E003: {
    code: "BUNEST_E003",
    name: "ScopeLeakException",
    title: "Scope leak",
    summary:
      "A longer-lived provider (e.g. SINGLETON) depends on a REQUEST-scoped provider, which would leak request state across requests.",
    fixes: [
      "Mark every provider in the chain with `{ scope: Scope.REQUEST }`.",
      "Read request data through the ambient `RequestContext`/`ClsService` inside methods instead of injecting a request-scoped provider.",
    ],
    example: `@Injectable({ scope: Scope.REQUEST })
export class ReportService {}`,
  },
  BUNEST_E004: {
    code: "BUNEST_E004",
    name: "AmbiguousProviderException",
    title: "Ambiguous provider",
    summary:
      "The same injection token is exported by more than one imported (or global) module, so resolution is ambiguous.",
    fixes: [
      "Use distinct injection tokens (e.g. `Symbol(\"PRIMARY_DB\")`, `Symbol(\"REPORTING_DB\")`).",
      "Override the token locally in the consuming module's `providers`.",
      "Remove the duplicate export from one of the modules.",
    ],
  },
  BUNEST_E005: {
    code: "BUNEST_E005",
    name: "InvalidModuleException",
    title: "Invalid module",
    summary:
      "A value listed in `imports` (or the root module) is not a class decorated with `@Module()` nor a valid dynamic module.",
    fixes: [
      "Decorate the class with `@Module({...})`.",
      "For dynamic modules return `{ module: ThisModule, providers, exports }` from `forRoot()`/`register()`.",
      "Check for `undefined` entries caused by circular file imports; use `forwardRef(() => Module)`.",
    ],
  },
  BUNEST_E006: {
    code: "BUNEST_E006",
    name: "DuplicateProviderException",
    title: "Duplicate provider",
    summary: "The same provider token is declared more than once in a single module.",
    fixes: [
      "Remove the duplicated entry from the module's `providers` array.",
      "If two implementations are intended, give them distinct tokens.",
    ],
  },
  BUNEST_E007: {
    code: "BUNEST_E007",
    name: "InvalidExportException",
    title: "Invalid export",
    summary:
      "A module exports a token that it neither provides nor imports from another module.",
    fixes: [
      "Add the token to the module's `providers` before exporting it.",
      "Or import the module that provides it and re-export that module.",
    ],
  },
  BUNEST_E060: {
    code: "BUNEST_E060",
    name: "ServerlessColdStartException",
    title: "Serverless cold-start bootstrap failed or timed out",
    summary:
      "The serverless handler failed to bootstrap the Bunest application or exceeded its configured `coldStartTimeoutMs` budget.",
    fixes: [
      "Check module providers, async `onModuleInit` hooks, and database/cache connections for slow or failing startup logic.",
      "Enable AOT metadata bundling via `bunest build --preset=<platform>` and defer heavy remote connections until first use (`lazyConnect: true`).",
      "Increase `coldStartTimeoutMs` if initialization legitimately needs more time.",
    ],
  },
  BUNEST_E061: {
    code: "BUNEST_E061",
    name: "ServerlessUnsupportedRuntimeException",
    title: "API or feature is unavailable in this serverless/edge runtime",
    summary:
      "An operation requiring POSIX filesystem, OS subprocesses, raw TCP sockets, or a Bun-only native API was invoked inside an isolated Edge runtime.",
    fixes: [
      "Replace disk-based storage (`LocalDisk`, `SqliteOrmDriver`) with edge-compatible drivers (`CloudflareR2Disk`, `S3Disk`, `D1OrmDriver`, `LibSqlOrmDriver`, `HttpSqlOrmDriver`).",
      "Build with `bunest build --preset=cloudflare` (or `deno-deploy`) so `@AutoModule` globs expand to static manifests at build time.",
      "If you need full POSIX/Bun APIs, deploy to a Tier-1 Bun serverless target (`aws-lambda`, `vercel`, or `container`).",
    ],
  },
  BUNEST_E062: {
    code: "BUNEST_E062",
    name: "ServerlessBindingNotFoundException",
    title: "Serverless environment binding not found",
    summary:
      "A driver or handler attempted to resolve a dynamic runtime binding (such as Cloudflare `D1`, `KV`, or `R2`) from the active serverless `env`, but the binding key was missing.",
    fixes: [
      "Verify the binding name in `wrangler.toml` / platform settings matches the string key configured in Bunest (e.g. `d1Binding: \"DB\"`, `binding: \"KV\"`, `binding: \"BUCKET\"`).",
      "Ensure the code executes inside a serverless handler (`createCloudflareHandler`, `createVercelHandler`, `createLambdaHandler`) so per-invocation `env` is populated.",
    ],
  },
  BUNEST_E063: {
    code: "BUNEST_E063",
    name: "ServerlessTriggerNotFoundException",
    title: "Serverless trigger handler not found",
    summary:
      "An incoming Cron, Queue, SQS, or EventBridge invocation could not be matched to any registered `@Cron()` job or `@Processor()` queue consumer.",
    fixes: [
      "Verify the cron name/expression or queue name matches the `@Cron(...)` / `@Processor(...)` registration in your modules.",
      "Import `ScheduleModule.forRoot({ mode: \"serverless\" })` or `QueueModule.forRoot({ mode: \"serverless\" })` in your root module.",
      "Configure explicit routing maps via `scheduled: { ... }` or `queues: { ... }` in your serverless adapter options.",
    ],
  },
  BUNEST_E064: {
    code: "BUNEST_E064",
    name: "LambdaRuntimeApiException",
    title: "AWS Lambda Custom Runtime API error",
    summary:
      "The Bunest AWS Lambda custom runtime loop failed to communicate with `AWS_LAMBDA_RUNTIME_API`.",
    fixes: [
      "Confirm `AWS_LAMBDA_RUNTIME_API` is set in the environment (provided automatically by AWS Lambda custom runtimes).",
      "Verify the Lambda execution role and network configuration permit loopback access to the runtime API host.",
    ],
  },
  BUNEST_E065: {
    code: "BUNEST_E065",
    name: "ServerlessDeadlineExceededException",
    title: "Serverless invocation deadline exceeded",
    summary:
      "The active serverless invocation approached or exceeded its platform execution timeout and was aborted so telemetry and logs could flush cleanly.",
    fixes: [
      "Optimize slow downstream I/O, pass `ctx.signal` to outbound `fetch()` / DB calls, or move long-running work to an async queue or `@bunest/workflows`.",
      "Adjust the platform timeout (e.g. Lambda Timeout / Vercel `maxDuration`) or `deadlineBufferMs` in adapter options.",
    ],
  },
  BUNEST_E101: {
    code: "BUNEST_E101",
    name: "DuplicateRouteException",
    title: "Duplicate route",
    summary:
      "Two controller handlers resolve to the same HTTP method + canonical path (+ host/version).",
    fixes: [
      "Change the path of one handler or its controller prefix.",
      "Use `@Version()` / `@Controller({ version })` or `host` to disambiguate intentionally.",
      "If shadowing is intended, configure `routeConflictPolicy` on the application.",
    ],
  },
  BUNEST_E102: {
    code: "BUNEST_E102",
    name: "InvalidControllerException",
    title: "Invalid controller",
    summary:
      "A class registered in a module's `controllers` array is missing `@Controller()`.",
    fixes: [
      "Decorate the class with `@Controller(\"prefix\")`.",
      "If it is a service, move it from `controllers` to `providers`.",
    ],
  },
  BUNEST_E103: {
    code: "BUNEST_E103",
    name: "InvalidRouteException",
    title: "Invalid route",
    summary:
      "Route metadata or parameter bindings are invalid (e.g. malformed path, conflicting parameter decorators).",
    fixes: [
      "Read the message for the offending handler and fix its path or parameter decorators.",
      "Ensure each handler parameter has exactly one binding decorator (`@Body`, `@Param`, `@Query`, ...).",
    ],
  },
  BUNEST_E201: {
    code: "BUNEST_E201",
    name: "WorkerSpawnException",
    title: "Worker failed to start",
    summary:
      "A Bun Worker thread failed to resolve, boot, or emit its READY handshake within the startup timeout.",
    fixes: [
      "Verify the worker script URL/path exists (prefer `new URL('./my.worker.ts', import.meta.url)`).",
      "Ensure the worker entry calls `defineWorker(...)` or `bootstrapWorkerApplication(...)` synchronously before any top-level `await`.",
      "Check any `preload` module specifiers and increase `startupTimeoutMs` if worker bootstrap performs slow I/O.",
    ],
    example: `WorkerModule.registerPool({
  name: "crypto",
  script: new URL("./crypto.worker.ts", import.meta.url),
  startupTimeoutMs: 10_000,
})`,
  },
  BUNEST_E202: {
    code: "BUNEST_E202",
    name: "WorkerTimeoutException",
    title: "Worker task timed out",
    summary:
      "A task dispatched to a Bun Worker pool did not finish before its configured `timeoutMs` deadline.",
    fixes: [
      "Increase `timeoutMs` on `pool.run()` or `taskTimeoutMs` on the pool configuration for legitimately long workloads.",
      "Inspect the worker task for infinite loops, unawaited promises, or blocking calls, and honor `ctx.signal` for cooperative cancellation.",
    ],
  },
  BUNEST_E203: {
    code: "BUNEST_E203",
    name: "WorkerPoolSaturatedException",
    title: "Worker pool queue saturated",
    summary:
      "The worker pool pending task queue reached `maxQueueSize` and rejected the new task to preserve backpressure.",
    fixes: [
      "Increase `maxThreads` or `maxQueueSize` if the host has spare CPU and memory capacity.",
      "Apply upstream rate limiting or move bursty background work to a durable `@bunest/jobs/queues` queue.",
    ],
  },
  BUNEST_E204: {
    code: "BUNEST_E204",
    name: "WorkerTerminatedException",
    title: "Worker terminated unexpectedly",
    summary:
      "A Bun Worker thread crashed, exited, or the worker pool closed before an in-flight or queued task completed.",
    fixes: [
      "Check worker error logs for uncaught exceptions or out-of-memory exits (consider disabling `smol: true` for memory-heavy tasks).",
      "Ensure `pool.close()` is only called during application shutdown after awaiting pending work.",
    ],
  },
  BUNEST_E205: {
    code: "BUNEST_E205",
    name: "WorkerTaskNotFoundException",
    title: "Worker task handler not found",
    summary:
      "No handler matching the requested task name is registered inside the target Bun Worker.",
    fixes: [
      "Register the task name in `defineWorker({ [taskName]: handler })` or decorate a method with `@WorkerHandler(taskName)`.",
      "Share a typed `defineWorkerContract(taskName)` object between caller and worker to prevent typos.",
    ],
  },
} as const satisfies Record<string, BunestErrorCatalogEntry>;

export type BunestErrorCode = keyof typeof BUNEST_ERROR_CATALOG;

export function isBunestErrorCode(value: unknown): value is BunestErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(BUNEST_ERROR_CATALOG, value)
  );
}

export function getErrorCatalogEntry(
  code: string,
): BunestErrorCatalogEntry | undefined {
  return isBunestErrorCode(code) ? BUNEST_ERROR_CATALOG[code] : undefined;
}

export function getErrorDocsUrl(code: string): string {
  return `${BUNEST_ERROR_DOCS_BASE_URL}#${code.toLowerCase()}`;
}

/** Machine-readable, JSON-safe description of a Bunest error. */
export interface BunestErrorReport {
  readonly code: string;
  readonly name: string;
  readonly title: string;
  readonly message: string;
  readonly fixes: readonly string[];
  readonly docs: string;
  readonly details: Readonly<Record<string, unknown>>;
}

const OMITTED_DETAIL_KEYS = new Set(["stack", "message", "name", "code"]);

function toJsonSafe(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  switch (typeof value) {
    case "string":
    case "number":
    case "boolean":
      return value;
    case "bigint":
      return value.toString();
    case "symbol":
      return value.toString();
    case "function":
      return (value as { name?: string }).name || "<anonymous>";
    default:
      break;
  }
  if (depth > 4) return "[…]";
  if (Array.isArray(value)) return value.map((v) => toJsonSafe(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = toJsonSafe(v, depth + 1);
  }
  return out;
}

/**
 * Builds a structured report for any error carrying a known `BUNEST_E*` code.
 * Returns `undefined` for foreign errors.
 */
export function toBunestErrorReport(
  error: unknown,
): BunestErrorReport | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  const entry = typeof code === "string" ? getErrorCatalogEntry(code) : undefined;
  if (!entry) return undefined;

  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(error)) {
    if (OMITTED_DETAIL_KEYS.has(key)) continue;
    if (key === "details" && value && typeof value === "object") {
      Object.assign(details, toJsonSafe(value) as Record<string, unknown>);
      continue;
    }
    details[key] = toJsonSafe(value);
  }

  return {
    code: entry.code,
    name: entry.name,
    title: entry.title,
    message: String((error as { message?: unknown }).message ?? ""),
    fixes: entry.fixes,
    docs: getErrorDocsUrl(entry.code),
    details,
  };
}

/**
 * Compact, token-efficient rendering for coding agents and CI logs.
 * Falls back to `name: message` for errors without a Bunest code.
 */
export function formatBunestErrorForAgent(error: unknown): string {
  const report = toBunestErrorReport(error);
  if (!report) {
    if (error instanceof Error) return `${error.name}: ${error.message}`;
    return String(error);
  }
  const firstLine = report.message.split("\n")[0] ?? report.message;
  const lines = [
    `[${report.code}] ${report.title}: ${firstLine}`,
    ...report.fixes.map((fix, i) => `  fix ${i + 1}: ${fix}`),
    `  docs: ${report.docs}`,
  ];
  return lines.join("\n");
}
