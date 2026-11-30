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
  readonly defaultTab?:
    | "preview"
    | "pipeline"
    | "graph"
    | "routes"
    | "openapi"
    | "console";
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
    id: "live-browser-app",
    title: {
      en: "Full-Stack Task App",
      vi: "Web App Full-Stack (Task Studio)",
    },
    subtitle: {
      en: "Edit Bunest controllers, DTO validation, or HTML UI live in Monaco and interact with the running app in the embedded browser.",
      vi: "Sửa trực tiếp controller, DTO validation hoặc giao diện HTML trong Monaco và tương tác ngay với app đang chạy trong khung trình duyệt.",
    },
    badge: "LIVE APP",
    defaultTab: "preview",
    files: [
      {
        path: "app.controller.ts",
        content: `import { Controller, Get, Post, Patch, Delete } from "@bunest/core";
import { Body, Param, ParseIntPipe, HttpStatus } from "@bunest/core";
import { CreateTaskDto } from "./create-task.dto";
import { TasksService } from "./tasks.service";
import { renderTaskBoardHtml } from "./ui.template";

@Controller("/", { tag: "task-studio" })
export class AppController {
  constructor(private readonly tasks: TasksService) {}

  @Get("/", { summary: "Render interactive Task Studio UI" })
  home(): Response {
    // Edit title or accent color for instant browser reload
    const html = renderTaskBoardHtml({
      title: "Bunest Live Task Studio",
      subtitle: "@bunest/core + ValidationPipe in your browser",
      accent: "#528bff",
    });
    return new Response(html, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  @Get("/api/tasks", { summary: "List tasks with live stats" })
  list() {
    return {
      tasks: this.tasks.findAll(),
      stats: this.tasks.stats(),
    };
  }

  @Post("/api/tasks", {
    summary: "Create a validated task",
    responses: { 201: "Task created", 400: "Validation failed" },
  })
  create(@Body() dto: CreateTaskDto) {
    console.log("[AppController] created task:", dto.title);
    return this.tasks.create(dto);
  }

  @Patch("/api/tasks/:id/toggle", {
    summary: "Toggle task completion",
    responses: { 404: "Task not found" },
  })
  toggle(@Param("id", ParseIntPipe) id: number) {
    return this.tasks.toggle(id);
  }

  @Delete("/api/tasks/:id", {
    summary: "Delete a task",
    status: HttpStatus.NO_CONTENT,
    responses: { 204: "Deleted", 404: "Task not found" },
  })
  remove(@Param("id", ParseIntPipe) id: number): void {
    this.tasks.remove(id);
  }
}
`,
      },
      {
        path: "create-task.dto.ts",
        content: `import { Prop } from "@bunest/validation";

export class CreateTaskDto {
  @Prop({
    minLength: 2,
    maxLength: 60,
    description: "Task headline (2-60 chars)",
    example: "Live-code Bunest in Monaco",
  })
  title: string;

  @Prop({
    optional: true,
    enum: ["low", "normal", "high"],
    description: "Task priority level",
    example: "high",
  })
  priority?: "low" | "normal" | "high";
}
`,
      },
      {
        path: "tasks.service.ts",
        content: `import { Injectable, NotFoundException } from "@bunest/core";
import type { CreateTaskDto } from "./create-task.dto";

export interface BoardTask {
  id: number;
  title: string;
  priority: "low" | "normal" | "high";
  done: boolean;
}

@Injectable()
export class TasksService {
  private seq = 3;
  private items: BoardTask[] = [
    { id: 1, title: "Edit app.controller.ts for instant reload", priority: "high", done: true },
    { id: 2, title: "Click 'Test 400 validation' to test ValidationPipe", priority: "high", done: false },
    { id: 3, title: "Open Pipeline tab after clicking any action", priority: "normal", done: false },
  ];

  findAll(): BoardTask[] {
    return this.items;
  }

  stats() {
    const done = this.items.filter((t) => t.done).length;
    return { total: this.items.length, done, open: this.items.length - done };
  }

  create(dto: CreateTaskDto): BoardTask {
    const task: BoardTask = {
      id: ++this.seq,
      title: dto.title.trim(),
      priority: dto.priority ?? "normal",
      done: false,
    };
    this.items = [task, ...this.items];
    return task;
  }

  toggle(id: number): BoardTask {
    const task = this.items.find((t) => t.id === id);
    if (!task) throw new NotFoundException("Task #" + id + " not found");
    task.done = !task.done;
    return task;
  }

  remove(id: number): void {
    const idx = this.items.findIndex((t) => t.id === id);
    if (idx === -1) throw new NotFoundException("Task #" + id + " not found");
    this.items.splice(idx, 1);
  }
}
`,
      },
      {
        path: "ui.template.ts",
        content: `export interface TaskBoardTemplateOptions {
  title: string;
  subtitle: string;
  accent: string;
}

export function renderTaskBoardHtml(opts: TaskBoardTemplateOptions): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="en"><head><meta charset="utf-8" />',
    "<style>",
    ":root { --acc: " + opts.accent + "; --ok: #50a14f; --chk-fg: #ffffff; --err: #c93c37; --bg: #ffffff; --surface: #f8f9fb; --line: rgba(56,58,66,.1); --fg: #2b2d36; --mut: #7a7d87; }",
    "[data-theme='dark'] { --ok: #98c379; --chk-fg: #1b1f27; --err: #e06c75; --bg: #23272e; --surface: #282c34; --line: rgba(255,255,255,.07); --fg: #d7dae0; --mut: #7f848e; }",
    "* { box-sizing: border-box; }",
    "body { margin: 0; min-height: 100vh; background: var(--bg); color: var(--fg); font: 13.5px/1.5 'Inter', 'Segoe UI Variable', -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased; }",
    ".wrap { max-width: 520px; margin: 0 auto; padding: 28px 24px; }",
    ".head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }",
    "h1 { margin: 0; font-size: 17px; font-weight: 650; letter-spacing: -.02em; color: var(--fg); }",
    ".count { font-size: 12px; color: var(--mut); font-variant-numeric: tabular-nums; white-space: nowrap; }",
    ".sub { margin: 4px 0 14px; color: var(--mut); font-size: 12.5px; line-height: 1.45; }",
    ".prog { height: 2px; border-radius: 999px; background: var(--line); overflow: hidden; margin-bottom: 20px; }",
    ".prog > span { display: block; height: 100%; width: 0%; background: var(--acc); transition: width .24s ease; }",
    ".composer { display: flex; align-items: center; gap: 6px; padding: 4px 4px 4px 12px; border-radius: 9px; background: var(--surface); border: 1px solid var(--line); margin-bottom: 14px; transition: border-color .15s; }",
    ".composer:focus-within { border-color: color-mix(in srgb, var(--acc) 60%, var(--line)); }",
    "input, select { background: transparent; color: var(--fg); border: 0; font: inherit; outline: none; }",
    "input { flex: 1; min-width: 0; font-size: 13px; padding: 5px 0; }",
    "input::placeholder { color: var(--mut); opacity: .85; }",
    "select { color: var(--mut); font-size: 12px; padding: 4px 6px; border-radius: 6px; cursor: pointer; }",
    "select:hover, select:focus { color: var(--fg); background: color-mix(in srgb, var(--fg) 5%, transparent); }",
    "select option { background: var(--surface); color: var(--fg); }",
    "button { border: 0; font: inherit; cursor: pointer; }",
    ".btn-add { height: 28px; padding: 0 13px; border-radius: 6px; background: var(--acc); color: #ffffff; font-size: 12.5px; font-weight: 600; transition: filter .14s; }",
    ".btn-add:hover { filter: brightness(1.07); }",
    ".alert { display: none; margin-bottom: 12px; padding: 8px 11px; border-radius: 8px; background: color-mix(in srgb, var(--err) 9%, transparent); border: 1px solid color-mix(in srgb, var(--err) 28%, transparent); color: var(--err); font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.45; }",
    ".alert.show { display: block; }",
    ".list { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }",
    ".item { display: flex; align-items: center; gap: 11px; padding: 11px 14px; transition: background .12s; }",
    ".item + .item { border-top: 1px solid var(--line); }",
    ".item:hover { background: color-mix(in srgb, var(--fg) 3%, transparent); }",
    ".item.done .title { text-decoration: line-through; color: var(--mut); }",
    ".chk-btn { width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 1.5px solid color-mix(in srgb, var(--mut) 65%, transparent); background: transparent; color: transparent; display: inline-flex; align-items: center; justify-content: center; font-size: 10.5px; line-height: 1; flex-shrink: 0; transition: border-color .15s, background .15s, color .15s; }",
    ".chk-btn:hover { border-color: var(--acc); }",
    ".item.done .chk-btn { border-color: var(--ok); background: var(--ok); color: var(--chk-fg); }",
    ".title { flex: 1; min-width: 0; font-size: 13px; font-weight: 450; color: var(--fg); line-height: 1.4; }",
    ".dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }",
    ".dot-high { background: #e06c75; }",
    ".dot-normal { background: #61afef; }",
    ".dot-low { background: var(--mut); opacity: .55; }",
    ".del { width: 22px; height: 22px; padding: 0; border-radius: 5px; background: transparent; color: var(--mut); font-size: 15px; line-height: 1; opacity: 0; display: inline-flex; align-items: center; justify-content: center; transition: opacity .12s, color .12s, background .12s; }",
    ".item:hover .del, .del:focus-visible { opacity: .85; }",
    ".del:hover { opacity: 1; color: var(--err); background: color-mix(in srgb, var(--err) 11%, transparent); }",
    ".empty { padding: 20px 14px; text-align: center; color: var(--mut); font-size: 12.5px; }",
    ".foot { margin-top: 14px; padding: 2px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 11.5px; color: var(--mut); }",
    ".foot-links { display: inline-flex; align-items: center; gap: 7px; flex-wrap: wrap; }",
    ".link-btn, .link-a { background: transparent; padding: 0; color: var(--mut); font-size: 11.5px; text-decoration: none; transition: color .14s; }",
    ".link-btn:hover, .link-a:hover { color: var(--fg); }",
    ".sep { opacity: .45; }",
    ".meta { font-size: 11px; color: var(--mut); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: nowrap; }",
    "</style></head><body>",
    '<div class="wrap">',
    '  <div class="head">',
    "    <h1>" + opts.title + "</h1>",
    '    <span id="st-summary" class="count">1 / 3 done</span>',
    "  </div>",
    '  <p class="sub">' + opts.subtitle + "</p>",
    '  <div class="prog"><span id="st-bar"></span></div>',
    '  <form id="add-form" class="composer">',
    '    <input id="task-title" name="title" placeholder="Add a task..." autocomplete="off" />',
    '    <select id="task-prio" name="priority" aria-label="Priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select>',
    '    <button type="submit" class="btn-add">Add</button>',
    "  </form>",
    '  <div id="err-box" class="alert"></div>',
    '  <div id="task-list" class="list"></div>',
    '  <div class="foot">',
    '    <div class="foot-links">',
    '      <button type="button" id="btn-bad" class="link-btn">Test 400 validation</button>',
    '      <span class="sep">&middot;</span>',
    '      <a href="/api/tasks" class="link-a">Inspect JSON</a>',
    "    </div>",
    '    <span id="api-meta" class="meta">GET /api/tasks &middot; 200</span>',
    "  </div>",
    "</div>",
    "<script>",
    "const listEl = document.getElementById('task-list');",
    "const errBox = document.getElementById('err-box');",
    "const apiMeta = document.getElementById('api-meta');",
    "function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }",
    "function showErr(msg) { errBox.textContent = msg; errBox.classList.toggle('show', Boolean(msg)); }",
    "function setMeta(method, path, status) { apiMeta.textContent = method + ' ' + path + ' \\u00b7 ' + status; }",
    "async function refresh() {",
    "  const res = await fetch('/api/tasks');",
    "  const data = await res.json();",
    "  setMeta('GET', '/api/tasks', res.status);",
    "  document.getElementById('st-summary').textContent = data.stats.done + ' / ' + data.stats.total + ' done';",
    "  const pct = data.stats.total ? Math.round((data.stats.done / data.stats.total) * 100) : 0;",
    "  document.getElementById('st-bar').style.width = pct + '%';",
    "  if (!data.tasks.length) { listEl.innerHTML = '<div class=\\"empty\\">All clear. Add a task above.</div>'; return; }",
    "  listEl.innerHTML = data.tasks.map(function(t) {",
    "    return '<div class=\\"item' + (t.done ? ' done' : '') + '\\">' +",
    "      '<button type=\\"button\\" class=\\"chk-btn\\" data-toggle=\\"' + t.id + '\\" aria-label=\\"Toggle task\\">' + (t.done ? '&#10003;' : '') + '</button>' +",
    "      '<span class=\\"title\\">' + esc(t.title) + '</span>' +",
    "      '<span class=\\"dot dot-' + t.priority + '\\" title=\\"Priority: ' + t.priority + '\\"></span>' +",
    "      '<button type=\\"button\\" class=\\"del\\" data-del=\\"' + t.id + '\\" aria-label=\\"Delete task\\">&times;</button>' +",
    "      '</div>';",
    "  }).join('');",
    "}",
    "document.getElementById('add-form').addEventListener('submit', async function(e) {",
    "  e.preventDefault();",
    "  showErr('');",
    "  const input = document.getElementById('task-title');",
    "  const prio = document.getElementById('task-prio').value;",
    "  const res = await fetch('/api/tasks', {",
    "    method: 'POST',",
    "    headers: { 'content-type': 'application/json' },",
    "    body: JSON.stringify({ title: input.value, priority: prio })",
    "  });",
    "  setMeta('POST', '/api/tasks', res.status);",
    "  if (!res.ok) {",
    "    const err = await res.json().catch(function() { return { message: res.statusText }; });",
    "    showErr('HTTP ' + res.status + ' ValidationPipe: ' + JSON.stringify(err.message || err));",
    "    return;",
    "  }",
    "  input.value = '';",
    "  await refresh();",
    "});",
    "document.getElementById('btn-bad').addEventListener('click', async function() {",
    "  const res = await fetch('/api/tasks', {",
    "    method: 'POST',",
    "    headers: { 'content-type': 'application/json' },",
    "    body: JSON.stringify({ title: 'A', role: 'admin' })",
    "  });",
    "  setMeta('POST', '/api/tasks', res.status);",
    "  const err = await res.json();",
    "  showErr('Blocked by ValidationPipe (HTTP ' + res.status + '): ' + JSON.stringify(err.message || err));",
    "});",
    "listEl.addEventListener('click', async function(e) {",
    "  const t = e.target.closest('button');",
    "  if (!t || !t.dataset) return;",
    "  if (t.dataset.toggle) {",
    "    const res = await fetch('/api/tasks/' + t.dataset.toggle + '/toggle', { method: 'PATCH' });",
    "    setMeta('PATCH', '/api/tasks/' + t.dataset.toggle + '/toggle', res.status);",
    "    await refresh();",
    "  } else if (t.dataset.del) {",
    "    const res = await fetch('/api/tasks/' + t.dataset.del, { method: 'DELETE' });",
    "    setMeta('DELETE', '/api/tasks/' + t.dataset.del, res.status);",
    "    await refresh();",
    "  }",
    "});",
    "refresh();",
    "</script></body></html>",
  ].join("\\n");
}
`,
      },
      {
        path: "app.module.ts",
        content: `import { Module, type BunestApplication } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { AppController } from "./app.controller";
import { TasksService } from "./tasks.service";

@Module({
  controllers: [AppController],
  providers: [TasksService],
})
export class AppModule {}

export function configureApp(app: BunestApplication) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
}
`,
      },
    ],
    scenarios: [
      {
        id: "open-app",
        label: { en: "GET / (Live HTML App)", vi: "GET / (Mở Web App)" },
        badge: "ok",
        request: { method: "GET", path: "/" },
      },
      {
        id: "list-api",
        label: { en: "GET /api/tasks (JSON)", vi: "GET /api/tasks (JSON)" },
        badge: "ok",
        request: { method: "GET", path: "/api/tasks" },
      },
      {
        id: "create-task",
        label: { en: "POST /api/tasks (Valid 201)", vi: "POST /api/tasks (Hợp lệ 201)" },
        badge: "ok",
        request: {
          method: "POST",
          path: "/api/tasks",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "Ship Monaco + Browser Demo", priority: "high" }, null, 2),
        },
      },
      {
        id: "invalid-task",
        label: { en: "POST /api/tasks (Invalid 400)", vi: "POST /api/tasks (Lỗi 400)" },
        badge: "err",
        request: {
          method: "POST",
          path: "/api/tasks",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "A", role: "admin" }, null, 2),
        },
      },
    ],
  },
  {
    id: "tsx-extensions-lab",
    title: {
      en: "TSX + CSS / JSON / .env",
      vi: "TSX + CSS / JSON / .env",
    },
    subtitle: {
      en: "Server-rendered TSX components, TypeScript 5 satisfies, .css/.json/.env imports, and @bunest/security JWT.",
      vi: "Viết component TSX render thẳng HTML, dùng satisfies TS 5, import .css/.json/.env và ký JWT bằng @bunest/security.",
    },
    badge: "TSX + EXT",
    defaultTab: "preview",
    files: [
      {
        path: "app.tsx",
        content: `import { Controller, Get } from "@bunest/core";
import { JwtService } from "@bunest/security";
import css from "./styles.css";
import theme from "./theme.json";

interface FeatureItem {
  readonly badge: string;
  readonly title: string;
  readonly detail: string;
}

const FEATURES = [
  { badge: "TS 5.9", title: "Full TypeScript Syntax", detail: "satisfies, generics, decorators, namespaces & TSX" },
  { badge: "ASSETS", title: "Multi-Extension Imports", detail: "Direct import of styles.css, theme.json & .env" },
  { badge: "JWT", title: "@bunest/security Ready", detail: "Real HS256 JWT signing & verification in browser" },
] as const satisfies readonly FeatureItem[];

function FeatureCard(props: { item: FeatureItem }) {
  return (
    <article className="card">
      <span className="tag">{props.item.badge}</span>
      <h3>{props.item.title}</h3>
      <p>{props.item.detail}</p>
    </article>
  );
}

@Controller("/", { tag: "tsx-studio" })
export class AppController {
  constructor(private readonly jwt: JwtService) {}

  @Get("/", { summary: "Render live TSX page with imported CSS, JSON & .env" })
  home() {
    const appTitle = process.env.APP_TITLE ?? "Bunest TSX Studio";
    const envBadge = process.env.FEATURE_BADGE ?? "TS 5.9 + Extensions";

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <style>{css}</style>
        </head>
        <body>
          <main className="page">
            <header className="head">
              <div>
                <span className="eyebrow">{envBadge}</span>
                <h1>{appTitle}</h1>
                <p className="lead">{theme.tagline}</p>
              </div>
              <span className="chip" style={{ borderColor: theme.accent, color: theme.accent }}>
                {theme.version}
              </span>
            </header>

            <section className="grid">
              {FEATURES.map((item) => (
                <FeatureCard item={item} />
              ))}
            </section>

            <section className="panel">
              <div className="panel-row">
                <strong>Live @bunest/security JWT Demo</strong>
                <div className="btn-row">
                  <button id="btn-jwt" type="button" className="btn">Sign Live JWT</button>
                  <a href="/api/config" className="link">Inspect /api/config &rarr;</a>
                </div>
              </div>
              <pre id="jwt-out" className="out">Click "Sign Live JWT" to call GET /api/token through Bunest...</pre>
            </section>
          </main>
          <script>
            {"document.getElementById('btn-jwt').addEventListener('click', async function() { const r = await fetch('/api/token'); const j = await r.json(); document.getElementById('jwt-out').textContent = JSON.stringify(j, null, 2); });"}
          </script>
        </body>
      </html>
    );
  }

  @Get("/api/token", { summary: "Sign & verify a real JWT using @bunest/security" })
  async signDemoToken() {
    const token = await this.jwt.sign({
      sub: "dev_42",
      role: "architect",
      studio: process.env.APP_TITLE ?? "Bunest TSX Studio",
    });
    const verified = await this.jwt.verify(token);
    return { token, verified };
  }

  @Get("/api/config", { summary: "Inspect imported theme.json & .env variables" })
  getConfig() {
    return {
      env: {
        APP_TITLE: process.env.APP_TITLE,
        FEATURE_BADGE: process.env.FEATURE_BADGE,
      },
      theme,
      featuresCount: FEATURES.length,
    };
  }
}
`,
      },
      {
        path: "styles.css",
        content: `:root {
  --bg: #ffffff;
  --card: #f8f9fb;
  --line: rgba(56, 58, 66, 0.1);
  --fg: #2b2d36;
  --mut: #7a7d87;
  --acc: #e0234e;
}

[data-theme="dark"] {
  --bg: #23272e;
  --card: #282c34;
  --line: rgba(255, 255, 255, 0.07);
  --fg: #d7dae0;
  --mut: #7f848e;
  --acc: #61afef;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  padding: 26px 22px;
  min-height: 100vh;
  background: var(--bg);
  color: var(--fg);
  font: 13.5px/1.55 Inter, system-ui, -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
}

.page { max-width: 600px; margin: 0 auto; }

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--mut);
}

h1 { margin: 4px 0 0; font-size: 18px; font-weight: 650; letter-spacing: -0.02em; }
.lead { margin: 4px 0 0; color: var(--mut); font-size: 12.5px; }

.chip {
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--line);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.card {
  padding: 13px 14px;
  border-radius: 9px;
  background: var(--card);
  border: 1px solid var(--line);
}

.tag {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--acc) 13%, transparent);
  color: var(--acc);
  font-size: 10px;
  font-weight: 700;
}

.card h3 { margin: 8px 0 4px; font-size: 13.5px; font-weight: 600; }
.card p { margin: 0; color: var(--mut); font-size: 12px; line-height: 1.45; }

.panel {
  padding: 14px;
  border-radius: 9px;
  background: var(--card);
  border: 1px solid var(--line);
}

.panel-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 13px;
}

.btn-row { display: flex; align-items: center; gap: 10px; }

.btn {
  border: 0;
  border-radius: 6px;
  padding: 6px 12px;
  background: #528bff;
  color: #fff;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.btn:hover { filter: brightness(1.07); }

.link { color: var(--mut); font-size: 12px; text-decoration: none; }
.link:hover { color: var(--fg); }

.out {
  margin: 0;
  padding: 10px 12px;
  border-radius: 7px;
  background: rgba(56, 58, 66, 0.04);
  border: 1px solid var(--line);
  font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}

[data-theme="dark"] .out { background: #1e2228; }
`,
      },
      {
        path: "theme.json",
        content: `{
  "version": "TS 5.9 + TSX",
  "accent": "#61afef",
  "tagline": "Edit app.tsx, styles.css, theme.json, or .env and watch live reload!"
}
`,
      },
      {
        path: ".env",
        content: `# Auto-loaded into process.env before Bunest boots!
APP_TITLE=Bunest TSX + Extensions Studio
FEATURE_BADGE=TS 5.9 • TSX • CSS • JSON • .ENV
JWT_SECRET=bunest-playground-demo-secret-key
`,
      },
      {
        path: "app.module.ts",
        content: `import { Module } from "@bunest/core";
import { JwtService } from "@bunest/security";
import { AppController } from "./app";

@Module({
  controllers: [AppController],
  providers: [
    {
      provide: JwtService,
      useFactory: () =>
        new JwtService({
          secret: process.env.JWT_SECRET ?? "bunest-demo-secret",
          expiresIn: "1h",
        }),
    },
  ],
})
export class AppModule {}
`,
      },
    ],
    scenarios: [
      {
        id: "open-app",
        label: { en: "GET / (Live TSX Page)", vi: "GET / (Trang TSX Live)" },
        badge: "ok",
        request: { method: "GET", path: "/" },
      },
      {
        id: "sign-jwt",
        label: { en: "GET /api/token (JWT)", vi: "GET /api/token (Ký JWT)" },
        badge: "ok",
        request: { method: "GET", path: "/api/token" },
      },
      {
        id: "get-config",
        label: { en: "GET /api/config (JSON+.env)", vi: "GET /api/config (JSON+.env)" },
        badge: "ok",
        request: { method: "GET", path: "/api/config" },
      },
    ],
  },
  {
    id: "pipeline-xray",
    title: {
      en: "11-Stage Pipeline X-Ray",
      vi: "Pipeline X-Ray (11 bước)",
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
      en: "@Prop & Live OpenAPI 3.1",
      vi: "@Prop & Live OpenAPI 3.1",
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
      en: "Fail-Fast DI Lab (ADR-012)",
      vi: "Fail-Fast DI Lab (ADR-012)",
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
      en: "Functional Routes (ADR-011)",
      vi: "Functional Routes (ADR-011)",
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
