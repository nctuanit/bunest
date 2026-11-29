# AGENTS.md — Bunest framework repository

Instructions for AI coding agents (Antigravity, Claude Code, Cursor, Codex, …) working **on the Bunest framework itself**.
For apps built *with* Bunest, `bunest new` scaffolds a separate app-level `AGENTS.md`.

## Repository map

- `packages/*` — 19 publishable `@bunest/*` packages (source in `src/`, tests in `test/`). Public API = `package.json#exports`.
- `tests/` — cross-package specs (`nestjs-conformance/`, security fuzz, concurrency/leak, API parity).
- `examples/`, `apps/playground` — runnable reference apps. `apps/vscode-bunest` — VS Code extension.
- `docs/` — guides and ADRs (`docs/adr/`). ADRs are binding contracts; read the relevant one before changing architecture.
- `scripts/` — release gates (`verify-release.ts`), type audits, AI docs generator (`ai-docs.ts`).

## Hard rules (enforced by `bun run verify:release`)

1. **Zero external runtime deps** in every package (`ADR-017`). Use Bun APIs (`Bun.serve`, `Bun.SQL`, `Bun.RedisClient`, `Bun.password`, `Bun.CryptoHasher`, …).
2. **No `node:*` imports** anywhere except the two quarantined adapters in `packages/core/src/common/runtime/`. No `setImmediate`.
3. **No circular runtime imports**, and the cross-package dependency graph must stay a DAG.
4. **Legacy decorators** (`experimentalDecorators` + `emitDecoratorMetadata`), `verbatimModuleSyntax: true`:
   value-import DI classes/DTOs/entities, `import type` only for interfaces/type aliases.
5. **No `!:` (definite assignment assertion) on class properties**: `"strictPropertyInitialization": false` is enabled
   across this repository and all scaffolded apps. Never write `id!: number;` or `title!: string;` on entities, DTOs,
   repositories, GraphQL types, or any other class — always declare properties cleanly as `id: number;`,
   `title: string;`, `findByCompletedSql: (completed: boolean) => Promise<Todo[]>;`.
6. **No RxJS**: interceptors return `Promise<T>`.
7. **Strict type safety — minimize `any` and `unknown`** (enforced by `bun run type:gate`):
   - Never introduce new `any`, `as any`, `Record<..., any>`, `as unknown as T` double-casts, or avoidable `unknown` in `packages/*/src`.
   - Prefer concrete interfaces, discriminated unions, constrained generics, `JsonValue`/`JsonObject` (from `@bunest/core`), `object`, or `(...args: never[]) => ...` over `any` / `Record<string, unknown>`.
   - Pragmatic technical exemptions excluded from the ratchet: `catch (err: unknown)`, type-guard/assertion input params `(value: unknown): value is T`, constructor contravariance (`new (...args: any[]) => T`), and conditional `extends ... infer` type checks.
   - Whenever you reduce `any`/`unknown`/double-cast counts in a package, run `bun run type:gate --update` to lock in the lower budget.

## Conventions

- **Minimalist unified `@Controller` & route decorators (`@bunest/core`)**: prefer passing inline options on
  `@Controller(prefix, options)` and `@Get`/`@Post`/`@Put`/`@Patch`/`@Delete`/`@Sse`/`@RequestMapping` instead of
  stacking `@ApiTags`, `@ApiOperation`, `@HttpCode`, `@Header`, `@ApiBearerAuth`, `@ApiResponse`, or `@UseGuards`
  (all NestJS-style stacked decorators remain 100% supported for compatibility and take precedence when explicitly stacked):

  ```ts
  @Controller("/todos", { tag: "todos" })
  export class TodosController {
    @Get({ summary: "List all todos" })
    list(): Promise<Todo[]> { ... }

    @Get(":id", { summary: "Get a todo by ID", responses: { 404: "Todo not found" } })
    getOne(@Param("id", ParseIntPipe) id: number): Promise<Todo> { ... }

    @Post({ summary: "Create a new todo" })
    create(@Body() dto: Todo): Promise<Todo> { ... }

    @Delete(":id", { summary: "Delete a todo", status: HttpStatus.NO_CONTENT })
    remove(@Param("id", ParseIntPipe) id: number): Promise<void> { ... }
  }
  ```

  Supported inline options (bridged to `@bunest/swagger` with zero runtime coupling):
  - `ControllerOptions`: `path`, `host`, `scope`, `version`, `durable`, `tag`, `tags`, `apiExclude`, `bearerAuth`, `security`, `guards`, `pipes`, `interceptors`, `filters`.
  - `RouteDecoratorOptions`: `path`, `status`, `httpCode`, `headers`, `redirect`, `render`, `version`, `guards`, `pipes`, `interceptors`, `filters`, `summary`, `description`, `operationId`, `deprecated`, `tag`, `tags`, `apiExclude`, `bearerAuth`, `security`, `responses`.

- **Single-decorator DTO & entity fields (`@Prop` / `@Column`)**: avoid stacking `@ApiPropertyOptional` +
  `@IsOptional` + `@IsString` + `@MinLength` when a single decorator covers validation, opt-in transform, and OpenAPI:
  - DTOs (`@bunest/validation`): use `@Prop({ optional: true, minLength: 2, example: "Ship Bunest" })` (infers primitive type from `design:type`, supports `coerce: true`, and feeds `@bunest/swagger` automatically).
  - Entities (`@bunest/orm`): use `@Column({ type: "text", minLength: 1, description: "Todo title", example: "..." })` (feeds ORM DDL, validation, and OpenAPI automatically).

- **Canonical `@Query(...)` repository pattern (`@bunest/orm`)**: declare custom SQL queries on `@Repository(...)`
  abstract classes as decorated property fields (no `!:` assertions, no dummy method bodies):

  ```ts
  @Span({ kind: "CLIENT" })
  @Repository(Todo)
  export abstract class TodoRepository extends CrudRepository<Todo, number> {
    abstract findAllByCompleted(completed: boolean): Promise<Todo[]>;

    @Query("SELECT * FROM todos WHERE completed = $1")
    public findByCompletedSql: (completed: boolean) => Promise<Todo[]>;

    @Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })
    public findOneByIdSql: (params: { id: number }) => Promise<Todo | null>;

    @Query("UPDATE todos SET completed = :completed WHERE id = :id", {
      mode: "execute",
    })
    public markCompletedSql: (params: {
      id: number;
      completed: boolean;
    }) => Promise<number>;
  }
  ```

- **NestJS conformance (`tests/nestjs-conformance/`)**: never add `.skip`, never weaken or delete an upstream
  assertion. To un-skip a `// BUNEST_BUG:` test, fix `packages/*/src`, remove the `.skip` and the comment, then run
  `bun run conformance:gate --update`. If a test truly conflicts with an ADR, stop and ask (do not adapt silently).

- Bootstrap/routing errors must carry a stable `BUNEST_E*` code. Add new codes to
  `packages/core/src/errors/error-catalog.ts` (with ordered `fixes`), then run `bun run ai:docs`.
- Generated files — never edit by hand: `docs/errors.md`, `llms.txt`, `llms-full.txt` (`bun run ai:docs`).
- New public exports go through the package `src/index.ts` (or subpath index) and need a test.
- Keep error messages actionable: say what failed, where (module/class/param), and how to fix.

## Verification loop (run before declaring a task done)

```bash
bun run typecheck                                  # bun check, must be 0 errors
bun run type:gate                                  # any / avoidable unknown / double-cast never increase
bun test <path-or-filter>                          # targeted tests first, then the full suite
bun run ai:docs --check                            # generated AI docs are fresh
bun run conformance:gate                           # conformance skips never increase, 0 fail
bun run build && bun run verify:release            # before release-affecting changes
```

App-style one-shot check (compact output for agents):

```bash
bun packages/cli/src/cli.ts verify <test-filter> --reporter=agent
```

## Where to look

| Task | Start here |
| --- | --- |
| DI / module graph | `packages/core/src/di/di-container.ts`, `packages/core/src/module/module-scanner.ts` |
| HTTP pipeline / routing | `packages/core/src/http/` |
| Validation | `packages/validation/src/` |
| ORM / repositories | `packages/orm/src/declarative-repository.ts`, `packages/orm/src/driver/` |
| CLI commands | `packages/cli/src/runner.ts`, `packages/cli/src/commands/` |
| Static diagnostics (`BUNEST*`) | `packages/cli/src/analyzer/diagnostics.ts` |
