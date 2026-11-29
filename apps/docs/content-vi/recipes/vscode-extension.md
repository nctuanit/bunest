# VS Code Extension

**Bunest IDE Extension** chính thức (`apps/vscode-bunest`) mang trải nghiệm phát triển tương đương Spring Tools lên **VS Code**, **Cursor** và **Antigravity IDE**.

## Cài đặt

Tải bản `.vsix` mới nhất từ GitHub Releases và cài đặt qua CLI:

```bash
code --install-extension vscode-bunest-<version>.vsix
```

Hoặc tự build và đóng gói từ monorepo:

```bash
bun run --cwd apps/vscode-bunest package
```

## Các tính năng chính

### 1. Typegen trực tiếp cho repository

Khi bạn khai báo finder trong repository, extension cập nhật gợi ý kiểu ngay trong editor.

### 2. Tô sáng cú pháp SQL & Hỗ trợ `@Query(...)`

Grammar injection TextMate tích hợp sẵn (`inline.sql.bunest` ủy quyền cho `source.sql` chuẩn của VS Code) mang màu sắc cú pháp SQL chuẩn theo theme ngay trong tệp TypeScript/TSX:

- **Màu sắc SQL chuẩn theo theme**: Tự động tô sáng chuỗi `"..."`, `'...'` và `` `...` `` (một dòng lẫn nhiều dòng, bao gồm biểu thức `${...}`) bên trong `@Query(...)`, `this.query`/`this.queryOne`/`this.execute(...)` và các lời gọi SQL thô trên `dataSource`/`entityManager`.
- **Tô sáng tham số bind**: Tô sáng riêng các placeholder `:param`, `$1`/`$2` và `?` trong khi bỏ qua an toàn ép kiểu `::type` của PostgreSQL, comment SQL và chuỗi literal — đồng thời không bao giờ tô nhầm HTTP `@Query("page")` hay GraphQL `@Query(() => Book)`.
- **IntelliSense, chẩn đoán & SQL Runner**: Với cú pháp chuẩn property-field `@Query(...)` (không dùng `!:`), extension hỗ trợ gợi ý bảng/cột từ `@Entity()`, gợi ý `:param` trích xuất trực tiếp từ kiểu tham số object (`{ id: number; completed: boolean }`), chẩn đoán SQL trực tiếp (`BUNEST_SQL001`–`BUNEST_SQL004`), hover xem trước SQL theo dialect + mode, và CodeLens **`▶ Run Query`** để chạy truy vấn ngay trong editor.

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

### 3. Autocomplete & Xem trước SQL cho Declarative Repository

Bên trong mọi class `@Repository(Entity)` kế thừa `CrudRepository<Entity, ID>`:

- **Gợi ý tên method**: Tự động gợi ý các từ khóa derived finder kiểu Spring Data (`findBy`, `findAllBy`, `countBy`, `existsBy`, `deleteBy`, `And`, `Or`, `OrderBy`, `Asc`, `Desc`, `Containing`, `Between`, `IsNull`, ...).
- **Xem trước SQL trực tiếp**: Di chuột lên tên derived finder hoặc trường `@Query(...)` để xem câu lệnh SQL đã parameterize và chế độ trả về mà `@bunest/orm` sẽ biên dịch lúc khởi động.

### 4. Giải thích Route (Route Explain) & Quick Fixes

- Chạy **Bunest: Explain Route** (hoặc nhấn CodeLens ngay phía trên handler) để xem module sở hữu, pipeline thực thi, đồ thị DI và các gợi ý sửa lỗi nhanh.
- Với mã cũ cần chuyển đổi khỏi các decorator kiểu Lombok đã gỡ bỏ, xem [hướng dẫn chuyển đổi](/recipes/class-macros).

### 5. Chẩn đoán tĩnh (`BUNEST*`)

Phát hiện lỗi phổ biến ngay trong trình soạn thảo trước cả khi chạy `bun test`:

- Vô tình dùng `import type` cho DI class, DTO hoặc ORM entity (làm hỏng `emitDecoratorMetadata`).
- Thiếu `@Injectable()` hoặc quên đăng ký provider trong `@Module()`.
- Tên thuộc tính không tồn tại trong derived finder hoặc lệch tên bảng, cột và tham số bind trong `@Query(...)` của `@Repository()`.

### 6. Đồ thị DI tương tác & HTTP Studio

- **DI & Module Graph**: Mở **Bunest: Show Dependency Graph** để quan sát trực quan quan hệ `imports`, `exports`, providers và scopes.
- **HTTP Studio & Save as Test**: Nhấn CodeLens **Run Request** ngay phía trên các handler `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete` để gửi request thử nghiệm tới dev server, xem phản hồi JSON trực tiếp và lưu thành bài test hồi quy đã lọc dữ liệu nhạy cảm.
