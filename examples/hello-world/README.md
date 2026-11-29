# Hello World (`hello-world`)

Minimal NestJS-style Bunest HTTP application running natively on `Bun.serve()`:

- **Core DI & Routing**: `AppModule`, `AppController`, and `AppService`
- **Endpoints**:
  - `GET /` (optional `?name=Ada`) — returns `{ message, runtime }`
  - `GET /health` — returns `{ "status": "ok" }`
- **Graceful Shutdown**: `app.enableShutdownHooks()` configured in `src/main.ts`
- **Testing**: `Test.createTestingModule()` + `mod.createTestClient(app)` in `test/app.spec.ts`

## Run

```bash
bun run --cwd examples/hello-world dev
bun run --cwd examples/hello-world start
bun run --cwd examples/hello-world test
bun run --cwd examples/hello-world typecheck
```
