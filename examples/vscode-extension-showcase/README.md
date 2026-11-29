# Bunest VS Code Extension & Customizable Magic Showcase (`vscode-bunest`)

Open this directory directly in **VS Code / Antigravity IDE** (`File -> Open Folder... -> examples/vscode-extension-showcase`) to explore all features of `bunest.vscode-bunest` and Bunest's **Customizable Magic Architecture (ADR-018)**.

## Quick 2-Minute Walkthrough

1. **Activity Bar & Status Bar**:
   - Click the **Bunest** icon in the Activity Bar to inspect all 4 panels: **Routes** (`/users`, `/orders`), **Data & Repositories**, **Events & RPC**, and **Modules & DI**.
   - Click the Bunest status bar item in the bottom-right corner to regenerate `.bunest/types/bunest.d.ts` from `bunest.config.ts`.
2. **`bunest.config.ts` — Custom ORM Operator & Architecture Rule** (`bunest.config.ts`, `src/magic/orm-operators.ts`):
   - Open `bunest.config.ts` to inspect `defineBunestConfig(...)` registering the custom ORM operator `iContainsOperator` (`IContains`) and architecture diagnostic rule `noRepositoryInControllerRule`.
3. **Declarative Repository IntelliSense + Custom Operators / Scopes / Pagination** (`src/users/user.repository.ts`, `src/orders/order.repository.ts`):
   - **Derived-query autocomplete**: Add `abstract findAllBy` inside `OrderRepository` and type `OrderCode` to see both the custom **`IContains`** operator and `findPageBy` / `findCursorBy`.
   - **Live SQL Highlighting, Hover & CodeLens**: Open `order.repository.ts` to inspect SQL highlighting inside `@Query(...)` (`findSummaryByOrderCode`, `updateStatusByOrderCodeSql`), hover `findPageByStatus` (`Page<T>`), `countByStatus` / `countAllByStatusIncludingDeleted` (`runWithIgnoredScopes(["softDelete"], ...)`), and `findAllByOrderCodeIContains` (`IContains` + `@SoftDelete()`) for multi-dialect SQL previews, or trigger **`Convert to @Query`**.
   - **Go-to-Definition on `@Column`**: `Cmd+Click` / `Ctrl+Click` a field segment in a derived query method name to jump directly to the corresponding entity column.
4. **Generate CrudRepository from `@Entity()`** (`src/orders/coupon.entity.ts`):
   - Open `src/orders/coupon.entity.ts` and click the **`Generate CrudRepository for CouponEntity`** CodeLens to scaffold `coupon.repository.ts` with finders inferred from `@Unique()` / `@Index()`.
5. **Entities, Value Objects & Utilities** (`src/users/user.entity.ts`, `src/users/money.vo.ts`, `src/common/slugify.util.ts`):
   - Inspect `UserEntity` (`@Entity("users")`, `@PrimaryGeneratedColumn()`, `@Column()`, `@Unique()`, `@Index()` from `@bunest/orm`), the immutable value object `Money` (`withAmount()`, `toString()`), and `slugifyText`.
6. **Service-Layer AOP Pipeline & Cache Providers** (`src/magic/aop-pipeline.ts`, `src/magic/showcase-cache-store.ts`):
   - Inspect `@AuditedOperation()` (`defineAspectPipeline` + `AspectPhase.OBSERVABILITY` / `AspectPhase.AUDIT`) along with `ShowcaseAspectTrace`, `ShowcaseObservabilityAspect`, and `ShowcaseAuditAspect` applied to `UsersService.findAll()` and `OrdersService.listByStatus()`.
   - Inspect the abstract token `ShowcaseCacheStore` (`src/magic/showcase-cache-store.ts`), `InMemoryShowcaseCacheStore` (`src/magic/in-memory-showcase-cache.store.ts`), and `DevShowcaseBanner` (`src/magic/dev-showcase-banner.ts`).
7. **Cross-Jump & Secret Redaction** (`src/users/users.service.ts`, `src/users/users.events.ts`):
   - Hover `"JWT_SECRET"` in `config.get("JWT_SECRET")` to see **`[REDACTED]`**; hover `"PORT"` to see **`3100`**.
   - `Cmd+Click` / `Ctrl+Click` `"user.created"` to jump straight to `@OnEvent("user.created")` in `src/users/users.events.ts`.
   - Inspect `UsersEventsListener` using `AuditPrinter` (`this.printer.formatAuditLine(...)`) to record audit history.
8. **Static Diagnostics CLI (`bun run check:bunest`)**:
   - Run `bun run check:bunest` to validate architecture rules (`noRepositoryInControllerRule`) and Bunest static diagnostics across the project.
9. **Inline HTTP Request Runner & Interactive DI Graph**:
   - Start the server with `bun run dev` (port `3100`).
   - Open `src/users/users.controller.ts` or `src/orders/orders.controller.ts` and trigger the inline **`Send GET /users`** / **`Send GET /orders`** CodeLens.
   - Open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and run **`Bunest: Open Interactive DI Module Graph`**.
10. **Test Runner CodeLens** (`test/showcase.spec.ts`):
    - Open `test/showcase.spec.ts` and click **`Run bun test`** (or run `bun test`).

## Run

```bash
bun run --cwd examples/vscode-extension-showcase typegen
bun run --cwd examples/vscode-extension-showcase typecheck
bun run --cwd examples/vscode-extension-showcase test
bun run --cwd examples/vscode-extension-showcase dev
```
