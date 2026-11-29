# Bunest VS Code Extension (`vscode-bunest`)

First-class IDE experience for the **Bunest** framework on VS Code, Cursor, and Antigravity IDE.

## Clean Architecture: Single-Source `@bunest/cli` Engine + Zero-Save Live IDE Typegen

- **`@bunest/cli`** is the single source of truth for **AST analysis, typegen, diagnostics, and codemods**:
  - `bunest dev` / `bunest typegen` — generates `.bunest/types/bunest.d.ts` in terminal/CI.
  - `bunest check [--fix] [--format json]` — runs all 19 static diagnostics in terminal or CI.
  - `bunest generate repository <Entity> [--dialect sqlite|postgres|mysql]` — generates `@bunest/orm` `CrudRepository` from `@Entity()`.
  - `bunest delombok <fileOrClass>` — expands Class Macro decorators into explicit TypeScript.
  - `bunest codemod <derived-to-query|collapse-logger|sync-di|add-provider> <file>` — surgical `magic-string` codemods.
- **`vscode-bunest`** reuses the exact `@bunest/cli` AST & emitter engine in-memory for **zero-save live DX**:
  - **Live Zero-Save Typegen (`bunest.typegen.live`)**: Continuously updates `.bunest/types/bunest.d.ts` from unsaved `.ts`/`.tsx`/`.env*` editor buffers (~120ms debounce) with syntax validation so autocomplete & types update as you type — no `Cmd+S` required (and reverts cleanly if you close without saving).
  - **Standard SQL Syntax Highlighting (`@Query(...)` & Raw SQL Calls)**: TextMate injection grammar (`inline.sql.bunest` -> `source.sql`) renders theme-accurate SQL syntax inside TypeScript/TSX double-quoted, single-quoted, and multiline template strings for `@Query(...)`, `this.query(...)`, `this.queryOne(...)`, `this.execute(...)`, and `dataSource.query(...)` — highlighting `:named`, `$1`, and `?` bind parameters (while ignoring PostgreSQL `::type` casts, HTTP `@Query("page")`, and GraphQL `@Query(() => Book)`).
  - **Declarative Repository & `@Query(...)` IntelliSense**: Chained derived query autocomplete, canonical property-field `@Query(...)` IntelliSense (table/column completions + `:param` completions from object parameter types), inline SQL diagnostics, multi-dialect SQL Hover/CodeLens (`▶ Run Query`), inline SQL Runner, and `Cmd+Click` method segment → Entity `@Column`.
  - **Class Macros IDE UX**: Hover generated members tables, undoable `WorkspaceEdit` Collapse/Sync refactors.
  - **Cross-Jump Navigation**: Events, RPC, Mongoose Models, Config/`.env` (with automatic `[REDACTED]` secret masking), CQRS, DI Tokens, `@Delegate`.
  - **19 Live Diagnostics + Quick Fixes**, **Inline HTTP Request Runner**, **4 Sidebar Explorers**, and **Interactive DI Module Graph Webview**.
