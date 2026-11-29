# Bunest ORM (`@bunest/orm`)

Bunest tích hợp sẵn một bộ công cụ ORM và lưu trữ SQL hợp nhất, không phụ thuộc thư viện ngoài, thuần Bun — **`@bunest/orm`** — kết hợp sự tiện lợi của entity/relation kiểu TypeORM, các repository khai báo biên dịch một lần kiểu Spring Data (`@Repository` + `CrudRepository`), giao dịch `SAVEPOINT` lồng nhau dựa trên `AsyncLocalStorage` (`@Transactional`), migration theo phiên bản (`OrmMigrationRunner`), các subpath của SQL Store Kit (`./store`, `./postgres`, `./mysql`, `./testing`), và hỗ trợ đa cơ sở dữ liệu trên các API gốc của Bun (`bun:sqlite`, `Bun.SQL`, `fetch()` và `Bun.connect()`).

```bash
bun add @bunest/orm
```

## Cơ sở dữ liệu được hỗ trợ (100% Bun Native APIs)

| `type` cơ sở dữ liệu | Giao vận thuần Bun | Khả năng chính |
| --- | --- | --- |
| `sqlite`, `bun-sqlite`, `better-sqlite3`, `sqljs`, `expo`, `capacitor` | `bun:sqlite` (`SqliteOrmDriver`) hoặc `Bun.SQL` (`useBunSql: true`) | Chế độ WAL, `PRAGMA foreign_keys`, ALS savepoint, khóa tx FIFO |
| `postgres`, `postgresql`, `aurora-postgres`, `cockroachdb` | **`Bun.SQL`** (`BunSqlOrmDriver`, `adapter: "postgres"`) | Pool gốc, TLS, `$1..$n`, `RETURNING *`, `JSONB`, `ILIKE`, `search_path` |
| `mysql`, `mysql2`, `aurora-mysql`, `mariadb` | **`Bun.SQL`** (`BunSqlOrmDriver`, `adapter: "mysql"` / `"mariadb"`) | Pool gốc, TLS, `AUTO_INCREMENT`, MariaDB `RETURNING *` |
| `libsql`, `turso` | **Bun `fetch()`** (`LibSqlOrmDriver`, Hrana HTTP v2 `/v2/pipeline`) | Xác thực Bearer, tham số/hàng Hrana định kiểu, giao dịch baton tương tác |
| `d1` | **Bun `fetch()`** (`D1OrmDriver`, D1 REST API) hoặc `d1Binding` | Cloudflare D1 ở edge và từ xa |
| `mongodb`, `mongo` | **Bun `Bun.connect()`** (`MongoOrmDriver`, TCP/TLS `OP_MSG` + BSON + SCRAM-SHA-256) hoặc kho lưu trữ nhúng cục bộ | `MongoRepository<Entity>`, `@ObjectIdColumn()`, aggregation pipeline |
| `mssql`, `oracle`, `sap`, `spanner` | Trình biên dịch SQL dialect đầy đủ + `OrmDriverRegistry` | DDL thuần chính xác, trích dẫn định danh, placeholder, phân trang và câu lệnh upsert |

## Bắt đầu nhanh (Entity, Quan hệ & `OrmRepository<T>`)

@@filename(users.module.ts)

```ts
import { Injectable, Module } from "@bunest/core";
import {
  Column,
  Embedded,
  Entity,
  InjectRepository,
  ManyToOne,
  OneToMany,
  OrmModule,
  PrimaryGeneratedColumn,
  Transactional,
  type OrmRepository,
} from "@bunest/orm";

export class Address {
  @Column()
  city: string;
}

@Entity("users")
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  email: string;

  @Embedded(() => Address)
  address?: Address;

  @OneToMany(() => Post, (post) => post.author, { cascade: true })
  posts: Post[];
}

@Entity("posts")
export class Post {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @ManyToOne(() => User, (user) => user.posts, { onDelete: "CASCADE" })
  author: User;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly users: OrmRepository<User>,
  ) {}

  @Transactional()
  createWithPosts(email: string, titles: string[]) {
    return this.users.save({
      email,
      posts: titles.map((title) => ({ title })),
    });
  }
}

@Module({
  imports: [
    OrmModule.forRoot({
      type: "sqlite",
      database: ":memory:",
      synchronize: true,
    }),
    OrmModule.forFeature([User, Post]),
  ],
  providers: [UsersService],
})
export class UsersModule {}
```

## Repository khai báo kiểu Spring Data (`@Repository` + `CrudRepository`)

Bên cạnh `OrmRepository<Entity>` (`@InjectRepository(Entity)`), `@bunest/orm` bao gồm một engine repository khai báo biên dịch một lần hoạt động trên tất cả các SQL dialect (`sqlite`, `postgres`, `mysql`, `mariadb`, `libsql`, `d1`). Khai báo các hàm finder suy diễn bằng `abstract` và các truy vấn SQL tham số hóa tùy chỉnh bằng **`@Query(sql, options?)`** trực tiếp dưới dạng property có định kiểu (không dùng `!:` và không cần thân hàm giả — `strictPropertyInitialization: false` được bật mặc định):

@@filename(user.repository.ts)

```ts
import {
  CrudRepository,
  Query,
  Repository,
} from "@bunest/orm";
import { User } from "./user.entity";

@Repository(User)
export abstract class UserRepository extends CrudRepository<User, number> {
  abstract findByEmail(email: string): Promise<User | null>;
  abstract existsByEmail(email: string): Promise<boolean>;

  @Query("SELECT * FROM users WHERE active = $1")
  public findByActiveSql: (active: boolean) => Promise<User[]>;

  @Query("SELECT * FROM users WHERE id = :id", { mode: "one" })
  public findOneByIdSql: (params: { id: number }) => Promise<User | null>;

  @Query("UPDATE users SET email = :email WHERE id = :id", {
    mode: "execute",
  })
  public updateEmail: (params: {
    id: number;
    email: string;
  }) => Promise<number>;
}
```

Truyền `OrmModule.forFeature([UserRepository])` (hoặc bật `autoRegisterRepositories: true` trên `OrmModule.forRoot()`) và tiêm trực tiếp `UserRepository` theo kiểu class (`constructor(private readonly users: UserRepository)`).

### Truy vấn SQL tùy chỉnh (`@Query`)

`@Query(sql, options?)` được biên dịch một lần lúc khởi động, tự động chuyển đổi placeholder sang đúng dialect đang dùng (`?` trên SQLite/MySQL/MariaDB/LibSQL/D1, `$1..$n` trên PostgreSQL/CockroachDB, `@p1..@pn` trên MSSQL) và gắn trực tiếp hàm thực thi đã biên dịch lên instance của repository.

- **Tham số theo vị trí & theo tên:** Dùng placeholder theo vị trí (`$1`, `$2`, hoặc `?`) với tham số truyền tuần tự (`repo.findByActiveSql(true)`), hoặc placeholder theo tên (`:id`, `:email`) với plain object hoặc DTO (`repo.findOneByIdSql({ id: 1 })`). Trình quét bỏ qua an toàn các chuỗi literal, comment SQL, ép kiểu PostgreSQL (`::text`, `::uuid`) và khối dollar-quoted (`$$...$$`).
- **Tùy chọn (`OrmQueryOptions`):** `{ mode?: OrmQueryReturnMode; single?: boolean; mapRows?: boolean }` — kết quả mặc định được hydrate thành instance `@Entity` (đặt `mapRows: false` để nhận object thô).
- **Kết hợp AOP:** Xếp chồng `@Transactional()` hoặc `@Span()` trực tiếp lên class repository hoặc trường `@Query`. Khi cần lắp ghép SQL động lúc chạy, `this.query()` và `this.execute()` trên `CrudRepository` vẫn luôn sẵn sàng.

| `mode` (`OrmQueryReturnMode`) | Giá trị trả về |
| --- | --- |
| `"auto"` _(mặc định)_ | Tự suy luận `"many"` cho `SELECT` (gồm `findBy*`), `"one"` cho `findOne*`/`findFirst*`/`getOne*`/`fetchOne*`/`selectOne*` hoặc `{ single: true }`, `"count"` cho `count*`, `"exists"` cho `exists*`, và `"execute"` (`affectedRows`) cho câu lệnh ghi không có `RETURNING`/`OUTPUT`/`THEN RETURN` |
| `"many"` | `TEntity[]` (hoặc mảng object thô khi `mapRows: false`) |
| `"one"` | `TEntity \| null` (dòng đầu tiên hoặc `null`) |
| `"scalar"` | Giá trị cột đầu tiên của dòng đầu tiên (hoặc `null`) |
| `"count"` | Số đếm dạng `number` trích xuất từ giá trị scalar đầu tiên |
| `"exists"` | `boolean` (`true` nếu có bản ghi / giá trị khác 0) |
| `"execute"` / `"changes"` | Số dòng bị ảnh hưởng (`number`) |
| `"runResult"` | Kết quả ghi thô từ driver (`{ affectedRows, insertId?, rows? }`) |
| `"void"` | `void` (thực thi câu lệnh và bỏ qua kết quả trả về) |

## Toán tử truy vấn suy diễn tùy chỉnh (`registerQueryOperator`)

Mở rộng bộ phân tích truy vấn suy diễn kiểu Spring Data với các toán tử đặc thù theo miền nghiệp vụ hoặc dialect thông qua `registerQueryOperator()`. Các toán tử nằm trên registry toàn cục đơn realm `globalThis[Symbol.for("bunest:orm:custom_query_operators")]`, vì vậy công cụ chẩn đoán `@bunest/cli`, xem trước SQL và gợi ý tự động hoàn thành trong VS Code đều tự động nhận diện các hậu tố tùy chỉnh:

@@filename(custom-operators.ts)

```ts
import { registerQueryOperator } from "@bunest/orm";

registerQueryOperator({
  suffix: "Matches",
  arity: 1,
  description: "Full-text match predicate",
  toSql: ({ quotedColumn, nextPlaceholder, args }) => ({
    sql: `${quotedColumn} LIKE ${nextPlaceholder()}`,
    params: [`%${String(args[0])}%`],
  }),
});

// Now usable in any @Repository with longest-suffix matching:
// abstract findAllByBioMatchesAndActiveIsTrue(term: string): Promise<User[]>;
```

Các hàm trợ giúp registry bổ sung: `unregisterQueryOperator(suffix)`, `getRegisteredQueryOperator(suffix)`, `listRegisteredQueryOperators()` và `clearRegisteredQueryOperators()`.

## Phạm vi Repository ngầm định (`@RepositoryScope`, `@SoftDelete`, `@TenantScoped`)

Gắn các bộ lọc truy vấn cắt ngang có thể tái sử dụng và bộ chặn ghi dữ liệu trực tiếp lên các class `@Repository`:

| Decorator | Mục đích |
| --- | --- |
| `@RepositoryScope<TEntity>({ name, where?, beforeSave?, onDeleteById? })` | Scope tùy chỉnh có thể lặp lại, chèn mệnh đề `WHERE` (đóng ngoặc an toàn với `OR`), biến đổi `beforeSave`, hoặc bộ chặn `deleteById` |
| `@SoftDelete({ column?, property?, name?, now? })` | Mặc định dùng `deleted_at` / `deletedAt` / `"softDelete"`: thêm `<col> IS NULL` vào các thao tác đọc/đếm/kiểm tra tồn tại/xóa, chuyển `deleteById(id)` thành `UPDATE` xóa mềm, và cung cấp `softDeleteById`, `restoreById` cùng `hardDeleteById` |
| `@TenantScoped({ column?, property?, name?, resolveTenant?, required? })` | Phân giải tenant từ `resolveTenant()`, `ClsService` hoặc `getCurrentRequestContext()`, cô lập thao tác đọc/xóa theo `tenant_id`, và tự động điền `tenantId` khi `save()`/`saveMany()` |

Bạn cũng có thể vô hiệu hóa scope động xuyên qua các ranh giới bất đồng bộ bằng `runWithIgnoredScopes(["softDelete"], () => repo.findAll())`.

## Phân trang tích hợp sẵn (`Page<T>` & `CursorPage<T>`)

- **Phân trang theo offset (`Pageable` → `Page<T>`):** Dùng `findPageBy*` (hoặc truyền tham số `Pageable` ở cuối cho `findAllBy*`/`findBy*`). Trả về `{ items, total, page, size, totalPages, hasNext, hasPrevious }` tuân thủ các scope đang hoạt động và tùy chọn `sort: [{ property, direction }]`.
- **Phân trang theo keyset cursor (`CursorPageable` → `CursorPage<T>`):** Dùng `findCursorBy*` (hoặc truyền tham số `CursorPageable` ở cuối). Biên dịch `WHERE <cursorCol> >/< <cursor> ORDER BY <cursorCol> <dir> LIMIT (limit + 1)` và trả về `{ items, nextCursor, hasMore, limit }`.
- Các hàm trợ giúp: `createPageable(...)`, `createCursorPageable(...)`, `isPageable(v)` và `isCursorPageable(v)`.

## Các mảnh Repository có thể kết hợp (`composeRepository`)

Trộn các phương thức và scope repository tái sử dụng vào bất kỳ `@Repository` nào mà không bị giới hạn đơn kế thừa bằng **`defineRepositoryFragment()`** và **`composeRepository()`** — cùng với các trait tích hợp sẵn **`withSoftDelete()`** và **`withCursorPagination()`**:

@@filename(invoice.repository.ts)

```ts
import {
  CrudRepository,
  Repository,
  composeRepository,
  defineRepositoryFragment,
  withCursorPagination,
  withSoftDelete,
} from "@bunest/orm";
import { Invoice } from "./invoice.entity";

const withTableStats = defineRepositoryFragment<{ countRaw(): Promise<number> }>({
  name: "tableStats",
  createMethods: (ctx) => ({
    async countRaw() {
      const res = await ctx.driver.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM ${ctx.tableRef}`,
      );
      return Number(res.rows[0]?.cnt ?? 0);
    },
  }),
});

@Repository(Invoice)
export abstract class InvoiceRepository extends composeRepository(
  CrudRepository<Invoice, number>,
  withSoftDelete<Invoice, number>(),
  withCursorPagination<Invoice>({ defaultLimit: 25 }),
  withTableStats,
) {
  abstract findAllByStatus(status: string): Promise<Invoice[]>;
}
// InvoiceRepository exposes: softDeleteById, restoreById, hardDeleteById,
// findCursorPage, countRaw, plus all CrudRepository & derived finder methods!
```

## Các Subpath Export

| Subpath | Mục đích |
| --- | --- |
| `@bunest/orm` | ORM cốt lõi (`OrmModule`, `DataSource`, `EntityManager`, `Repository`, `MongoRepository`, `CrudRepository`, `@Repository`, `@Query`, `@Transactional`, `OrmMigrationRunner`, các driver, query builder) |
| `@bunest/orm/plugin` | Plugin Bun nạp trước cho entity tham chiếu vòng an toàn với TDZ |
| `@bunest/orm/store` | Bộ công cụ SQL store nền tảng (`runStoreCli`, `SqlExecutor`, `SqlTransaction`, các bộ ép kiểu giá trị) |
| `@bunest/orm/postgres` | Trình chạy migration & helper dialect PostgreSQL trên `Bun.SQL` gốc |
| `@bunest/orm/mysql` | Trình chạy migration & helper dialect MySQL / MariaDB trên `Bun.SQL` gốc |
| `@bunest/orm/testing` | Các bộ kiểm thử hợp đồng (contract test harness) tái sử dụng cho SQL store |

Xem thêm: [SQLite (`bun:sqlite`)](/data/sqlite), [SQL (`Bun.SQL`)](/data/sql), và [Store Kit (`@bunest/orm/store`)](/data/store-kit).
