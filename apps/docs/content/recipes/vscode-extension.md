# VS Code Extension

The official **Bunest IDE Extension** (`apps/vscode-bunest`) brings Spring-Tools-grade developer experience to **VS Code**, **Cursor**, and **Antigravity IDE**.

## Installation

Download the latest `.vsix` package from GitHub Releases and install it via the CLI:

```bash
code --install-extension vscode-bunest-<version>.vsix
```

Or build and package it directly from the monorepo:

```bash
bun run --cwd apps/vscode-bunest package
```

## Key Features

### 1. Live typegen for repositories

As you edit a repository, the extension updates type suggestions in the editor.

### 2. SQL Syntax Highlighting & `@Query(...)` Tooling

Built-in TextMate SQL grammar injection (`inline.sql.bunest` delegating to VS Code's standard `source.sql`) brings authentic theme-accurate SQL highlighting directly inside TypeScript/TSX files:

- **Standard SQL theme colors**: Highlights `"..."`, `'...'`, and `` `...` `` (single-line and multiline, including `${...}` template expressions) inside `@Query(...)`, `this.query`/`this.queryOne`/`this.execute(...)`, and `dataSource`/`entityManager` raw SQL calls.
- **Bind placeholder highlighting**: Highlights `:param`, `$1`/`$2`, and `?` placeholders while safely ignoring PostgreSQL `::type` casts, SQL comments, and quoted string literals — and never falsely highlights HTTP `@Query("page")` or GraphQL `@Query(() => Book)`.
- **IntelliSense, diagnostics & SQL Runner**: For canonical `@Query(...)` property fields (no `!:` assertions), the extension provides entity table/column autocomplete, `:param` completions unpacked from object parameter types (`{ id: number; completed: boolean }`), inline SQL diagnostics (`BUNEST_SQL001`–`BUNEST_SQL004`), compiled dialect SQL + mode hover previews, and a **`▶ Run Query`** CodeLens to execute queries directly from the editor.

@@filename(todo.repository.ts)

```ts
import { CrudRepository, Query, Repository } from "@bunest/orm";
import { Todo } from "./todo.entity";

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

### 3. Declarative Repository Autocomplete & SQL Preview

Inside any `@Repository(Entity)` class extending `CrudRepository<Entity, ID>`:

- **Method name completion**: Suggests valid Spring Data-style derived finder segments (`findBy`, `findAllBy`, `countBy`, `existsBy`, `deleteBy`, `And`, `Or`, `OrderBy`, `Asc`, `Desc`, `Containing`, `Between`, `IsNull`, ...).
- **Inline SQL preview**: Hover over any derived finder method or `@Query(...)` property field to inspect the exact parameterized SQL statement and return mode that `@bunest/orm` will compile at bootstrap.

### 4. Route Explain & Quick Fixes

- Run **Bunest: Explain Route** (or click the CodeLens above a route handler) to inspect the route's owning module, execution pipeline, DI graph, and actionable quick fixes.
- For older code migrating off removed Lombok-style decorators, see [Migrating from class macros](/recipes/class-macros).

### 5. Static Diagnostics (`BUNEST*`)

Catches common mistakes right inside the editor before you even run `bun test`:

- `import type` accidentally used on a DI class, DTO, or ORM entity (which breaks `emitDecoratorMetadata`).
- Missing `@Injectable()` or unregistered providers in `@Module()`.
- Invalid derived finder property names or mismatched `@Query(...)` SQL tables, columns, and bind parameters in `@Repository()`.

### 6. Interactive DI Graph & HTTP Studio

- **DI & Module Graph**: Open **Bunest: Show Dependency Graph** to visually explore module imports, exports, providers, and scopes.
- **HTTP Studio & Save as Test**: Click the CodeLens **Run Request** link directly above `@Get`, `@Post`, `@Put`, `@Patch`, or `@Delete` handlers to fire a live request against your local dev server, inspect the JSON response inline, and save it as a sanitized regression test.
