# Vercel Functions Serverless Example (`serverless-vercel`)

Serverless Vercel Functions (Bun 1.x runtime) example using `@bunest/core/serverless` and `@bunest/jobs`:

- **Web-Standard HTTP Method Handlers (`api/index.ts`)**: Exports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `handleCron`, and default fetch handler from `createVercelHandler(AppModule)`
- **REST Endpoints (`VercelController`)**: `GET /api/hello` and `POST /api/echo`
- **Authenticated Vercel Cron (`DigestService`)**: Verifies `Authorization: Bearer <CRON_SECRET>` and dispatches `@Cron("0 2 * * *", { name: "daily-digest" })`
- **Build Output API v3**: Configured via `vercel.json` (`bunVersion: "1.x"`) and `bunest.json` (`preset: "vercel"`)

## Structure

- `api/index.ts` — Vercel Functions entrypoint
- `src/app.module.ts` — Root `AppModule` configuring serverless `ScheduleModule`
- `src/digest/digest.service.ts` — Scheduled `DigestService`
- `src/vercel/vercel.controller.ts` — HTTP `VercelController`
- `vercel.json` — Vercel runtime and cron configuration

## Run & Build

```bash
bun run --cwd examples/serverless-vercel test
bun run --cwd examples/serverless-vercel typecheck
bun run --cwd examples/serverless-vercel build
```
