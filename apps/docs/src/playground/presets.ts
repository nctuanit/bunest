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
      en: "Live Full-Stack Web App (Browser Demo)",
      vi: "Web App Full-Stack Trực Tiếp (Browser Demo)",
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
        content: `import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from "@bunest/core";
import { CreateTaskDto } from "./create-task.dto";
import { TasksService } from "./tasks.service";
import { renderTaskBoardHtml } from "./ui.template";

@Controller("/", { tag: "task-studio" })
export class AppController {
  constructor(private readonly tasks: TasksService) {}

  @Get("/", { summary: "Render interactive Task Studio UI" })
  home(): Response {
    // Live-code right here! Change title or accent color and watch the browser update:
    const html = renderTaskBoardHtml({
      title: "Bunest Live Task Studio",
      subtitle: "Real @bunest/core + ValidationPipe running in your browser",
      accent: "#61afef",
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
    { id: 1, title: "Edit app.controller.ts in Monaco for instant reload", priority: "high", done: true },
    { id: 2, title: "Click 'Test 400 Validation' to inspect ValidationPipe", priority: "high", done: false },
    { id: 3, title: "Open Pipeline X-Ray tab after clicking any button", priority: "normal", done: false },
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
    ":root { --acc: " + opts.accent + "; --ok: #50a14f; --err: #e45649; --bg: #fafafa; --bg-glow: rgba(64,120,242,.09); --card: #ffffff; --card-2: #f3f4f7; --line: rgba(56,58,66,.12); --fg: #383a42; --mut: #84868f; --shadow: 0 2px 10px rgba(30,35,50,.05); }",
    "[data-theme='dark'] { --ok: #98c379; --err: #e06c75; --bg: #282c34; --bg-glow: rgba(97,175,239,.13); --card: #21252b; --card-2: #2c313c; --line: rgba(255,255,255,.08); --fg: #d7dae0; --mut: #7f848e; --shadow: 0 6px 20px rgba(0,0,0,.22); }",
    "* { box-sizing: border-box; }",
    "body { margin: 0; padding: 22px 18px 28px; min-height: 100vh; background: radial-gradient(560px 220px at 50% -40px, var(--bg-glow), transparent 72%), var(--bg); color: var(--fg); font: 13.5px/1.5 'Inter', 'Segoe UI Variable', -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased; }",
    ".wrap { max-width: 580px; margin: 0 auto; }",
    ".hero { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; }",
    "h1 { margin: 0; font-size: 20px; font-weight: 750; letter-spacing: -.025em; }",
    ".sub { margin: 3px 0 0; color: var(--mut); font-size: 12.5px; }",
    ".pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: color-mix(in srgb, var(--ok) 13%, transparent); border: 1px solid color-mix(in srgb, var(--ok) 34%, transparent); color: var(--ok); font-size: 10px; font-weight: 800; letter-spacing: .06em; white-space: nowrap; }",
    ".pill-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 8px var(--ok); }",
    ".summary { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; margin-bottom: 14px; box-shadow: var(--shadow); }",
    ".stats { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }",
    ".stat-group { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }",
    ".stat { display: inline-flex; align-items: baseline; gap: 6px; }",
    ".stat span { font-size: 11px; font-weight: 600; color: var(--mut); }",
    ".stat strong { font-size: 16px; font-weight: 750; color: var(--fg); font-variant-numeric: tabular-nums; }",
    ".pct { font-size: 11.5px; font-weight: 700; color: var(--acc); font-family: ui-monospace, Menlo, Consolas, monospace; }",
    ".prog { height: 5px; border-radius: 999px; background: var(--card-2); overflow: hidden; }",
    ".prog > span { display: block; height: 100%; width: 0%; border-radius: 999px; background: linear-gradient(90deg, var(--acc), var(--ok)); transition: width .28s ease; }",
    ".composer { display: flex; gap: 6px; padding: 5px; border-radius: 12px; background: var(--card); border: 1px solid var(--line); box-shadow: var(--shadow); margin-bottom: 10px; transition: border-color .15s, box-shadow .15s; }",
    ".composer:focus-within { border-color: var(--acc); box-shadow: 0 0 0 3px color-mix(in srgb, var(--acc) 16%, transparent); }",
    "input, select { background: transparent; color: var(--fg); border: 0; border-radius: 8px; padding: 7px 10px; font: inherit; outline: none; }",
    "input { flex: 1; min-width: 0; }",
    "select { background: var(--card-2); font-size: 12px; font-weight: 600; cursor: pointer; }",
    "select option { background: var(--card); color: var(--fg); }",
    "button { border: 0; border-radius: 8px; padding: 7px 14px; font: inherit; font-weight: 600; cursor: pointer; transition: filter .14s, transform .1s, border-color .14s, background .14s; }",
    "button:active { transform: scale(.98); }",
    ".btn-primary { background: linear-gradient(135deg, #528bff, var(--acc)); color: #fff; box-shadow: 0 2px 10px color-mix(in srgb, var(--acc) 32%, transparent); }",
    ".btn-primary:hover { filter: brightness(1.06); }",
    ".btn-ghost { background: var(--card); color: var(--mut); border: 1px solid var(--line); padding: 5px 10px; font-size: 11.5px; }",
    ".btn-ghost:hover { color: var(--fg); border-color: var(--acc); }",
    ".actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin-bottom: 12px; }",
    ".actions a { color: var(--acc); font-size: 12px; font-weight: 600; text-decoration: none; margin-left: auto; }",
    ".actions a:hover { text-decoration: underline; }",
    ".alert { display: none; margin-bottom: 12px; padding: 9px 12px; border-radius: 10px; background: color-mix(in srgb, var(--err) 11%, transparent); border: 1px solid color-mix(in srgb, var(--err) 36%, transparent); color: var(--err); font-size: 12px; font-family: ui-monospace, Menlo, Consolas, monospace; }",
    ".alert.show { display: block; }",
    ".list { display: flex; flex-direction: column; gap: 7px; }",
    ".item { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 11px; background: var(--card); border: 1px solid var(--line); box-shadow: var(--shadow); transition: border-color .15s, background .15s; }",
    ".item:hover { border-color: color-mix(in srgb, var(--acc) 38%, var(--line)); }",
    ".item.done .title { text-decoration: line-through; color: var(--mut); }",
    ".chk-btn { width: 20px; height: 20px; padding: 0; border-radius: 6px; border: 1.5px solid var(--mut); background: transparent; color: transparent; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; flex-shrink: 0; }",
    ".chk-btn:hover { border-color: var(--acc); }",
    ".item.done .chk-btn { border-color: var(--ok); background: var(--ok); color: #181a1f; }",
    ".title { flex: 1; font-size: 13px; font-weight: 500; min-width: 0; }",
    ".prio { font-size: 9.5px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; padding: 2px 8px; border-radius: 999px; }",
    ".prio-high { background: color-mix(in srgb, var(--err) 15%, transparent); color: var(--err); }",
    ".prio-normal { background: color-mix(in srgb, var(--acc) 15%, transparent); color: var(--acc); }",
    ".prio-low { background: var(--card-2); color: var(--mut); }",
    ".del { background: transparent; color: var(--mut); padding: 2px 6px; font-size: 15px; opacity: .45; }",
    ".item:hover .del { opacity: 1; }",
    ".del:hover { color: var(--err); background: color-mix(in srgb, var(--err) 12%, transparent); }",
    ".foot { margin-top: 14px; padding: 8px 12px; border-radius: 9px; background: var(--card); border: 1px solid var(--line); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--mut); font-family: ui-monospace, Menlo, Consolas, monospace; }",
    ".foot strong { color: var(--ok); font-weight: 700; }",
    "</style></head><body>",
    '<div class="wrap">',
    '  <div class="hero">',
    "    <div><h1>" + opts.title + '</h1><p class="sub">' + opts.subtitle + "</p></div>",
    '    <span class="pill"><span class="pill-dot"></span>LIVE BUNEST</span>',
    "  </div>",
    '  <div class="summary">',
    '    <div class="stats">',
    '      <div class="stat-group">',
    '        <div class="stat"><strong id="st-total">-</strong><span>Total</span></div>',
    '        <div class="stat"><strong id="st-open">-</strong><span>Open</span></div>',
    '        <div class="stat"><strong id="st-done">-</strong><span>Done</span></div>',
    "      </div>",
    '      <span id="st-pct" class="pct">0%</span>',
    "    </div>",
    '    <div class="prog"><span id="st-bar"></span></div>',
    "  </div>",
    '  <form id="add-form" class="composer">',
    '    <input id="task-title" name="title" placeholder="Add a new task (min 2 chars)..." autocomplete="off" />',
    '    <select id="task-prio" name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select>',
    '    <button type="submit" class="btn-primary">Add</button>',
    "  </form>",
    '  <div class="actions">',
    '    <button type="button" id="btn-bad" class="btn-ghost">Test 400 Validation</button>',
    '    <button type="button" id="btn-reload" class="btn-ghost">Reload /api/tasks</button>',
    '    <a href="/api/tasks">Inspect JSON API &rarr;</a>',
    "  </div>",
    '  <div id="err-box" class="alert"></div>',
    '  <div id="task-list" class="list"></div>',
    '  <div class="foot"><span>API Bridge</span><span id="api-meta">Connecting...</span></div>',
    "</div>",
    "<script>",
    "const listEl = document.getElementById('task-list');",
    "const errBox = document.getElementById('err-box');",
    "const apiMeta = document.getElementById('api-meta');",
    "function showErr(msg) { errBox.textContent = msg; errBox.classList.toggle('show', Boolean(msg)); }",
    "function setMeta(method, path, status, ms) { apiMeta.innerHTML = '<strong>' + status + '</strong> ' + method + ' ' + path + ' &middot; ' + ms + 'ms'; }",
    "async function refresh() {",
    "  const t0 = performance.now();",
    "  const res = await fetch('/api/tasks');",
    "  const ms = Math.max(1, Math.round(performance.now() - t0));",
    "  const data = await res.json();",
    "  setMeta('GET', '/api/tasks', res.status, ms);",
    "  document.getElementById('st-total').textContent = data.stats.total;",
    "  document.getElementById('st-open').textContent = data.stats.open;",
    "  document.getElementById('st-done').textContent = data.stats.done;",
    "  const pct = data.stats.total ? Math.round((data.stats.done / data.stats.total) * 100) : 0;",
    "  document.getElementById('st-pct').textContent = pct + '%';",
    "  document.getElementById('st-bar').style.width = pct + '%';",
    "  listEl.innerHTML = data.tasks.map(function(t) {",
    "    return '<div class=\\"item' + (t.done ? ' done' : '') + '\\">' +",
    "      '<button type=\\"button\\" class=\\"chk-btn\\" data-toggle=\\"' + t.id + '\\" aria-label=\\"Toggle task\\">' + (t.done ? '&#10003;' : '') + '</button>' +",
    "      '<span class=\\"title\\">' + t.title.replace(/</g, '&lt;') + '</span>' +",
    "      '<span class=\\"prio prio-' + t.priority + '\\">' + t.priority + '</span>' +",
    "      '<button type=\\"button\\" class=\\"del\\" data-del=\\"' + t.id + '\\" aria-label=\\"Delete task\\">&times;</button>' +",
    "      '</div>';",
    "  }).join('');",
    "}",
    "document.getElementById('add-form').addEventListener('submit', async function(e) {",
    "  e.preventDefault();",
    "  showErr('');",
    "  const input = document.getElementById('task-title');",
    "  const prio = document.getElementById('task-prio').value;",
    "  const t0 = performance.now();",
    "  const res = await fetch('/api/tasks', {",
    "    method: 'POST',",
    "    headers: { 'content-type': 'application/json' },",
    "    body: JSON.stringify({ title: input.value, priority: prio })",
    "  });",
    "  setMeta('POST', '/api/tasks', res.status, Math.max(1, Math.round(performance.now() - t0)));",
    "  if (!res.ok) {",
    "    const err = await res.json().catch(function() { return { message: res.statusText }; });",
    "    showErr('HTTP ' + res.status + ' ValidationPipe: ' + JSON.stringify(err.message || err));",
    "    return;",
    "  }",
    "  input.value = '';",
    "  await refresh();",
    "});",
    "document.getElementById('btn-bad').addEventListener('click', async function() {",
    "  const t0 = performance.now();",
    "  const res = await fetch('/api/tasks', {",
    "    method: 'POST',",
    "    headers: { 'content-type': 'application/json' },",
    "    body: JSON.stringify({ title: 'A', role: 'admin' })",
    "  });",
    "  setMeta('POST', '/api/tasks', res.status, Math.max(1, Math.round(performance.now() - t0)));",
    "  const err = await res.json();",
    "  showErr('Blocked by ValidationPipe (HTTP ' + res.status + '): ' + JSON.stringify(err.message || err));",
    "});",
    "document.getElementById('btn-reload').addEventListener('click', function() { showErr(''); refresh(); });",
    "listEl.addEventListener('click', async function(e) {",
    "  const t = e.target.closest('button');",
    "  if (!t || !t.dataset) return;",
    "  if (t.dataset.toggle) {",
    "    const t0 = performance.now();",
    "    const res = await fetch('/api/tasks/' + t.dataset.toggle + '/toggle', { method: 'PATCH' });",
    "    setMeta('PATCH', '/api/tasks/' + t.dataset.toggle + '/toggle', res.status, Math.max(1, Math.round(performance.now() - t0)));",
    "    await refresh();",
    "  } else if (t.dataset.del) {",
    "    const t0 = performance.now();",
    "    const res = await fetch('/api/tasks/' + t.dataset.del, { method: 'DELETE' });",
    "    setMeta('DELETE', '/api/tasks/' + t.dataset.del, res.status, Math.max(1, Math.round(performance.now() - t0)));",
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
      en: "Full Syntax & Extensions (TSX + CSS + JSON + .env)",
      vi: "Đa Cú Pháp & Extensions (TSX + CSS + JSON + .env)",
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
  --bg: #f8fafc;
  --card: #ffffff;
  --line: #e2e8f0;
  --fg: #0f172a;
  --mut: #64748b;
  --acc: #e0234e;
}

[data-theme="dark"] {
  --bg: #282c34;
  --card: #21252b;
  --line: #323842;
  --fg: #d7dae0;
  --mut: #7f848e;
  --acc: #61afef;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  padding: 24px 20px;
  min-height: 100vh;
  background: var(--bg);
  color: var(--fg);
  font: 14px/1.55 Inter, system-ui, -apple-system, sans-serif;
}

.page { max-width: 680px; margin: 0 auto; }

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
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--acc);
}

h1 { margin: 4px 0 0; font-size: 22px; letter-spacing: -0.025em; }
.lead { margin: 4px 0 0; color: var(--mut); font-size: 13px; }

.chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--acc);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}

.card {
  padding: 14px;
  border-radius: 12px;
  background: var(--card);
  border: 1px solid var(--line);
}

.tag {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(224, 35, 78, 0.14);
  color: var(--acc);
  font-size: 10px;
  font-weight: 800;
}

.card h3 { margin: 8px 0 4px; font-size: 14px; }
.card p { margin: 0; color: var(--mut); font-size: 12.5px; }

.panel {
  padding: 14px;
  border-radius: 12px;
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
}

.btn-row { display: flex; align-items: center; gap: 10px; }

.btn {
  border: 0;
  border-radius: 8px;
  padding: 7px 13px;
  background: linear-gradient(135deg, var(--acc), #528bff);
  color: #fff;
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.link { color: var(--acc); font-size: 12px; font-weight: 600; text-decoration: none; }
.link:hover { text-decoration: underline; }

.out {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.06);
  border: 1px solid var(--line);
  font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}

[data-theme="dark"] .out { background: #1b1f27; }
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
