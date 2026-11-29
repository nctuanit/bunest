# Bunest VS Code Extension & Customizable Magic Showcase (`vscode-bunest`)

Mở riêng thư mục này trong **Antigravity IDE / VS Code** (`File -> Open Folder... -> examples/vscode-extension-showcase`) để trải nghiệm toàn bộ tính năng của `bunest.vscode-bunest` và **Customizable Magic Architecture (ADR-018)**.

## Checklist test nhanh trong 2 phút

1. **Activity Bar & Status Bar**:
   - Bấm icon **Bunest** bên trái → kiểm tra đủ 4 panel: **Routes** (`/users`, `/orders`), **Data & Repositories**, **Events & RPC**, **Modules & DI**.
   - Xem góc dưới bên phải: bấm thanh trạng thái Bunest để regen `.bunest/types/bunest.d.ts` theo `bunest.config.ts`.
2. **`bunest.config.ts` — Custom ORM Operator & Architecture Rule** (`bunest.config.ts`, `src/magic/orm-operators.ts`):
   - Mở `bunest.config.ts` → xem cấu hình `defineBunestConfig(...)` với custom ORM operator `iContainsOperator` (`IContains`) và architecture rule `noRepositoryInControllerRule`.
3. **Declarative Repository IntelliSense + Custom Operators / Scopes / Pagination** (`src/users/user.repository.ts`, `src/orders/order.repository.ts`):
   - **Autocomplete chuỗi**: Thêm dòng `abstract findAllBy` bên trong `OrderRepository` → gõ `OrderCode` → thấy cả operator tùy chỉnh **`IContains`** lẫn `findPageBy` / `findCursorBy`.
   - **Live SQL Highlighting, Hover & CodeLens**: Mở `order.repository.ts` để xem SQL syntax highlighting chuẩn trong `@Query(...)` (`findSummaryByOrderCode`, `updateStatusByOrderCodeSql`), di chuột lên `findPageByStatus` (`Page<T>`), `countByStatus` / `countAllByStatusIncludingDeleted` (`runWithIgnoredScopes(["softDelete"], ...)`), và `findAllByOrderCodeIContains` (`IContains` + `@SoftDelete()`) để xem SQL đa dialect; bấm **`Convert to @Query`** để chuyển sang `@Query(...)` bằng `TextEditor`.
   - **Cmd+Click nhảy tới Entity `@Column`**: Giữ `Cmd` + click vào tên field trong method derived query → nhảy thẳng tới cột tương ứng trong entity.
4. **Generate CrudRepository từ `@Entity()`** (`src/orders/coupon.entity.ts`):
   - Mở `src/orders/coupon.entity.ts` → bấm CodeLens **`✨ Generate CrudRepository for CouponEntity`** → tự tạo file `coupon.repository.ts` có sẵn finder theo `@Unique()` / `@Index()`.
5. **Entities & Value Objects** (`src/users/user.entity.ts`, `src/users/money.vo.ts`):
   - Xem `UserEntity` (`@Entity("users")`, `@PrimaryGeneratedColumn()`, `@Column()`, `@Unique()`, `@Index()`) và immutable value object `Money` (`withAmount()`, `toString()`).
6. **Service-Layer AOP Pipeline & Cache Providers** (`src/magic/aop-pipeline.ts`, `src/magic/showcase-cache-store.ts`):
   - Xem `@AuditedOperation()` (`defineAspectPipeline` + `AspectPhase.OBSERVABILITY` / `AspectPhase.AUDIT`) cùng `ShowcaseAspectTrace`, `ShowcaseObservabilityAspect`, `ShowcaseAuditAspect` trên `UsersService.findAll()` và `OrdersService.listByStatus()`.
   - Xem abstract token `ShowcaseCacheStore` (`src/magic/showcase-cache-store.ts`), `InMemoryShowcaseCacheStore` (`src/magic/in-memory-showcase-cache.store.ts`), và `DevShowcaseBanner` (`src/magic/dev-showcase-banner.ts`).
7. **Cross-Jump & Secret Redaction** (`src/users/users.service.ts`, `src/users/users.events.ts`):
   - Hover vào `"JWT_SECRET"` trong `config.get("JWT_SECRET")` → hiển thị **`[REDACTED]`**; hover vào `"PORT"` → hiển thị **`3100`**.
   - `Cmd+Click` vào `"user.created"` → nhảy thẳng sang `@OnEvent("user.created")` trong `src/users/users.events.ts`.
   - Xem `UsersEventsListener` sử dụng `AuditPrinter` (`this.printer.formatAuditLine(...)`) để ghi nhận sự kiện audit.
8. **Static Diagnostics CLI (`bun run check`)**:
   - Chạy `bun run check` để kiểm tra kiến trúc (`noRepositoryInControllerRule`) và các static diagnostics của Bunest trên toàn dự án.
9. **Inline HTTP Request Runner & Interactive DI Graph**:
   - Chạy server: `bun run dev` (cổng `3100`).
   - Mở `src/users/users.controller.ts` hoặc `src/orders/orders.controller.ts` → bấm CodeLens **`▶ Send GET /users`** / **`▶ Send GET /orders`**.
   - Nhấn `Cmd + Shift + P` → **`Bunest: Open Interactive DI Module Graph`**.
10. **Test Runner CodeLens** (`test/showcase.spec.ts`):
    - Mở `test/showcase.spec.ts` → bấm **`▶ Run bun test`** (hoặc chạy `bun test`).
