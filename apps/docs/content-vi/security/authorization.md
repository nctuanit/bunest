# Phân quyền (Authorization)

**`@bunest/security/authz`** cung cấp cơ chế phân quyền khai báo dựa trên policy với các class `@Policy()`, thực thi trên route bằng `@Can()` và `@Can.Anyone()`, kiểm tra mệnh lệnh qua `AuthorizationService`, và các sự kiện kiểm toán có cấu trúc — không phụ thuộc thư viện runtime ngoài.

## Cài đặt

```bash
bun add @bunest/security
```

## Định nghĩa Policy

Tạo một provider `@Policy()` đóng gói các quy tắc cấp quyền ở mức tài nguyên:

@@filename(article.policy.ts)

```ts
import { Policy } from "@bunest/security/authz";

export interface UserPrincipal {
  id: string;
  role: "admin" | "member";
}

export interface Article {
  id: string;
  authorId: string;
}

@Policy()
export class ArticlePolicy {
  read() {
    return true;
  }

  update(user: UserPrincipal | null, article: Article) {
    return user !== null && (user.role === "admin" || article.authorId === user.id);
  }
}
```

## Đăng ký & Áp dụng Policy

Đăng ký `AuthorizationModule.forRoot({ policies: [ArticlePolicy] })` và áp dụng các quy tắc một cách khai báo với `@Can()` hoặc theo lối mệnh lệnh với `AuthorizationService`:

@@filename(articles.controller.ts)

```ts
import { Controller, Get, Param, Patch } from "@bunest/core";
import { findArticleOrThrow } from "./articles.store";
import { ArticlePolicy } from "./article.policy";
import { AuthorizationService, Can } from "@bunest/security/authz";

@Controller("articles")
export class ArticlesController {
  constructor(private readonly authz: AuthorizationService) {}

  @Get()
  @Can.Anyone()
  findAll() {
    return [];
  }

  @Patch(":id")
  @Can(ArticlePolicy, "update", async (ctx) => {
    const url = new URL(ctx.switchToHttp().getRequest().url);
    const id = url.pathname.split("/").filter(Boolean).pop()!;
    return [await findArticleOrThrow(id)] as const;
  })
  update(@Param("id") id: string) {
    return { id, updated: true };
  }
}
```

## Quyền theo resource và tenant

Guard toàn cục từ chối handler thiếu yêu cầu quyền theo mặc định. `@Can.Anyone()` mở bước kiểm tra quyền. Dùng `@Public()` từ `@bunest/security/auth` nếu route cũng cho phép khách đi qua bước xác thực. Với cả hai guard toàn cục, đăng ký `AuthenticationModule` trước `AuthorizationModule`.

Dùng tenant đã xác minh từ danh tính và membership của caller để truy vấn resource. Khi các quyền quyết định hàng nào được thấy, đưa điều kiện vào truy vấn trước khi phân trang hay đếm. Với thao tác ghi, kiểm tra các điều kiện có thể thay đổi trong chính câu lệnh ghi hoặc trong transaction với cơ chế đồng thời phù hợp. Áp dụng cùng điều kiện cho đường gọi từ HTTP, job và service nội bộ. `@Can()` gọi policy cho handler. Ứng dụng khai báo và áp dụng điều kiện dữ liệu ở tầng truy vấn. [ORM và adapter](/data/orm-adapters) · [PostgreSQL Row Security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
