# AGENTS.md — @bunest/example-starter

Instructions for AI coding agents working in this Bunest starter app (Bun-native, NestJS-style).

## Verify after every change

```bash
bun run typecheck       # bun check (0 errors)
bun run check:bunest    # static Bunest diagnostics
bun test                # E2E tests (in-memory SQLite)
```

## Rules

- Runtime is **Bun >= 1.4.5** only. Never import `node:*`, Express, Fastify, RxJS, or `reflect-metadata`.
- Import framework APIs from `@bunest/*` only (`@bunest/core`, `@bunest/orm`, `@bunest/validation`, `@bunest/testing`).
- **One class per file** under `src/`.
- **Never use `!:` (definite assignment assertion)** on class properties — `"strictPropertyInitialization": false` is enabled.
- **Value-import** DI classes, DTOs, and entities; use `import type` only for interfaces and type aliases.
- **Unified `@Controller` & route decorators**: prefer inline options (`tag`, `summary`, `status`, `responses`) over stacked decorators.
- **Single-decorator DTOs & entities**: prefer `@Prop(...)` (`@bunest/validation`) on DTOs and `@Column({ ... })` (`@bunest/orm`) on entities.
- **Canonical `@Query(...)` syntax**: declare custom SQL queries on `@Repository(...)` abstract classes as decorated property fields (no dummy bodies, no `!:`).

## Layout

- `src/main.ts` — HTTP server bootstrap with `enableShutdownHooks()`
- `src/app.config.ts` — shared `configureStarterApp(app)` (used by `main.ts` and E2E tests)
- `src/app.module.ts` — root module wiring `OrmModule.forRoot(...)` and feature modules
- `src/database/seed.service.ts` — idempotent `OnApplicationBootstrap` catalog seeding
- `src/<feature>/` — feature folders (`<feature>.module.ts`, `<feature>.controller.ts`, `<feature>.service.ts`, `<entity>.entity.ts`, `<entity>.repository.ts`, `dto/`)
- `test/starter.e2e.spec.ts` — E2E suite using `Test.createTestingModule` + `mod.createTestClient(app)`
