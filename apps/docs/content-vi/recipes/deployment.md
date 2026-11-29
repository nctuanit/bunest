# Triển khai & Checklist Production

Bunest biên dịch toàn bộ route, đồ thị DI, schema kiểm tra dữ liệu và declarative repository **một lần duy nhất lúc khởi động** trực tiếp lên `Bun.serve()`, giúp ứng dụng cực kỳ gọn nhẹ khi đóng gói Docker hoặc biên dịch thành single binary.

## 1. Multi-Stage Docker Image

Sử dụng image chính thức `oven/bun` với 2 stage để container production nhỏ gọn và khởi động nhanh:

Dockerfile này giả định ứng dụng có script `build` xuất `dist/main.js` và endpoint `/health/live`. Nếu build cần các file cấu hình bổ sung, hãy đưa chúng vào build stage.

@@filename(Dockerfile)

```dockerfile
# Stage 1: Cài đặt & build
FROM oven/bun:1.4.5 AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN bun run build

# Stage 2: Runtime production tối giản
FROM oven/bun:1.4.5-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/dist ./dist

USER bun
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD bun -e 'const r = await fetch("http://127.0.0.1:3000/health/live"); process.exit(r.ok ? 0 : 1)'

CMD ["bun", "run", "dist/main.js"]
```

## 2. Đóng gói thành file thực thi

Từ thư mục ứng dụng, chạy Bunest CLI để đóng gói mã ứng dụng cùng Bun runtime. CLI tạo metadata DI cho constructor theo mặc định và chuyển glob của `@AutoModule()` thành manifest tại thời điểm build.

```bash
bunest build --compile --minify
./dist/main
```

Trên Windows, chạy `.\dist\main.exe` trong PowerShell. Đường dẫn trên giả định entry point là `src/main.ts` và thư mục đầu ra là `dist`. Dùng `--outdir` để đổi thư mục. CLI hiện build cho hệ điều hành và kiến trúc của máy build. Hãy chạy build trên runner tương ứng với môi trường triển khai.

Máy triển khai chạy file thực thi trực tiếp. Cấp secret, URL database và cấu hình identity provider qua môi trường chạy. Triển khai riêng những file cần đọc từ filesystem, chẳng hạn migration SQL hoặc template, hoặc cấu hình nhúng file khi build. Nhánh `--compile` hiện không chạy bước sao chép `compilerOptions.assets` của nhánh bundle ESM.

Chạy thử file thực thi trong thư mục sạch với cấu hình triển khai. Kiểm tra endpoint health, một route yêu cầu xác thực và đường dẫn đến các file runtime. Nếu dùng database, Redis hoặc identity provider bên ngoài, kiểm tra kết nối từ môi trường đích. [File thực thi của Bun](https://bun.com/docs/compiler/executables) · [Bunest CLI](/observability/cli)

## 3. Graceful Shutdown

Bật shutdown hooks để request đang xử lý, connection pool database, Redis client và background worker đóng kết nối an toàn khi nhận `SIGTERM` / `SIGINT` (Kubernetes rolling deploy):

@@filename(main.ts)

```ts
import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

const app = await BunestFactory.create(AppModule);

// Kích hoạt OnModuleDestroy, BeforeApplicationShutdown và OnApplicationShutdown khi nhận SIGTERM/SIGINT
app.enableShutdownHooks();

// Cấu hình bảo mật mặc định cho production
app.useSecurityHeaders();
app.enableCors({
  origin: process.env.CORS_ORIGINS?.split(",") ?? [],
  credentials: true,
});

const port = Number(Bun.env.PORT ?? 3000);
await app.listen(port, "0.0.0.0");
```

## 4. Health Probes (Liveness & Readiness)

Tách riêng `/health/live` (tiến trình còn sống) và `/health/ready` (database/Redis sẵn sàng nhận traffic) bằng [`@bunest/observability`](/observability/observability):

Ví dụ này giả định ứng dụng có provider `DatabaseService` với phương thức `ping()` chạy truy vấn thử có timeout.

Import `TerminusModule` trong module khai báo controller bên dưới.

@@filename(health.controller.ts)

```ts
import { Controller, Get } from "@bunest/core";
import { HealthCheck, HealthCheckService, HealthIndicatorService } from "@bunest/observability";
import { Public } from "@bunest/security/auth";
import { DatabaseService } from "./database.service";

@Public()
@Controller("health")
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly database: DatabaseService,
  ) {}

  @Get("live")
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get("ready")
  @HealthCheck()
  ready() {
    return this.health.check([
      async () => {
        const database = this.indicators.check("database");
        try {
          await this.database.ping();
          return database.up();
        } catch {
          return database.down("Database unavailable");
        }
      },
    ]);
  }
}
```

## 5. Checklist trước khi lên Production

| Hạng mục | Kiểm tra | Tài liệu liên quan |
| --- | --- | --- |
| **Môi trường** | Đặt `NODE_ENV=production` (ẩn stack trace trong phản hồi lỗi) | [Bộ lọc ngoại lệ](/overview/exception-filters) |
| **Validation** | Bật `ValidationPipe` toàn cục (`whitelist: true`, `forbidNonWhitelisted: true`) | [Validation](/techniques/validation) |
| **Security & CSRF** | Bật `app.useSecurityHeaders()` và `enableCsrfProtection()` (khi dùng cookie auth) | [Security Module](/security/security-module) |
| **Rate Limiting** | Cấu hình `ThrottlerModule` / `@Throttle()` cho các route đăng nhập và public | [Security Module](/security/security-module) |
| **Giới hạn Body** | Đặt `bodyLimit` rõ ràng để chống DoS payload lớn | [Streaming & Uploads](/techniques/streaming-uploads) |
| **Graceful Shutdown** | Gọi `app.enableShutdownHooks()` trước `app.listen()` | [Lifecycle events](/fundamentals/lifecycle-events) |
| **Observability** | Bật structured JSON log, Prometheus `/metrics`, OTLP traces | [Observability](/observability/observability) |
| **Migrations** | Chạy migration database ở bước release job trước khi scale pod mới | [ORM & Adapters](/data/orm-adapters) |
| **Hardened Runtime** | Bật opt-in `--hardened` (`--disallow-code-generation-from-strings=strict`) cho binary biên dịch & container | [Hardened Runtime](#6-hardened-runtime-disallow-code-generation-from-strings) |

## 6. Hardened Runtime (`--disallow-code-generation-from-strings`)

Toàn bộ 19 package runtime của Bunest **không dùng** `eval()` hay `new Function()`. Bạn có thể bật tùy chọn khóa sinh mã từ chuỗi ở tầng JavaScriptCore của Bun (`--disallow-code-generation-from-strings` / `=strict`) cho binary biên dịch, AWS Lambda, container và `bunest start`:

```bash
# Binary thực thi độc lập đóng cứng =strict (+ --no-compile-autoload-bunfig)
bunest build --compile --bytecode --hardened

# Binary Linux arm64 bootstrap cho AWS Lambda đóng cứng =strict
bunest build --preset aws-lambda --lambda-mode binary --arch arm64 --hardened

# Alpine Dockerfile sinh sẵn CMD ["bun", "--disallow-code-generation-from-strings=strict", "run", "server.js"]
bunest build --preset container --hardened

# Chạy ứng dụng với cờ bảo mật (tự chọn standard nếu chạy .ts có preload.ts, chọn strict nếu chạy dist/*.js)
bunest start --hardened
bunest start dist/main.js --disallow-code-gen=strict
```

Hoặc cấu hình cố định trong `bunest.json` (tắt tạm bất cứ lúc nào bằng `--no-hardened`):

```json
{
  "compilerOptions": {
    "hardened": true,
    "disallowCodeGenerationFromStrings": "strict"
  }
}
```

> [!TIP]
> Ở chế độ `=strict`, Bun chặn toàn bộ `eval()`, `new Function()`, `node:vm`, dynamic `import("data:...")`, `blob:` Worker (`createInlineWorkerPool`) và `Bun.plugin()` trả mã nguồn lúc runtime (`preload.ts`). Các bản build AOT (`--compile`, `preset: "container"`, `dist/*.js`) đã nhúng sẵn metadata DI và `@AutoModule` lúc build nên chạy mượt dưới `=strict` mà không cần plugin runtime.
