import type { PlaygroundFile, PlaygroundHttpRequestInput } from "./protocol";

export interface LocalizedText {
  readonly en: string;
  readonly vi: string;
}

export interface PlaygroundScenario {
  readonly id: string;
  readonly label: LocalizedText;
  readonly badge?: "ok" | "warn" | "err";
  readonly request: PlaygroundHttpRequestInput;
}

export interface PlaygroundQuickPatch {
  readonly id: string;
  readonly label: LocalizedText;
  readonly files: readonly PlaygroundFile[];
}

export interface PlaygroundPreset {
  readonly id: string;
  readonly title: LocalizedText;
  readonly subtitle: LocalizedText;
  readonly badge: string;
  readonly defaultTab?: "pipeline" | "graph" | "routes" | "openapi" | "console";
  readonly files: readonly PlaygroundFile[];
  readonly scenarios: readonly PlaygroundScenario[];
  readonly quickPatches?: readonly PlaygroundQuickPatch[];
}

const FAIL_FAST_BROKEN_SCOPE: readonly PlaygroundFile[] = [
  {
    path: "request-context.service.ts",
    content: `import { Injectable, Scope } from "@bunest/core";

@Injectable({ scope: Scope.REQUEST })
export class RequestContextService {
  readonly requestId = crypto.randomUUID().slice(0, 8);
  readonly startedAt = Date.now();
}
`,
  },
  {
    path: "report.service.ts",
    content: `import { Injectable } from "@bunest/core";
import { RequestContextService } from "./request-context.service";

// Intentional bug: SINGLETON service injecting a REQUEST-scoped service!
// Fix: change @Injectable() to @Injectable({ scope: Scope.REQUEST })
@Injectable()
export class ReportService {
  constructor(private readonly reqCtx: RequestContextService) {}

  generate() {
    return {
      requestId: this.reqCtx.requestId,
      generatedAt: new Date(this.reqCtx.startedAt).toISOString(),
    };
  }
}
`,
  },
  {
    path: "reports.controller.ts",
    content: `import { Controller, Get } from "@bunest/core";
import { ReportService } from "./report.service";

@Controller("/reports", { tag: "reports" })
export class ReportsController {
  constructor(private readonly reports: ReportService) {}

  @Get({ summary: "Generate request-scoped report" })
  getReport() {
    return this.reports.generate();
  }
}
`,
  },
  {
    path: "app.module.ts",
    content: `import { Module } from "@bunest/core";
import { RequestContextService } from "./request-context.service";
import { ReportService } from "./report.service";
import { ReportsController } from "./reports.controller";

@Module({
  controllers: [ReportsController],
  providers: [RequestContextService, ReportService],
})
export class AppModule {}
`,
  },
];

const FAIL_FAST_FIXED_SCOPE: readonly PlaygroundFile[] = [
  FAIL_FAST_BROKEN_SCOPE[0]!,
  {
    path: "report.service.ts",
    content: `import { Injectable, Scope } from "@bunest/core";
import { RequestContextService } from "./request-context.service";

// Fixed! Both ReportService and ReportsController propagate Scope.REQUEST cleanly.
@Injectable({ scope: Scope.REQUEST })
export class ReportService {
  constructor(private readonly reqCtx: RequestContextService) {}

  generate() {
    return {
      requestId: this.reqCtx.requestId,
      generatedAt: new Date(this.reqCtx.startedAt).toISOString(),
    };
  }
}
`,
  },
  {
    path: "reports.controller.ts",
    content: `import { Controller, Get, Scope } from "@bunest/core";
import { ReportService } from "./report.service";

@Controller("/reports", { tag: "reports", scope: Scope.REQUEST })
export class ReportsController {
  constructor(private readonly reports: ReportService) {}

  @Get({ summary: "Generate request-scoped report (unique requestId per request)" })
  getReport() {
    return this.reports.generate();
  }
}
`,
  },
  FAIL_FAST_BROKEN_SCOPE[3]!,
];

const FAIL_FAST_MISSING_EXPORT: readonly PlaygroundFile[] = [
  {
    path: "billing.module.ts",
    content: `import { Injectable, Module } from "@bunest/core";

@Injectable()
export class BillingService {
  getBalance() {
    return { balance: 4200, currency: "USD" };
  }
}

@Module({
  providers: [BillingService],
  // Intentional bug: BillingService is private by default!
  // Fix: add exports: [BillingService]
})
export class BillingModule {}
`,
  },
  {
    path: "app.module.ts",
    content: `import { Controller, Get, Module } from "@bunest/core";
import { BillingModule, BillingService } from "./billing.module";

@Controller("/billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get("balance")
  balance() {
    return this.billing.getBalance();
  }
}

@Module({
  imports: [BillingModule],
  controllers: [BillingController],
})
export class AppModule {}
`,
  },
];

const FAIL_FAST_CIRCULAR: readonly PlaygroundFile[] = [
  {
    path: "app.module.ts",
    content: `import { Controller, Get, Inject, Module } from "@bunest/core";

const ORDERS_TOKEN = "ORDERS_SERVICE";
const INVENTORY_TOKEN = "INVENTORY_SERVICE";

@Controller("/orders")
export class OrdersController {
  constructor(@Inject(ORDERS_TOKEN) private readonly orders: { ok: boolean }) {}

  @Get()
  list() {
    return this.orders;
  }
}

// Intentional cycle: ORDERS_SERVICE <-> INVENTORY_SERVICE!
// Bunest detects the DFS dependency cycle at bootstrap (BUNEST_E002).
@Module({
  controllers: [OrdersController],
  providers: [
    {
      provide: ORDERS_TOKEN,
      inject: [INVENTORY_TOKEN],
      useFactory: (inventory: unknown) => ({ ok: true, inventory }),
    },
    {
      provide: INVENTORY_TOKEN,
      inject: [ORDERS_TOKEN],
      useFactory: (orders: unknown) => ({ available: 12, orders }),
    },
  ],
})
export class AppModule {}
`,
  },
];

export const PLAYGROUND_PRESETS: readonly PlaygroundPreset[] = [
  {
    id: "pipeline-xray",
    title: {
      en: "11-Stage Execution Pipeline X-Ray",
      vi: "X-Ray Pipeline Thực Thi 11 Bước",
    },
    subtitle: {
      en: "Watch Middleware → Guards → Promise Onion Interceptors → Pipes → Handler → Exception Filters run live.",
      vi: "Quan sát Middleware → Guards → Promise Onion Interceptors → Pipes → Handler → Exception Filters chạy thật.",
    },
    badge: "ADR-008",
    defaultTab: "pipeline",
    files: [
      {
        path: "tasks.controller.ts",
        content: `import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@bunest/core";
import { ApiKeyGuard } from "./api-key.guard";
import { CreateTaskDto } from "./create-task.dto";
import { EnvelopeInterceptor } from "./envelope.interceptor";
import { FriendlyHttpFilter } from "./http-exception.filter";
import { TasksService } from "./tasks.service";

@Controller("/tasks", { tag: "tasks" })
@UseInterceptors(EnvelopeInterceptor)
@UseFilters(FriendlyHttpFilter)
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get({ summary: "List all tasks" })
  list() {
    console.log("[TasksController] listing tasks");
    return this.tasks.findAll();
  }

  @Get(":id", { summary: "Get task by numeric ID (ParseIntPipe)" })
  getOne(@Param("id", ParseIntPipe) id: number) {
    return this.tasks.findOne(id);
  }

  @Post({ summary: "Create a task (guarded + validated)" })
  @UseGuards(ApiKeyGuard)
  create(@Body() dto: CreateTaskDto) {
    console.log("[TasksController] creating task:", dto.title);
    return this.tasks.create(dto);
  }
}
`,
      },
      {
        path: "create-task.dto.ts",
        content: `import { Prop } from "@bunest/validation";

export class CreateTaskDto {
  @Prop({ minLength: 3, maxLength: 80, example: "Inspect 11-stage pipeline" })
  title: string;

  @Prop({ optional: true, min: 1, max: 5, example: 2 })
  priority?: number;
}
`,
      },
      {
        path: "api-key.guard.ts",
        content: `import { Injectable, type CanActivate, type ExecutionContext } from "@bunest/core";

@Injectable()
export class ApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const key = req.headers.get("x-api-key");
    const allowed = key === "bunest-demo";
    console.log(\`[ApiKeyGuard] x-api-key="\${key ?? ""}" -> \${allowed ? "ALLOW" : "DENY"}\`);
    return allowed;
  }
}
`,
      },
      {
        path: "envelope.interceptor.ts",
        content: `import {
  Injectable,
  type BunestInterceptor,
  type CallHandler,
  type ExecutionContext,
} from "@bunest/core";

@Injectable()
export class EnvelopeInterceptor implements BunestInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    const started = performance.now();
    const req = context.switchToHttp().getRequest();
    console.log(\`[Interceptor Before] \${req.method} \${new URL(req.url).pathname}\`);

    // Zero RxJS — pure async/await Promise onion!
    const data = await next.handle();
    const elapsedMs = Number((performance.now() - started).toFixed(2));
    console.log(\`[Interceptor After] completed in \${elapsedMs}ms\`);

    return {
      ok: true,
      elapsedMs,
      data,
    };
  }
}
`,
      },
      {
        path: "http-exception.filter.ts",
        content: `import {
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@bunest/core";

@Catch(HttpException)
export class FriendlyHttpFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost): Response {
    const req = host.switchToHttp().getRequest();
    const status = exception.getStatus();
    const payload = exception.getResponse();
    console.warn(\`[FriendlyHttpFilter] caught HTTP \${status}\`);

    return Response.json(
      {
        ok: false,
        statusCode: status,
        path: new URL(req.url).pathname,
        error: typeof payload === "string" ? { message: payload } : payload,
        handledBy: "FriendlyHttpFilter",
      },
      { status },
    );
  }
}
`,
      },
      {
        path: "tasks.service.ts",
        content: `import { Injectable, NotFoundException } from "@bunest/core";
import type { CreateTaskDto } from "./create-task.dto";

export interface TaskItem {
  id: number;
  title: string;
  priority: number;
  done: boolean;
}

@Injectable()
export class TasksService {
  private seq = 2;
  private readonly items: TaskItem[] = [
    { id: 1, title: "Compile routes at bootstrap", priority: 1, done: true },
    { id: 2, title: "Trace 11-stage HTTP pipeline", priority: 2, done: false },
  ];

  findAll(): TaskItem[] {
    return this.items;
  }

  findOne(id: number): TaskItem {
    const found = this.items.find((t) => t.id === id);
    if (!found) {
      throw new NotFoundException(\`Task #\${id} not found\`);
    }
    return found;
  }

  create(dto: CreateTaskDto): TaskItem {
    const task: TaskItem = {
      id: ++this.seq,
      title: dto.title,
      priority: dto.priority ?? 3,
      done: false,
    };
    this.items.push(task);
    return task;
  }
}
`,
      },
      {
        path: "app.module.ts",
        content: `import {
  Module,
  type BunestApplication,
  type BunestModule,
  type MiddlewareConsumer,
} from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { ApiKeyGuard } from "./api-key.guard";
import { EnvelopeInterceptor } from "./envelope.interceptor";
import { FriendlyHttpFilter } from "./http-exception.filter";
import { TasksController } from "./tasks.controller";
import { TasksService } from "./tasks.service";

function requestIdMiddleware(req: Request, res: { header(k: string, v: string): unknown }, next: () => Promise<Response | void>) {
  const id = "req_" + crypto.randomUUID().slice(0, 6);
  res.header("x-request-id", id);
  console.log(\`[Middleware] tagged \${req.method} with \${id}\`);
  return next();
}

@Module({
  controllers: [TasksController],
  providers: [TasksService, ApiKeyGuard, EnvelopeInterceptor, FriendlyHttpFilter],
})
export class AppModule implements BunestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(requestIdMiddleware).forRoutes("/tasks");
  }
}

export function configureApp(app: BunestApplication) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
`,
      },
    ],
    scenarios: [
      {
        id: "post-valid",
        label: { en: "POST /tasks (201 Full 11 Stages)", vi: "POST /tasks (201 Đủ 11 bước)" },
        badge: "ok",
        request: {
          method: "POST",
          path: "/tasks",
          headers: {
            "content-type": "application/json",
            "x-api-key": "bunest-demo",
          },
          body: JSON.stringify({ title: "Ship Bunest Playground", priority: 1 }, null, 2),
        },
      },
      {
        id: "guard-block",
        label: { en: "Missing API Key (403 Stage 05)", vi: "Thiếu API Key (403 Chặng 05)" },
        badge: "err",
        request: {
          method: "POST",
          path: "/tasks",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "Unauthorized request" }, null, 2),
        },
      },
      {
        id: "validation-fail",
        label: { en: "Invalid DTO (400 Stage 08)", vi: "DTO sai chuẩn (400 Chặng 08)" },
        badge: "warn",
        request: {
          method: "POST",
          path: "/tasks",
          headers: {
            "content-type": "application/json",
            "x-api-key": "bunest-demo",
          },
          body: JSON.stringify({ title: "No", priority: 99, extraField: true }, null, 2),
        },
      },
      {
        id: "proto-attack",
        label: { en: "__proto__ + Mass-Assign Blocked (400)", vi: "Chặn __proto__ & trường lạ (400)" },
        badge: "err",
        request: {
          method: "POST",
          path: "/tasks",
          headers: {
            "content-type": "application/json",
            "x-api-key": "bunest-demo",
          },
          body: '{"title":"Valid title","role":"admin","__proto__":{"isAdmin":true}}',
        },
      },
      {
        id: "get-param",
        label: { en: "GET /tasks/1 (ParseIntPipe)", vi: "GET /tasks/1 (ParseIntPipe)" },
        badge: "ok",
        request: { method: "GET", path: "/tasks/1" },
      },
    ],
  },
  {
    id: "hello-di",
    title: {
      en: "Hello Bunest & Constructor DI",
      vi: "Hello Bunest & Constructor DI",
    },
    subtitle: {
      en: "Start here: @Module, @Controller, @Injectable, constructor DI via design:paramtypes, and ParseIntPipe.",
      vi: "Bắt đầu tại đây: @Module, @Controller, @Injectable, constructor DI qua design:paramtypes và ParseIntPipe.",
    },
    badge: "Starter",
    defaultTab: "pipeline",
    files: [
      {
        path: "greetings.service.ts",
        content: `import { Injectable } from "@bunest/core";

@Injectable()
export class GreetingsService {
  greet(name: string) {
    return {
      message: \`Hello, \${name}! Welcome to Bunest.\`,
      runtime: "Bunest in-browser sandbox",
    };
  }

  multiply(id: number, factor: number) {
    return { id, factor, result: id * factor };
  }
}
`,
      },
      {
        path: "greetings.controller.ts",
        content: `import {
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
} from "@bunest/core";
import { GreetingsService } from "./greetings.service";

@Controller("/hello", { tag: "greetings" })
export class GreetingsController {
  // Constructor DI automatically resolves GreetingsService via emitDecoratorMetadata!
  constructor(private readonly greetings: GreetingsService) {}

  @Get({ summary: "Greet caller by query name" })
  sayHello(@Query("name", new DefaultValuePipe("Bunest")) name: string) {
    return this.greetings.greet(name);
  }

  @Get("double/:id", { summary: "Parse numeric route param with ParseIntPipe" })
  doubleId(@Param("id", ParseIntPipe) id: number) {
    return this.greetings.multiply(id, 2);
  }
}
`,
      },
      {
        path: "app.module.ts",
        content: `import { Module } from "@bunest/core";
import { GreetingsController } from "./greetings.controller";
import { GreetingsService } from "./greetings.service";

@Module({
  controllers: [GreetingsController],
  providers: [GreetingsService],
})
export class AppModule {}
`,
      },
    ],
    scenarios: [
      {
        id: "hello-query",
        label: { en: "GET /hello?name=Developer", vi: "GET /hello?name=Developer" },
        badge: "ok",
        request: { method: "GET", path: "/hello?name=Developer" },
      },
      {
        id: "double-valid",
        label: { en: "GET /hello/double/21", vi: "GET /hello/double/21" },
        badge: "ok",
        request: { method: "GET", path: "/hello/double/21" },
      },
      {
        id: "double-invalid",
        label: { en: "GET /hello/double/abc (400)", vi: "GET /hello/double/abc (400)" },
        badge: "warn",
        request: { method: "GET", path: "/hello/double/abc" },
      },
    ],
  },
  {
    id: "single-decorator-openapi",
    title: {
      en: "Single-Decorator @Prop & Live OpenAPI 3.1",
      vi: "Single-Decorator @Prop & Live OpenAPI 3.1",
    },
    subtitle: {
      en: "Edit @Controller options or @Prop constraints and watch both runtime validation & OpenAPI 3.1 update live.",
      vi: "Sửa option trên @Controller hoặc @Prop và xem cả Validation lẫn OpenAPI 3.1 tự cập nhật ngay lập tức.",
    },
    badge: "OpenAPI 3.1",
    defaultTab: "openapi",
    files: [
      {
        path: "todo.dto.ts",
        content: `import { Prop } from "@bunest/validation";

export class CreateTodoDto {
  @Prop({
    minLength: 2,
    maxLength: 100,
    description: "Short actionable todo title",
    example: "Try Bunest Live OpenAPI",
  })
  title: string;

  @Prop({
    optional: true,
    description: "Optional category tag",
    example: "dx",
  })
  tag?: string;

  @Prop({
    optional: true,
    description: "Initial completion state",
    example: false,
  })
  completed?: boolean;
}
`,
      },
      {
        path: "todos.service.ts",
        content: `import { Injectable, NotFoundException } from "@bunest/core";
import type { CreateTodoDto } from "./todo.dto";

export interface TodoRecord {
  id: number;
  title: string;
  tag: string;
  completed: boolean;
}

@Injectable()
export class TodosService {
  private nextId = 2;
  private readonly store: TodoRecord[] = [
    { id: 1, title: "Write unified @Controller decorators", tag: "core", completed: true },
    { id: 2, title: "Inspect generated OpenAPI 3.1 spec", tag: "swagger", completed: false },
  ];

  list(): TodoRecord[] {
    return this.store;
  }

  getById(id: number): TodoRecord {
    const item = this.store.find((t) => t.id === id);
    if (!item) throw new NotFoundException(\`Todo #\${id} not found\`);
    return item;
  }

  create(dto: CreateTodoDto): TodoRecord {
    const created: TodoRecord = {
      id: ++this.nextId,
      title: dto.title,
      tag: dto.tag ?? "general",
      completed: dto.completed ?? false,
    };
    this.store.push(created);
    return created;
  }

  remove(id: number): void {
    const idx = this.store.findIndex((t) => t.id === id);
    if (idx === -1) throw new NotFoundException(\`Todo #\${id} not found\`);
    this.store.splice(idx, 1);
  }
}
`,
      },
      {
        path: "todos.controller.ts",
        content: `import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from "@bunest/core";
import { CreateTodoDto } from "./todo.dto";
import { TodosService } from "./todos.service";

@Controller("/todos", { tag: "todos" })
export class TodosController {
  constructor(private readonly todos: TodosService) {}

  @Get({ summary: "List all todos" })
  list() {
    return this.todos.list();
  }

  @Get(":id", {
    summary: "Get a single todo by ID",
    responses: { 404: "Todo not found" },
  })
  getOne(@Param("id", ParseIntPipe) id: number) {
    return this.todos.getById(id);
  }

  @Post({ summary: "Create a validated todo" })
  create(@Body() dto: CreateTodoDto) {
    return this.todos.create(dto);
  }

  @Delete(":id", {
    summary: "Delete a todo by ID",
    status: HttpStatus.NO_CONTENT,
  })
  remove(@Param("id", ParseIntPipe) id: number): void {
    this.todos.remove(id);
  }
}
`,
      },
      {
        path: "app.module.ts",
        content: `import { Module, type BunestApplication } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { TodosController } from "./todos.controller";
import { TodosService } from "./todos.service";

@Module({
  controllers: [TodosController],
  providers: [TodosService],
})
export class AppModule {}

export function configureApp(app: BunestApplication) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
`,
      },
    ],
    scenarios: [
      {
        id: "list-todos",
        label: { en: "GET /todos", vi: "GET /todos" },
        badge: "ok",
        request: { method: "GET", path: "/todos" },
      },
      {
        id: "create-todo",
        label: { en: "POST /todos (201)", vi: "POST /todos (201)" },
        badge: "ok",
        request: {
          method: "POST",
          path: "/todos",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "Ship OpenAPI 3.1", tag: "docs" }, null, 2),
        },
      },
      {
        id: "delete-todo",
        label: { en: "DELETE /todos/1 (204)", vi: "DELETE /todos/1 (204)" },
        badge: "warn",
        request: { method: "DELETE", path: "/todos/1" },
      },
    ],
  },
  {
    id: "fail-fast-di",
    title: {
      en: "Strict DI & Fail-Fast Lab (ADR-012)",
      vi: "Phòng Thí Nghiệm DI & Fail-Fast (ADR-012)",
    },
    subtitle: {
      en: "Trigger real ScopeLeakException (BUNEST_E003), private module encapsulation (BUNEST_E001), and cycle checks at bootstrap.",
      vi: "Kích hoạt thật ScopeLeakException (BUNEST_E003), đóng gói module (BUNEST_E001) và kiểm tra vòng phụ thuộc ngay lúc bootstrap.",
    },
    badge: "Fail-Fast",
    defaultTab: "graph",
    files: FAIL_FAST_BROKEN_SCOPE,
    scenarios: [
      {
        id: "get-report",
        label: { en: "GET /reports", vi: "GET /reports" },
        badge: "ok",
        request: { method: "GET", path: "/reports" },
      },
    ],
    quickPatches: [
      {
        id: "trigger-scope-leak",
        label: { en: "Trigger Scope Leak (BUNEST_E003)", vi: "Gây lỗi Scope Leak (BUNEST_E003)" },
        files: FAIL_FAST_BROKEN_SCOPE,
      },
      {
        id: "fix-scope-leak",
        label: { en: "Fix Scope Leak (Green Graph)", vi: "Sửa Scope Leak (Đồ thị Xanh)" },
        files: FAIL_FAST_FIXED_SCOPE,
      },
      {
        id: "trigger-missing-export",
        label: { en: "Trigger Private Module (BUNEST_E001)", vi: "Gây lỗi Thiếu Export (BUNEST_E001)" },
        files: FAIL_FAST_MISSING_EXPORT,
      },
      {
        id: "trigger-cycle",
        label: { en: "Trigger Circular Dep (BUNEST_E002)", vi: "Gây lỗi Vòng DI (BUNEST_E002)" },
        files: FAIL_FAST_CIRCULAR,
      },
    ],
  },
  {
    id: "functional-routes",
    title: {
      en: "Functional Routes & Hybrid Router Lanes",
      vi: "Functional Routes & Làn Hybrid Router",
    },
    subtitle: {
      en: "Zero-decorator defineRoutes() API comparing Fast Path (Native Zig) vs Fallback Radix routes.",
      vi: "API defineRoutes() không cần decorator — so sánh trực tiếp làn Fast Path (Native Zig) và Fallback Radix.",
    },
    badge: "ADR-011",
    defaultTab: "routes",
    files: [
      {
        path: "main.ts",
        content: `import { defineRoutes } from "@bunest/core";

export const routes = defineRoutes("/api", (r) => {
  // Fast Path: static path -> Bun.serve({ routes }) O(1) Zig lookup
  r.get("/health", () => ({
    status: "ok",
    router: "native-zig",
  }));

  // Fast Path: simple :param -> native Bun.serve({ routes })
  r.get("/users/:id", ({ params }) => ({
    userId: params.id,
    lane: "native-zig",
  }));

  // Controlled Fallback: optional parameter -> FallbackRadixRouter
  r.get("/archive/v2/:year?", ({ params }) => ({
    year: params.year ?? "latest",
    lane: "fallback-radix",
  }));

  // Fast Path: POST JSON body echo
  r.post("/echo", async ({ req }) => {
    const payload = await req.json();
    return { echoed: payload, receivedAt: new Date().toISOString() };
  });
});
`,
      },
    ],
    scenarios: [
      {
        id: "health",
        label: { en: "GET /api/health (Fast Path)", vi: "GET /api/health (Fast Path)" },
        badge: "ok",
        request: { method: "GET", path: "/api/health" },
      },
      {
        id: "user",
        label: { en: "GET /api/users/42 (Fast Path)", vi: "GET /api/users/42 (Fast Path)" },
        badge: "ok",
        request: { method: "GET", path: "/api/users/42" },
      },
      {
        id: "archive-opt",
        label: { en: "GET /api/archive/v2 (Radix Fallback)", vi: "GET /api/archive/v2 (Radix)" },
        badge: "warn",
        request: { method: "GET", path: "/api/archive/v2" },
      },
      {
        id: "echo",
        label: { en: "POST /api/echo", vi: "POST /api/echo" },
        badge: "ok",
        request: {
          method: "POST",
          path: "/api/echo",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ framework: "bunest", zeroDeps: true }, null, 2),
        },
      },
    ],
  },
];

export function getPresetById(id: string | null | undefined): PlaygroundPreset {
  if (id) {
    const found = PLAYGROUND_PRESETS.find((p) => p.id === id);
    if (found) return found;
  }
  return PLAYGROUND_PRESETS[0]!;
}
