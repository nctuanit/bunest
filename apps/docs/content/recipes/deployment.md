# Deployment & Production Checklist

Bunest compiles routes, DI graphs, validation schemas, and declarative repositories **once at bootstrap** directly onto `Bun.serve()`, making it ideal for lightweight containers and single-file compiled binaries. This guide covers production deployment patterns and a pre-launch checklist.

## 1. Multi-Stage Docker Image

Use the official `oven/bun` image with a minimal runtime stage so your production container stays small and fast to cold-start:

This Dockerfile assumes the app has a `build` script that emits `dist/main.js` and a `/health/live` endpoint. Copy any additional build configuration into the builder stage.

@@filename(Dockerfile)

```dockerfile
# Stage 1: Install dependencies & build
FROM oven/bun:1.4.5 AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN bun run build

# Stage 2: Minimal production runtime
FROM oven/bun:1.4.5-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/dist ./dist

USER bun
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD bun -e 'const r = await fetch("http://127.0.0.1:3000/health/live"); process.exit(r.ok ? 0 : 1)'

CMD ["bun", "run", "dist/main.js"]
```

## 2. Build a standalone executable

From the application directory, use the Bunest CLI to package the app with the Bun runtime. The CLI emits constructor DI metadata by default and expands `@AutoModule()` globs into a build-time manifest.

```bash
bunest build --compile --minify
./dist/main
```

On Windows, run `.\dist\main.exe` in PowerShell. These paths assume a `src/main.ts` entry point and the default `dist` output directory. Use `--outdir` to change the directory. The CLI currently builds for the build host's operating system and architecture. Build on a runner that matches the deployment target.

Run the executable directly on the deployment host. Supply secrets, database URLs, and identity provider settings at runtime. Deploy files read from the filesystem, such as SQL migrations or templates, alongside the executable or configure them for embedding. Compile mode bypasses the ESM build's `compilerOptions.assets` copy step.

Smoke-test the executable from a clean directory with deployment settings. Check a health endpoint, a protected endpoint, and paths to runtime files. If the app uses a database, Redis, or an external identity provider, check connectivity from the target environment. [Bun executable documentation](https://bun.com/docs/compiler/executables) · [Bunest CLI](/observability/cli)

## 3. Graceful Shutdown

Enable shutdown hooks so in-flight HTTP requests, database pools, Redis clients, and background workers drain cleanly on `SIGTERM` / `SIGINT` (Kubernetes pod eviction, rolling deploys):

@@filename(main.ts)

```ts
import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

const app = await BunestFactory.create(AppModule);

// Ensures OnModuleDestroy, BeforeApplicationShutdown, and OnApplicationShutdown run on SIGTERM/SIGINT
app.enableShutdownHooks();

// Harden defaults for production
app.useSecurityHeaders();
app.enableCors({
  origin: process.env.CORS_ORIGINS?.split(",") ?? [],
  credentials: true,
});

const port = Number(Bun.env.PORT ?? 3000);
await app.listen(port, "0.0.0.0");
```

## 4. Health Probes (Liveness & Readiness)

Expose separate `/health/live` (process is responsive) and `/health/ready` (DB/Redis dependencies are reachable) endpoints using [`@bunest/observability`](/observability/observability):

This example assumes an application-provided `DatabaseService` whose `ping()` runs a bounded database check.

Import `TerminusModule` in the module that declares this controller.

@@filename(health.controller.ts)

```ts
import { Controller, Get } from "@bunest/core";
import { HealthCheck, HealthCheckService, HealthIndicatorService } from "@bunest/observability";
import { Public } from "@bunest/security/auth";
import { DatabaseService } from "./database.service";

@Public()
@Controller("health")
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly database: DatabaseService,
  ) {}

  @Get("live")
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get("ready")
  @HealthCheck()
  ready() {
    return this.health.check([
      async () => {
        const database = this.indicators.check("database");
        try {
          await this.database.ping();
          return database.up();
        } catch {
          return database.down("Database unavailable");
        }
      },
    ]);
  }
}
```

## 5. Production Pre-Launch Checklist

| Area | Check | Reference |
| --- | --- | --- |
| **Environment** | `NODE_ENV=production` set (suppresses stack traces in error responses) | [Exception filters](/overview/exception-filters) |
| **Validation** | Global `ValidationPipe` enabled (`whitelist: true`, `forbidNonWhitelisted: true`) | [Validation](/techniques/validation) |
| **Security Headers & CSRF** | `app.useSecurityHeaders()` and `enableCsrfProtection()` (for cookie auth) enabled | [Security Module](/security/security-module) |
| **Rate Limiting** | `ThrottlerModule` / `@Throttle()` configured on auth & public endpoints | [Security Module](/security/security-module) |
| **Body Limits** | Explicit `bodyLimit` set to prevent oversized payload DoS | [Streaming & Uploads](/techniques/streaming-uploads) |
| **Graceful Shutdown** | `app.enableShutdownHooks()` called before `app.listen()` | [Lifecycle events](/fundamentals/lifecycle-events) |
| **Observability** | Structured JSON logging, `/metrics` Prometheus scrape, OTLP traces configured | [Observability](/observability/observability) |
| **Migrations** | Database migrations run as a release job before scaling new pods | [ORM & Adapters](/data/orm-adapters) |
| **Hardened Runtime** | Opt-in `--hardened` (`--disallow-code-generation-from-strings=strict`) on compiled binaries & containers | [Hardened Runtime](#6-hardened-runtime-disallow-code-generation-from-strings) |

## 6. Hardened Runtime (`--disallow-code-generation-from-strings`)

Bunest's entire 19-package runtime executes **zero** `eval()` or `new Function()` calls. You can opt in to Bun's JavaScriptCore engine-level code-generation lock (`--disallow-code-generation-from-strings` / `=strict`) across CLI builds, containers, AWS Lambda binaries, and `bunest start`:

```bash
# Standalone native executable with =strict baked in (+ --no-compile-autoload-bunfig)
bunest build --compile --bytecode --hardened

# AWS Lambda Linux arm64 bootstrap binary with =strict baked in
bunest build --preset aws-lambda --lambda-mode binary --arch arm64 --hardened

# Scale-to-zero Alpine Dockerfile with CMD ["bun", "--disallow-code-generation-from-strings=strict", "run", "server.js"]
bunest build --preset container --hardened

# Hardened process launch (standard on TS with preload.ts, strict on pre-built dist/*.js)
bunest start --hardened
bunest start dist/main.js --disallow-code-gen=strict
```

Or configure permanently in `bunest.json` (override anytime via `--no-hardened`):

```json
{
  "compilerOptions": {
    "hardened": true,
    "disallowCodeGenerationFromStrings": "strict"
  }
}
```

> [!TIP]
> Under `=strict`, Bun blocks `eval()`, `new Function()`, `node:vm`, dynamic `import("data:...")`, `blob:` Workers (`createInlineWorkerPool`), and runtime `Bun.plugin()` source transforms (`preload.ts`). Pre-bundled artifacts (`--compile`, `preset: "container"`, `dist/*.js`) already expand DI metadata and `@AutoModule` globs AOT at build time, so they run cleanly under `=strict` with zero runtime plugins.
