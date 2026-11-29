# CLI

**`@bunest/cli`** là giao diện dòng lệnh không phụ thuộc bên ngoài (zero-dependency) của Bunest dùng để khởi tạo dự án, sinh mã theo kiểu NestJS (schematics), chạy dev server chế độ watch, đóng gói bản production bằng `Bun.build()`, khởi chạy DI REPL tương tác và kiểm tra môi trường.

## Cài đặt

```bash
bun add -d @bunest/cli
# hoặc chạy trực tiếp bằng bunx:
bunx @bunest/cli --help
```

## Các lệnh

| Lệnh | Mô tả |
| --- | --- |
| `bunest new <name>` | Khởi tạo dự án Bunest TypeScript mới (`--preset default\|rest-sqlite\|serverless`, `--platform cloudflare\|aws-lambda\|vercel\|deno-deploy\|container`) kèm `tsconfig.json`, `@bunest/validation` và `bun:test` |
| `bunest generate <schematic> <name>` (`g`) | Sinh controller, service, module, repository, worker (`worker`/`w`), DTO, guard, pipe, interceptor, filter, middleware, endpoint hoặc CRUD resource (`--with-scenario`) |
| `bunest start` | Chạy ứng dụng Bunest (`-w`/`--watch`, `-d`/`--debug`, `--entry`, `--env-file`, `--hardened`/`--no-hardened`, `--disallow-code-gen [standard\|strict]`) |
| `bunest dev` | Chạy ứng dụng ở chế độ watch của Bun (`--port`, `--entry`, `--client-types <path>`) kèm sinh kiểu `.d.ts` trực tiếp |
| `bunest typegen` (`tg`) | Quét route, DI token và các registry hệ sinh thái vào `.bunest/types/bunest.d.ts` (`-w`/`--watch`, `--check`, `--client-types <path>`, `--no-global`) |
| `bunest graph` | Xuất đồ thị DI tĩnh của module/provider/controller offline (`--format mermaid\|dot\|json\|html`, `--module <Name>`, `--cycles-only`, `--cwd`) |
| `bunest check` (`doctor`) | Chạy phân tích tĩnh cho DI (`BUNEST001–011`), derived-query ORM, Edge và quy tắc kiến trúc tùy chỉnh (`BUNEST_ARCH*`); hỗ trợ `--fix`, `--strict`, `--format pretty\|json`, `--dry-run` |
| `bunest verify [test-filter...]` | Chạy gọn 1 vòng `typecheck -> static check -> test` (`--reporter=agent\|pretty\|json`, `--affected`, `--require-tests`, `--strict`) |
| `bunest explain <route\|error>` | Truy vết module, pipeline, đồ thị DI của route (`explain route --open` qua `Bun.openInEditor`) hoặc tra cứu mã lỗi `BUNEST_E*` (`explain error --format ansi` qua `Bun.markdown.ansi`) |
| `bunest routes [snapshot\|diff]` | Liệt kê HTTP routes, xuất snapshot hợp đồng route/DTO (`--body`) và so sánh thay đổi phá vỡ (`diff --base`, `--evidence`) |
| `bunest test-from-request <file>` | Sinh bài test hồi quy đã lọc dữ liệu nhạy cảm từ file `.http` hoặc JSON kịch bản |
| `bunest delombok <target>` (`expand`) | Bung các Class Macro decorator cũ (`@Data`/`@Builder`/`@WithLogger`/...) thành TypeScript tường minh (`--decorator`, `--class`, `--dry-run`) |
| `bunest codemod <action> <file>` | Chạy AST codemod chính xác (`derived-to-query\|collapse-logger\|sync-di\|add-provider`; hỗ trợ `--method`, `--class`, `--module`, `--symbol`, `--kind`, `--from`, `--dry-run`) |
| `bunest build` | Đóng gói ứng dụng (ESM bundle qua `Bun.build()`, `--preset aws-lambda\|vercel\|cloudflare\|deno-deploy\|container`, `--compile [--bytecode]`, `--hardened`, `--disallow-code-gen`, `--archive` `.tar.gz`, `--target`, `--sourcemap`, `--minify`, `--deleteOutDir`) |
| `bunest add <library>` | Cài đặt package `@bunest/*` hoặc hệ sinh thái (`-d`/`--dry-run`, `-s`/`--skip-install`, `-p`/`--project`) |
| `bunest upgrade` (`update`) | Nâng cấp các phụ thuộc `@bunest/*` trong dự án (`-d`/`--dry-run`, `-s`/`--skip-install`, `-t`/`--tag <tag>`) |
| `bunest deploy` | Đóng gói và triển khai đầu ra build (`--target aws-lambda\|vercel\|cloudflare\|deno-deploy\|container`, `--lambda-mode binary\|layer`, `--streaming`, `--compile`, `--bytecode`, `--hardened`, `--disallow-code-gen`, `--archive`, `--dry-run`) |
| `bunest cron <parse\|register\|remove\|run>` | Xem trước lịch chạy qua `Bun.cron.parse()`, đăng ký/gỡ OS cron job (`Bun.cron`) hoặc chạy cục bộ module định kỳ |
| `bunest mcp` | Khởi chạy MCP server qua `stdio` cho AI coding agent (`bunest_verify`, `bunest_explain_error`, `bunest_recent_errors`, diagnostics) |
| `bunest repl` | Khởi chạy DI REPL tương tác trên `AppModule` đã biên dịch của bạn |
| `bunest info` | In thông tin chẩn đoán về Bunest, Bun runtime (kiểm tra `engines.bun` bằng `Bun.semver`), phiên bản `@bunest/*` (`--format table` qua `Bun.inspect.table`) và hệ điều hành |

## Các chế độ Build (`bunest build`)

| Chế độ | Lệnh | Đầu ra |
| --- | --- | --- |
| **ESM Bundle (mặc định)** | `bunest build --target bun\|node\|browser --sourcemap none\|linked\|inline\|external --minify` | Xuất `dist/*.js` qua `Bun.build({ format: "esm" })`, tự copy `assets` và tùy chọn sinh `.d.ts` |
| **Preset Serverless & Edge** | `bunest build --preset cloudflare\|aws-lambda\|vercel\|deno-deploy\|container [--lambda-mode binary\|layer] [--arch arm64\|x64] [--streaming] [--slim-reflect\|--full-reflect] [--max-bundle-size <kb>]` | Xuất bundle/manifest sẵn sàng cho từng nền tảng theo [ADR-021](/architecture/adrs), tự động thay shim tương thích Edge (mặc định `--slim-reflect` trên Edge, chọn `--full-reflect` để tắt) và kiểm soát trần kích thước gzip (`--max-bundle-size`). Xem [Triển khai Serverless & Edge](/recipes/serverless) |
| **Standalone Native Binary** | `bunest build --compile --minify --bytecode [--hardened \| --disallow-code-gen strict]` | Biên dịch thành 1 file thực thi độc lập (`dist/main` hoặc `dist/main.exe`) qua `bun build --compile` kèm tùy chọn `--bytecode` và tăng cường bảo mật chống sinh mã từ chuỗi (`--hardened` / `--disallow-code-gen standard\|strict`) |
| **Gói lưu trữ phát hành (`.tar.gz`)** | `bunest build --archive` (hoặc `bunest deploy --archive`) | Nén thư mục build đầu ra thành `.tar.gz` không phụ thuộc ngoài qua `Bun.Archive` |
| **Watch Mode** | `bunest build --watch` | Tự động rebuild khi file nguồn thay đổi |

`--compile` đặt tên file theo entry point và thêm `.exe` trên Windows. Dùng `--outdir` để đổi thư mục. Tùy chọn `--target bun|node|browser` áp dụng cho bundle ESM, còn `--hardened` (hoặc `--disallow-code-gen strict`) nhúng chính sách `--disallow-code-generation-from-strings` của Bun vào binary, container và `bunest start`. CLI hiện dùng kiến trúc máy build cho file thực thi độc lập (ngoại trừ `--preset aws-lambda --lambda-mode binary --arch arm64|x64`). Xem [Triển khai](/recipes/deployment) và [Triển khai Serverless & Edge](/recipes/serverless).

## Tích hợp AI Agent (`bunest mcp` & `bunest verify`)

Kết nối **Antigravity**, **Claude Code** hoặc **Cursor** trực tiếp tới Bunest thông qua MCP server tích hợp sẵn:

```bash
bunx @bunest/cli mcp --server-url http://127.0.0.1:3000
```

Các MCP tool có sẵn:
- `bunest_verify` — chạy typecheck, static diagnostics và `bun test` trả về báo cáo gọn cho LLM.
- `bunest_explain_error` — tra cứu bất kỳ mã `BUNEST_E*` nào kèm cách sửa theo thứ tự, ví dụ và link docs.
- `bunest_recent_errors` — đọc trace lỗi runtime gần nhất từ `.bunest/errors.jsonl` hoặc `GET /__bunest/errors`.
- `bunest_inspect_diagnostics` — soi lỗi tĩnh, bảng route (`/__bunest/routes`) hoặc đồ thị DI (`/__bunest/graph`).

## Tham khảo nhanh

```bash
# Khởi tạo API mới (hoặc ứng dụng serverless)
bunx @bunest/cli new my-api
bunx @bunest/cli new my-edge-api --preset serverless --platform cloudflare

# Sinh đầy đủ CRUD resource (module + controller + service + DTOs + spec)
bunx @bunest/cli g resource users

# Sinh controller không kèm file spec
bunx @bunest/cli g co orders --no-spec

# Sinh ambient registry (.bunest/types/bunest.d.ts) và kiểm tra độ mới trên CI
bunx @bunest/cli typegen
bunx @bunest/cli tg --check --client-types src/generated/routes.d.ts

# Chạy phân tích tĩnh dự án & quy tắc kiến trúc (kèm tự động sửa an toàn)
bunx @bunest/cli check --fix

# Xuất đồ thị DI tĩnh offline (Mermaid, Graphviz DOT, JSON hoặc HTML tương tác)
bunx @bunest/cli graph --format mermaid

# Chạy dev server
bunx @bunest/cli dev --port 3000

# Đóng gói production bằng Bun.build() hoặc binary biên dịch hardened
bunx @bunest/cli build --minify
bunx @bunest/cli build --compile --bytecode --hardened
```

## Cấu hình dự án (`bunest.config.ts`)

Được giới thiệu trong **[ADR-018](/architecture/adrs)**, `defineBunestConfig()` (export từ `@bunest/core`) cấu hình toán tử truy vấn ORM tùy chỉnh, AOP pointcut, plugin typegen, quy tắc kiểm tra kiến trúc và các giai đoạn `Bun.plugin` hợp nhất từ một tệp `bunest.config.ts` có định kiểu đầy đủ (được `@bunest/cli` tự động nạp qua `import()` gốc của Bun):

@@filename(bunest.config.ts)

```ts
import { defineBunestConfig } from "@bunest/core";
import {
  noRepositoryInControllerRule,
  requireGuardOnMutationsRule,
} from "@bunest/cli";

export default defineBunestConfig({
  orm: {
    defaultScopes: ["softDelete", "tenant"],
    queryOperators: [
      {
        suffix: "Matches",
        arity: 1,
        description: "Full-text match predicate",
      },
    ],
  },
  typegen: {
    enabled: true,
    outDir: ".bunest/types",
    fileName: "bunest.d.ts",
    include: ["routes", "i18n", "jobs", "workflows", "authz", "ai"],
  },
  diagnostics: {
    rules: [noRepositoryInControllerRule, requireGuardOnMutationsRule],
  },
  plugin: {
    autoModuleManifest: true,
    swaggerMetadata: true,
    ormCircularSafe: true,
  },
});
```

## Pipeline `Bun.plugin` hợp nhất (`createBunestPlugin`)

`createBunestPlugin(options?)` và `registerBunestPlugin(options?)` thay thế các plugin `onLoad` riêng lẻ dễ xung đột bằng **một pipeline chuyển đổi 5 giai đoạn có thể kết hợp**, dùng được cả trong preload runtime `Bun.plugin(...)` lẫn `Bun.build({ plugins: [createBunestPlugin()] })`:

| Giai đoạn | Tùy chọn (mặc định) | Nhiệm vụ |
| --- | --- | --- |
| **1. `classMacros`** | `classMacros: false` | Tắt bước biến đổi cũ khi chuyển ứng dụng sang class TypeScript. |
| **2. `autoModuleManifest`** | `autoModuleManifest: true` | Ở chế độ build (`expandAutoModuleGlobs`), mở rộng `@AutoModule({ scan })` qua `Bun.Glob` thành mảng tĩnh `manifest: [() => import("./...")]` cho `bun build --compile` |
| **3. `swaggerMetadata`** | `swaggerMetadata: true` | Sinh metadata phản chiếu OpenAPI/DTO & controller (tái sử dụng các phép biến đổi của `bunestMetadataPlugin`) |
| **4. `userTransforms`** | `transforms: [...]` | Chạy các hook tùy chỉnh `{ name, filter?, transform(source, filePath) }` từ options hoặc `bunest.config.ts` |
| **5. `ormCircularSafe`** | `ormCircularSafe: true` | Biên dịch TypeScript qua `Bun.Transpiler` (`experimentalDecorators`, `emitDecoratorMetadata`, `verbatimModuleSyntax`) kèm viết lại metadata entity vòng lặp an toàn với TDZ |

@@filename(preload.ts)

```ts
import { registerBunestPlugin } from "@bunest/cli";

// Register in bunfig.toml (`preload = ["./preload.ts"]`) for runtime & tests:
registerBunestPlugin();
```

Để kiểm thử theo chương trình hoặc viết script build tùy chỉnh, `@bunest/cli` cũng export `transformBunestSource(source, filePath, options?)`, `transformBunestSourceAsync(...)`, và hàm độc lập cũ `bunestMetadataPlugin()`.

Với mã cũ dùng decorator kiểu Lombok, xem [hướng dẫn chuyển đổi](/recipes/class-macros).

## Plugin Typegen mở rộng (`defineTypegenPlugin`)

Mở rộng `bunest typegen` bằng **`defineTypegenPlugin()`** (`{ name, target?, scan(ctx), emit(data, ctx) }`). Ngoài các target lõi (`routes`, `tokens`, `events`, `config`, `cqrs`, `microservices`, `mongoose`), `@bunest/cli` đi kèm **5 plugin hệ sinh thái tích hợp sẵn**:

| Tên export Plugin | Target | Nguồn quét | Ambient Registry được sinh |
| --- | --- | --- | --- |
| `i18nTypegenPlugin` | `i18n` | `locales/**/*` & `i18n/**/*` (`.json`, `.jsonc`, `.json5`, `.yaml`, `.yml`, `.toml`) qua `Bun.Glob` + `Bun.JSONC`/`Bun.JSON5`/`Bun.YAML`/`Bun.TOML` | `@bunest/core/i18n` → `BunestI18nRegistry` (khóa phân cấp dấu chấm + placeholder `{{param}}`) |
| `jobsTypegenPlugin` | `jobs` | Các decorator `@Processor`, `@Queue`, `@Process` | `@bunest/jobs` → `BunestQueueRegistry` |
| `workflowsTypegenPlugin` | `workflows` | `@Workflow`, `defineWorkflow({ name })` | `@bunest/workflows` → `BunestWorkflowRegistry` |
| `authzTypegenPlugin` | `authz` | `@CheckPolicies` | `@bunest/security/authz` → `BunestPermissionRegistry` |
| `aiToolsTypegenPlugin` | `ai` (`ai-tools`) | `defineTool({ name })` | `@bunest/ai` → `BunestAiToolRegistry` |

@@filename(feature-flags.typegen.ts)

```ts
import { defineTypegenPlugin } from "@bunest/cli";

export const featureFlagsPlugin = defineTypegenPlugin({
  name: "feature-flags",
  target: "flags",
  async scan(ctx) {
    const file = Bun.file(`${ctx.cwd}/flags.json`);
    return (await file.exists()) ? ((await file.json()) as Record<string, boolean>) : {};
  },
  emit(flags) {
    const keys = Object.keys(flags);
    if (keys.length === 0) return "";
    return [
      'declare module "./flags" {',
      "  interface FeatureFlagRegistry {",
      ...keys.map((k) => `    ${JSON.stringify(k)}: boolean;`),
      "  }",
      "}",
    ];
  },
});
```

## Quy tắc chẩn đoán kiến trúc tùy chỉnh (`defineDiagnosticRule`)

Thực thi các ranh giới kiến trúc riêng của đội ngũ ngay trong `bunest check` và VS Code bằng **`defineDiagnosticRule()`** (hỗ trợ tùy chọn quick-fix chỉnh sửa văn bản):

- **`noRepositoryInControllerRule` (`BUNEST_ARCH001`):** Cảnh báo các class `@Controller()` inject trực tiếp dependency `*Repository` thay vì ủy quyền qua tầng Service.
- **`requireGuardOnMutationsRule` (`BUNEST_ARCH002`):** Cảnh báo các handler `@Post`, `@Put`, `@Patch` và `@Delete` thiếu `@UseGuards(...)` hoặc `@Public()`.

Bật các quy tắc preset tích hợp sẵn qua `diagnostics.rules` hoặc `diagnostics.presetRules: ["BUNEST_ARCH001", "BUNEST_ARCH002"]` trong `bunest.config.ts`, hoặc tự đăng ký quy tắc tùy chỉnh:

@@filename(no-raw-fetch.rule.ts)

```ts
import { defineDiagnosticRule } from "@bunest/cli";

export const requireServiceSuffixRule = defineDiagnosticRule({
  code: "TEAM001",
  severity: "warning",
  description: "All @Injectable() domain services should end with Service.",
  check(ctx) {
    const hits = [];
    for (const sf of ctx.sourceFiles) {
      for (const cls of sf.getClasses()) {
        const name = cls.getName();
        const isInjectable = cls.getDecorators().some((d) => d.getName() === "Injectable");
        if (isInjectable && name && !/(Service|Repository|Guard|Pipe|Handler)$/.test(name)) {
          hits.push({
            message: `Injectable class "${name}" should use an explicit role suffix.`,
            location: {
              filePath: sf.getFilePath(),
              line: 1,
              column: 1,
              endLine: 1,
              endColumn: 1,
              start: cls.getStart(),
              end: cls.getEnd(),
            },
          });
        }
      }
    }
    return hits;
  },
});
```
