# SQL (`Bun.SQL` qua `@bunest/orm`)

**`@bunest/orm`** bao bọc driver đa dialect thuần Bun **`Bun.SQL`** (`BunSqlOrmDriver` — PostgreSQL, CockroachDB, MySQL, MariaDB và SQLite) cùng các driver SQL HTTP ở edge (`LibSqlOrmDriver` cho Turso/LibSQL và `D1OrmDriver` cho Cloudflare D1) và `ReplicatedOrmDriver` (định tuyến master/read-replica) với connection pooling qua DI, giao dịch `AsyncLocalStorage` (`@Transactional`), migration theo phiên bản (`OrmMigrationRunner`), và các repository khai báo nhận biết dialect được biên dịch một lần (`@Repository` + `CrudRepository`).

## Cài đặt

```bash
bun add @bunest/orm
```

## Thiết lập Module

Cấu hình `OrmModule.forRoot()` (hoặc `OrmModule.forRootAsync()`) với loại cơ sở dữ liệu và URL kết nối hoặc thông tin xác thực:

@@filename(app.module.ts)

```ts
import { Module } from "@bunest/core";
import { OrmModule } from "@bunest/orm";
import { OrderRepository } from "./order.repository";

@Module({
  imports: [
    OrmModule.forRoot({
      type: "postgres", // "postgres" | "cockroachdb" | "mysql" | "mariadb" | "sqlite" | "libsql" | "d1"
      url: process.env.DATABASE_URL!,
      autoMigrate: true,
    }),
    OrmModule.forFeature([OrderRepository]),
  ],
})
export class AppModule {}
```

## Repository khai báo nhận biết Dialect

`@Repository` + `CrudRepository` tự động sinh placeholder và trích dẫn định danh đúng theo dialect (`$1` / `"id"` / `RETURNING *` trên PostgreSQL; `?` / `` `id` `` trên MySQL/MariaDB; `?` / `"id"` trên SQLite/LibSQL/D1). Dùng **`@Query(sql, options?)`** trên các property có định kiểu (không dùng `!:` và không cần thân hàm giả) cho truy vấn SQL tham số hóa tùy chỉnh:

@@filename(order.repository.ts)

```ts
import {
  Column,
  CrudRepository,
  Entity,
  PrimaryGeneratedColumn,
  Query,
  Repository,
} from "@bunest/orm";

@Entity("orders")
export class Order {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  customerId: string;

  @Column()
  status: string;

  @Column({ type: "integer" })
  totalCents: number;
}

@Repository(Order)
export abstract class OrderRepository extends CrudRepository<Order, number> {
  abstract findAllByCustomerIdOrderByIdDesc(customerId: string): Promise<Order[]>;
  abstract countByStatus(status: string): Promise<number>;

  @Query("SELECT * FROM orders WHERE status = $1")
  public findByStatusSql: (status: string) => Promise<Order[]>;

  @Query("SELECT * FROM orders WHERE id = :id", { mode: "one" })
  public findOneByIdSql: (params: { id: number }) => Promise<Order | null>;

  @Query("UPDATE orders SET status = :status WHERE id = :id", {
    mode: "execute",
  })
  public updateStatus: (params: {
    id: number;
    status: string;
  }) => Promise<number>;
}
```

> info **Các chế độ trả về của `@Query`** `@Query(sql, options?)` hỗ trợ cả tham số vị trí (`$1`, `?`) lẫn tham số theo tên (`:param`) trên mọi dialect (tự bỏ qua chuỗi literal, comment và ép kiểu PostgreSQL `::cast`) với các mode `"auto" | "many" | "one" | "scalar" | "count" | "exists" | "execute" | "changes" | "runResult" | "void"` cùng tùy chọn `mapRows: false`. Xem bảng chế độ đầy đủ tại [Bunest ORM](/data/orm-adapters).

## Giao dịch khai báo `@Transactional()`

`@Transactional()` lan truyền giao dịch đang hoạt động và các `SAVEPOINT` lồng nhau xuyên suốt các service được tiêm, `Repository<Entity>` và proxy `CrudRepository` thông qua `AsyncLocalStorage`:

@@filename(checkout.service.ts)

```ts
import { Injectable } from "@bunest/core";
import { Transactional } from "@bunest/orm";
import { OrderRepository } from "./order.repository";

@Injectable()
export class CheckoutService {
  constructor(private readonly orders: OrderRepository) {}

  @Transactional()
  async markPaid(orderId: number) {
    return this.orders.updateStatus({ id: orderId, status: "paid" });
  }
}
```
