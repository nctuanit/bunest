# Cloudflare Workers Edge Example (`serverless-cloudflare`)

Cloudflare Workers edge application built with `@bunest/core/serverless` and native Cloudflare bindings:

- **D1 + KV Cache with `waitUntil` (`GET /api/notes`)**: Reads from `D1OrmDriver` (`DB` binding) and warms `CloudflareKvCacheStore` (`CACHE` binding) asynchronously via `@ExecutionCtx().waitUntil(...)`
- **R2 Object Storage (`POST /api/files/:key`, `GET /api/files/:key`)**: Stores and retrieves objects using `CloudflareR2Disk` (`BUCKET` binding)
- **Worker Environment Injection (`GET /api/health`)**: Injects Cloudflare Worker `env` variables via `@ServerlessEnv("APP_NAME")`
- **Cron Triggers (`EdgeAuditService`)**: Dispatches `@Cron("0 * * * *", { name: "hourly-cleanup" })` from Cloudflare `scheduled()` events
- **Cloudflare Queues (`NotificationsProcessor`)**: Consumes `notifications` queue batches via `@Processor("notifications")` with per-message `ack()` / `retry()` semantics

## Structure

- `src/worker.ts` — Cloudflare Worker entrypoint (`createCloudflareHandler(AppModule)`)
- `src/app.module.ts` — Root `AppModule` configuring serverless `ScheduleModule`, `QueueModule`, and `EdgeModule`
- `src/edge/` — `EdgeModule`, `EdgeController`, `EdgeAuditService`, `NotificationsProcessor`, and DI tokens (`edge.tokens.ts`)
- `wrangler.toml` — Wrangler deployment config with sample D1, KV, R2, and Queues bindings

## Run & Build

```bash
bun run --cwd examples/serverless-cloudflare test
bun run --cwd examples/serverless-cloudflare typecheck
bun run --cwd examples/serverless-cloudflare build
```
