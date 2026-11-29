# Triển khai Serverless & Edge

Bunest hỗ trợ đồng thời **cả hai tầng** — Serverless chạy native trên **Bun (Tier 1)** và **WinterTC V8 Edge Isolates (Tier 2)** — thông qua một điểm nhập duy nhất `@bunest/core/serverless`, giữ nguyên triết lý **0 external runtime dependencies** và toàn bộ hệ thống DI, controller, pipe, guard và `defineRoutes()` của Bunest (**ADR-021**).

## Bảng phân tầng nền tảng

| Tầng | Nền tảng hỗ trợ | Runtime | Đóng gói | Phù hợp cho |
| --- | --- | --- | --- | --- |
| **Tier 1 — Bun-Native Serverless** | AWS Lambda (`provided.al2023`), Vercel Functions (`bun1.x`), Cloud Run, Fly.io, Railway, Render | Toàn bộ Bun native (`Bun.SQL`, `Bun.RedisClient`, `Bun.password`, binary biên dịch sẵn) | Binary Linux `bootstrap` (`--bytecode`), ESM Layer, Vercel Build Output API v3, hoặc Alpine Container | API đầy đủ tính năng, xử lý nặng, Postgres/MySQL/Redis, streaming SSR/AI |
| **Tier 2 — WinterTC Edge Isolates** | Cloudflare Workers (`nodejs_compat`), Deno Deploy, Vercel Edge | Web Standards (`fetch`, Web Crypto, `CompressionStream`, `AsyncLocalStorage`) + Edge FS stub (`fs-runtime.edge.ts`) | Bundle ESM đơn file (`dist/worker.js` / `dist/deno/mod.js`) được kiểm duyệt 0 `node:fs`/`child_process`/`Bun.serve()` | Cold start toàn cầu dưới 5ms, Cloudflare D1/KV/R2, HTTP SQL (Neon/Turso), auth/routing tại Edge |

---

## Khởi tạo nhanh bằng `@bunest/cli`

Tạo dự án serverless mới đã cấu hình sẵn theo nền tảng mục tiêu:

```bash
# Cloudflare Workers (nền tảng mặc định khi chọn --preset serverless)
bunest new my-edge-api --preset serverless --platform cloudflare

# AWS Lambda (APIGW v1/v2, Function URL, SQS, EventBridge)
bunest new my-lambda-api --preset serverless --platform aws-lambda

# Vercel Functions (Bun 1.x Build Output API v3)
bunest new my-vercel-api --preset serverless --platform vercel

# Deno Deploy hoặc Container scale-to-zero (Cloud Run / Fly.io)
bunest new my-deno-api --preset serverless --platform deno-deploy
bunest new my-container-api --preset serverless --platform container
```

Build và deploy bằng preset tích hợp sẵn:

```bash
bunest build --preset cloudflare                      # dist/worker.js + wrangler.toml + kiểm duyệt Edge
bunest build --preset aws-lambda --lambda-mode binary --arch arm64  # dist/lambda/bootstrap + template.yaml
bunest build --preset aws-lambda --lambda-mode layer --streaming    # dist/lambda/index.mjs + RESPONSE_STREAM
bunest build --preset vercel                          # .vercel/output (Build Output API v3, bun1.x)
bunest build --preset deno-deploy                     # dist/deno/mod.js + deno.json + kiểm duyệt Edge
bunest build --preset container                       # dist/server.js + Alpine Dockerfile

bunest deploy --target cloudflare --dry-run           # Xem trước lệnh build + wrangler deploy
```

---

## Cloudflare Workers (HTTP, Cron, Queues & Dynamic Bindings)

Export handler tạo từ `createCloudflareHandler(AppModule)` tại `src/worker.ts`. Toàn bộ per-request `env` bindings (`D1Database`, `KVNamespace`, `R2Bucket`, biến bí mật) và `ctx.waitUntil()` được truyền tự động qua `AsyncLocalStorage` (`ServerlessContextStorage`) để các singleton provider hoàn toàn an toàn đồng thời:

```ts
// src/worker.ts
import { createCloudflareHandler } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export default createCloudflareHandler(AppModule);
```

Inject `env` hoặc `ExecutionContext` trực tiếp vào controller:

```ts
import { Controller, Get } from "@bunest/core";
import {
  ExecutionCtx,
  ServerlessEnv,
  type ServerlessExecutionContext,
} from "@bunest/core/serverless";

@Controller("/api", { tag: "edge" })
export class EdgeController {
  @Get("hello", { summary: "Edge greeting kèm waitUntil" })
  hello(
    @ServerlessEnv("APP_NAME") appName: string,
    @ExecutionCtx() ctx: ServerlessExecutionContext,
  ) {
    ctx.waitUntil(Promise.resolve("background audit"));
    return { app: appName, invocationId: ctx.invocationId };
  }
}
```

### Binding động cho D1, KV và R2

Khởi tạo driver Cloudflare một lần dạng singleton theo tên binding — mỗi request sẽ tự lấy đúng binding từ `env` hiện tại (ném lỗi `BUNEST_E062` kèm hướng dẫn sửa nếu quên khai báo trong `wrangler.toml`):

```ts
import { CloudflareKvCacheStore } from "@bunest/cache";
import { D1OrmDriver } from "@bunest/orm";
import { CloudflareR2Disk } from "@bunest/storage";

const db = new D1OrmDriver({ binding: "DB" });
const cache = new CloudflareKvCacheStore({ binding: "CACHE" });
const bucket = new CloudflareR2Disk({ binding: "BUCKET" });
```

Xem ví dụ hoàn chỉnh tại [`examples/serverless-cloudflare`](https://github.com/nctuanit/bunest/tree/main/examples/serverless-cloudflare).

---

## AWS Lambda (APIGW v1/v2, ALB, Streaming, SQS & EventBridge)

`@bunest/core/serverless` cung cấp 3 entrypoint cho AWS Lambda:

1. **`createLambdaHandler(AppModule)`**: Tự động nhận diện và điều hướng:
   - API Gateway HTTP API v2 & Function URLs (hỗ trợ binary base64 + `cookies[]`)
   - API Gateway REST API v1 & ALB (`multiValueHeaders` + `Set-Cookie`)
   - SQS batch kèm cơ chế báo lỗi từng phần (`{ batchItemFailures }`)
   - EventBridge / CloudWatch Scheduled Events điều phối thẳng tới `@Cron(...)`
2. **`createLambdaStreamingHandler(AppModule)`**: Stream trực tiếp `Response.body` theo giao thức Lambda Response Streaming với prelude 8 byte NUL (lý tưởng cho SSE & streaming LLM).
3. **`startLambdaRuntime(handler)`**: Vòng lặp AWS Lambda Custom Runtime API (`2018-06-01`) tích hợp sẵn — biên dịch ứng dụng thành binary Linux `arm64`/`x64` `bootstrap` duy nhất qua `bunest build --preset aws-lambda --lambda-mode binary --arch arm64` để chạy trên `provided.al2023` không cần Lambda Layer.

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

Xem ví dụ hoàn chỉnh tại [`examples/serverless-aws-lambda`](https://github.com/nctuanit/bunest/tree/main/examples/serverless-aws-lambda).

---

## Vercel Functions (Bun 1.x Runtime)

Dùng `createVercelHandler(AppModule)` để export các phương thức Web Fetch (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) và `handleCron` có xác thực `CRON_SECRET` chống timing-attack:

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

Chạy `bunest build --preset vercel` sẽ sinh thư mục `.vercel/output` chuẩn Build Output API v3 (`"runtime": "bun1.x"`, `"supportsResponseStreaming": true`) và tự động đồng bộ lịch `crons` từ các decorator `@Cron(...)`.

Xem ví dụ hoàn chỉnh tại [`examples/serverless-vercel`](https://github.com/nctuanit/bunest/tree/main/examples/serverless-vercel).

---

## Container Scale-to-Zero (Cloud Run, Fly.io, Railway, Render)

Với các nền tảng container scale-to-zero, `startServerlessContainer(AppModule)` tự động lắng nghe biến `PORT` (mặc định `8080` trên Cloud Run), gắn sẵn `/_healthz` và `/_readyz` (tự trả `503` khi đang drain), và thoát an toàn khi nhận `SIGTERM`/`SIGINT` kèm flush telemetry:

```ts
import { startServerlessContainer } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

await startServerlessContainer(AppModule, {
  drainTimeoutMs: 10_000,
});
```

---

## Trigger ngoài HTTP (`@bunest/jobs`) & Tự động Flush Telemetry (`@bunest/observability`)

Trong môi trường serverless, các timer chạy nền (`setInterval`/`setTimeout`) và vòng lặp polling cần được tắt để isolate ngủ đông sạch sẽ giữa các lời gọi:

```ts
@Module({
  imports: [
    ScheduleModule.forRoot({ mode: "serverless" }), // Tắt timer nền; chạy qua Cron trigger
    QueueModule.forRoot({ mode: "serverless" }),    // Tắt Redis polling; chạy qua SQS / CF Queues
    QueueModule.registerQueue({ name: "emails" }),
  ],
})
export class AppModule {}
```

Cả `Tracer` (`BatchSpanProcessor`) và `OtlpHttpMetricsExporter` đều hỗ trợ `serverless: "auto"` (hoặc `true`), tắt `setInterval` nền, triển khai `OnInvocationEnd` và tự đăng ký vào `registerServerlessFlushHook()`. Cuối mỗi invocation, `ServerlessLifecycleHost` tự động flush toàn bộ span/metric qua `ctx.waitUntil()` (Cloudflare/Vercel) hoặc `drainWaitUntil()` có giới hạn thời gian (AWS Lambda) mà không bị flush trùng lặp.

---

## Cơ sở dữ liệu & Cache tối ưu cho Serverless

- **HTTP SQL qua `fetch()` (`@bunest/orm`)**: Dùng `HttpSqlOrmDriver` (hoặc `{ type: "postgres", httpSql: true, httpSqlFormat: "neon" }`) cho Neon Serverless HTTP `/sql` và các endpoint SQL JSON trên Edge.
- **Pool preset cho Serverless (`@bunest/orm`)**: Bật `serverless: true` trong `DataSource` / `OrmModule.forRoot()` để giới hạn pool (`max: 1`, `idleTimeout: 5`, `maxLifetime: 60`).
- **Upstash Redis REST (`@bunest/cache`)**: Dùng `UpstashRedisCacheStore` giao tiếp qua HTTP REST + `/pipeline`, hoàn toàn không cần TCP socket.

---

## Chẩn đoán tĩnh cho Edge & Mã lỗi chuẩn

Khi `bunest.json` cấu hình `"serverless": { "preset": "cloudflare" }` (hoặc `"deno-deploy"`), `bunest check` và VS Code Extension sẽ tự động cảnh báo:

- **`BUNEST_EDGE001`**: Cảnh báo khi import module không tương thích Edge (`LocalDisk`, `SqliteOrmDriver`, `RedisQueueDriver`, `WorkerPoolModule`) hoặc gọi trực tiếp `Bun.serve()` / `Bun.spawn()`.
- **`BUNEST_EDGE002`**: Cảnh báo khi `@AutoModule({ scan })` thiếu `manifest` tĩnh (được tự động xử lý khi build bằng `bunest build --preset cloudflare`).

Mọi lỗi serverless lúc chạy đều mang mã chuẩn **`BUNEST_E060`–`BUNEST_E065`** (chạy `bunest explain error BUNEST_E062` để xem hướng dẫn sửa).
