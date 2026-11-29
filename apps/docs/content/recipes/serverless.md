# Serverless & Edge Deployment

Bunest supports **both** Bun-native serverless runtimes (**Tier 1**) and WinterTC V8 Edge isolates (**Tier 2**) from a single `@bunest/core/serverless` subpath — with **zero external runtime dependencies** and the exact same NestJS-style DI, controllers, pipes, guards, and functional `defineRoutes()` APIs (**ADR-021**).

## Tier Matrix

| Tier | Platforms | Runtime | Packaging | Best For |
| --- | --- | --- | --- | --- |
| **Tier 1 — Bun-Native Serverless** | AWS Lambda (`provided.al2023`), Vercel Functions (`bun1.x`), Cloud Run, Fly.io, Railway, Render | Full native Bun (`Bun.SQL`, `Bun.RedisClient`, `Bun.password`, compiled binaries) | Compiled Linux `bootstrap` binary (`--bytecode`), ESM Layer, Vercel Build Output API v3, or Alpine Container | Full-featured APIs, heavy compute, Postgres/MySQL/Redis, streaming SSR/AI |
| **Tier 2 — WinterTC Edge Isolates** | Cloudflare Workers (`nodejs_compat`), Deno Deploy, Vercel Edge | V8 Web Standards (`fetch`, Web Crypto, `CompressionStream`, `AsyncLocalStorage`) + Edge FS stub (`fs-runtime.edge.ts`) | Single-file Edge ESM bundle (`dist/worker.js` / `dist/deno/mod.js`) audited for zero `node:fs`/`child_process`/`Bun.serve()` | Sub-5ms global cold starts, Cloudflare D1/KV/R2, HTTP SQL (Neon/Turso), edge auth/routing |

---

## Quick Start with `@bunest/cli`

Scaffold a serverless starter preconfigured for your target platform:

```bash
# Cloudflare Workers (default serverless platform)
bunest new my-edge-api --preset serverless --platform cloudflare

# AWS Lambda (APIGW v1/v2, Function URL, SQS, EventBridge)
bunest new my-lambda-api --preset serverless --platform aws-lambda

# Vercel Functions (Bun 1.x Build Output API v3)
bunest new my-vercel-api --preset serverless --platform vercel

# Deno Deploy or Scale-to-Zero Containers (Cloud Run / Fly.io)
bunest new my-deno-api --preset serverless --platform deno-deploy
bunest new my-container-api --preset serverless --platform container
```

Build and deploy with preset-aware commands:

```bash
bunest build --preset cloudflare                      # dist/worker.js + wrangler.toml + Edge safety audit
bunest build --preset aws-lambda --lambda-mode binary --arch arm64  # dist/lambda/bootstrap + template.yaml
bunest build --preset aws-lambda --lambda-mode layer --streaming    # dist/lambda/index.mjs + RESPONSE_STREAM
bunest build --preset vercel                          # .vercel/output (Build Output API v3, bun1.x)
bunest build --preset deno-deploy                     # dist/deno/mod.js + deno.json + Edge safety audit
bunest build --preset container                       # dist/server.js + Alpine Dockerfile

bunest deploy --target cloudflare --dry-run           # Preview build + wrangler deploy
```

---

## Cloudflare Workers (HTTP, Cron, Queues & Dynamic Bindings)

Export the handler produced by `createCloudflareHandler(AppModule)` from `src/worker.ts`. Per-request `env` bindings (`D1Database`, `KVNamespace`, `R2Bucket`, secrets) and `ctx.waitUntil()` are propagated automatically through `AsyncLocalStorage` (`ServerlessContextStorage`) so singleton providers stay 100% concurrency-safe:

```ts
// src/worker.ts
import { createCloudflareHandler } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export default createCloudflareHandler(AppModule);
```

Inject per-request `env` or `ExecutionContext` cleanly into any controller:

```ts
import { Controller, Get } from "@bunest/core";
import {
  ExecutionCtx,
  ServerlessEnv,
  type ServerlessExecutionContext,
} from "@bunest/core/serverless";

@Controller("/api", { tag: "edge" })
export class EdgeController {
  @Get("hello", { summary: "Edge greeting with waitUntil" })
  hello(
    @ServerlessEnv("APP_NAME") appName: string,
    @ExecutionCtx() ctx: ServerlessExecutionContext,
  ) {
    ctx.waitUntil(Promise.resolve("background audit"));
    return { app: appName, invocationId: ctx.invocationId };
  }
}
```

### Dynamic D1, KV, and R2 Bindings

Register Cloudflare drivers once as singletons using the binding key string — each request resolves the binding from the active `env` automatically (throwing `BUNEST_E062` if a binding is missing in `wrangler.toml`):

```ts
import { CloudflareKvCacheStore } from "@bunest/cache";
import { D1OrmDriver } from "@bunest/orm";
import { CloudflareR2Disk } from "@bunest/storage";

const db = new D1OrmDriver({ binding: "DB" });
const cache = new CloudflareKvCacheStore({ binding: "CACHE" });
const bucket = new CloudflareR2Disk({ binding: "BUCKET" });
```

See the full runnable example in [`examples/serverless-cloudflare`](https://github.com/nctuanit/bunest/tree/main/examples/serverless-cloudflare).

---

## AWS Lambda (APIGW v1/v2, ALB, Streaming, SQS & EventBridge)

Bunest ships three AWS Lambda entrypoints in `@bunest/core/serverless`:

1. **`createLambdaHandler(AppModule)`**: Automatically detects and routes:
   - API Gateway HTTP API v2 & Function URLs (binary base64 + `cookies[]`)
   - API Gateway REST API v1 & ALB (`multiValueHeaders` + `Set-Cookie`)
   - SQS batches with automatic partial batch failure reporting (`{ batchItemFailures }`)
   - EventBridge / CloudWatch Scheduled Events dispatched to `@Cron(...)` handlers
2. **`createLambdaStreamingHandler(AppModule)`**: Streams `Response.body` chunks via Lambda Response Streaming with the required 8-NUL JSON metadata prelude (ideal for SSE & LLM token streaming).
3. **`startLambdaRuntime(handler)`**: Built-in AWS Lambda Custom Runtime API (`2018-06-01`) loop — compile your app into a single Linux `arm64`/`x64` `bootstrap` binary with `bunest build --preset aws-lambda --lambda-mode binary --arch arm64` and deploy on `provided.al2023` with zero Lambda Layers.

```ts
// src/handler.ts
import {
  createLambdaHandler,
  createLambdaStreamingHandler,
  startLambdaRuntime,
} from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export const handler = createLambdaHandler(AppModule);
export const streamingHandler = createLambdaStreamingHandler(AppModule);

if (process.env.AWS_LAMBDA_RUNTIME_API) {
  await startLambdaRuntime(handler);
}
```

See [`examples/serverless-aws-lambda`](https://github.com/nctuanit/bunest/tree/main/examples/serverless-aws-lambda).

---

## Vercel Functions (Bun 1.x Runtime)

Use `createVercelHandler(AppModule)` to expose both Web Fetch handlers (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) and timing-safe `CRON_SECRET` verified Cron dispatch (`handleCron`):

```ts
// api/index.ts
import { createVercelHandler } from "@bunest/core/serverless";
import { AppModule } from "../src/app.module";

const vercel = createVercelHandler(AppModule);

export const GET = vercel.GET;
export const POST = vercel.POST;
export const handleCron = vercel.handleCron;
export default vercel;
```

Running `bunest build --preset vercel` generates `.vercel/output` (Build Output API v3) configured with `"runtime": "bun1.x"`, `"supportsResponseStreaming": true`, and automatically synced `crons` discovered from `@Cron(...)` decorators.

See [`examples/serverless-vercel`](https://github.com/nctuanit/bunest/tree/main/examples/serverless-vercel).

---

## Scale-to-Zero Containers (Cloud Run, Fly.io, Railway, Render)

For containerized serverless platforms, `startServerlessContainer(AppModule)` binds `PORT` (default `8080` on Cloud Run), exposes built-in `/_healthz` and `/_readyz` probes (automatically switching `/_readyz` to `503` while draining), and performs bounded `SIGTERM`/`SIGINT` drain + telemetry flush before exit:

```ts
import { startServerlessContainer } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

await startServerlessContainer(AppModule, {
  drainTimeoutMs: 10_000,
});
```

---

## Non-HTTP Triggers (`@bunest/jobs`) & Telemetry Auto-Flush (`@bunest/observability`)

In serverless mode, background timers (`setInterval`/`setTimeout`) and daemon polling loops must be suppressed so isolates freeze cleanly between requests:

```ts
@Module({
  imports: [
    ScheduleModule.forRoot({ mode: "serverless" }), // Suppresses timers; invoked by Cron triggers
    QueueModule.forRoot({ mode: "serverless" }),    // Suppresses Redis polling; invoked by SQS/CF Queues
    QueueModule.registerQueue({ name: "emails" }),
  ],
})
export class AppModule {}
```

Both `Tracer` (`BatchSpanProcessor`) and `OtlpHttpMetricsExporter` accept `serverless: "auto"` (or `true`), suppress background flush intervals, implement `OnInvocationEnd`, and register with `registerServerlessFlushHook()`. At the end of every invocation, `ServerlessLifecycleHost` flushes pending spans/metrics automatically through `ctx.waitUntil()` (Cloudflare/Vercel) or bounded `drainWaitUntil()` (AWS Lambda) with zero double-flushing.

---

## Serverless Databases & Caches

- **HTTP SQL over `fetch()` (`@bunest/orm`)**: Use `HttpSqlOrmDriver` (or `{ type: "postgres", httpSql: true, httpSqlFormat: "neon" }`) for Neon Serverless HTTP `/sql` and generic JSON SQL endpoints in Edge isolates.
- **Connection pool preset (`@bunest/orm`)**: Pass `serverless: true` to `DataSource` / `OrmModule.forRoot()` to cap connections for Lambda/Vercel (`max: 1`, `idleTimeout: 5`, `maxLifetime: 60`).
- **Upstash Redis REST (`@bunest/cache`)**: Use `UpstashRedisCacheStore` for HTTP REST + `/pipeline` caching with zero TCP sockets.

---

## Static Edge Diagnostics & Error Codes

When `bunest.json` specifies `"serverless": { "preset": "cloudflare" }` (or `"deno-deploy"`), `bunest check` and the VS Code extension automatically emit:

- **`BUNEST_EDGE001`**: Warns when importing Edge-incompatible modules (`LocalDisk`, `SqliteOrmDriver`, `RedisQueueDriver`, `WorkerPoolModule`) or calling `Bun.serve()` / `Bun.spawn()`.
- **`BUNEST_EDGE002`**: Warns when `@AutoModule({ scan })` lacks a static `manifest` (resolved automatically by `bunest build --preset cloudflare`).

Runtime serverless errors carry stable catalog codes **`BUNEST_E060`–`BUNEST_E065`** (run `bunest explain error BUNEST_E062` for guided fixes).
