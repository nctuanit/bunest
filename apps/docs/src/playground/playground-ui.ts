/**
 * Browser client controller for the Bunest Interactive X-Ray Playground.
 * 100% self-hosted — Monaco TypeScript Editor + Live Browser Demo + X-Ray Inspector.
 */
import {
  buildPreviewErrorSrcDoc,
  buildPreviewSrcDoc,
  type PreviewBridgeFetchReply,
  type PreviewBridgeMessage,
} from "./browser-preview";
import { BunestCodeEditor, highlightTsCode } from "./code-editor";
import {
  layoutLiveDevtoolsGraph,
  layoutPartialErrorGraph,
  renderDiGraphSvg,
  type GraphLayout,
} from "./di-graph-renderer";
import {
  BunestMonacoEditor,
  type MonacoDiagnosticInput,
} from "./monaco-editor";
import {
  PLAYGROUND_PRESETS,
  getPresetById,
  type PlaygroundPreset,
} from "./presets";
import type {
  PlaygroundBootResult,
  PlaygroundConsoleEntry,
  PlaygroundFile,
  PlaygroundHttpRequestInput,
  PlaygroundOpenApiDocument,
  PlaygroundOpenApiOperation,
  PlaygroundOpenApiParameter,
  PlaygroundOpenApiResponse,
  PlaygroundOpenApiSchema,
  PlaygroundPipelineStageEvent,
  PlaygroundRequestResponse,
  PlaygroundRouteDiagnostic,
  PlaygroundWorkerRequest,
  PlaygroundWorkerResponse,
} from "./protocol";
import { decodeShareState, encodeShareState } from "./share-codec";

type Lang = "en" | "vi";
type TabId = "preview" | "pipeline" | "graph" | "routes" | "openapi" | "console";

interface PgCopy {
  readonly runBtn: string;
  readonly running: string;
  readonly resetBtn: string;
  readonly shareBtn: string;
  readonly sharedBtn: string;
  readonly sendBtn: string;
  readonly sending: string;
  readonly newFilePrompt: string;
  readonly headersLabel: string;
  readonly bodyLabel: string;
  readonly tabPipeline: string;
  readonly tabGraph: string;
  readonly tabRoutes: string;
  readonly tabOpenApi: string;
  readonly tabConsole: string;
  readonly replayStart: string;
  readonly replayStop: string;
  readonly stageClickHint: string;
  readonly responseTitle: string;
  readonly pipelineTitle: string;
  readonly noRequestYet: string;
  readonly graphCols: { modules: string; controllers: string; providers: string };
  readonly graphEmpty: string;
  readonly routesEmpty: string;
  readonly openApiEmpty: string;
  readonly consoleEmpty: string;
  readonly clearConsole: string;
  readonly copyJson: string;
  readonly copiedJson: string;
  readonly toggleRawJson: string;
  readonly toggleVisual: string;
  readonly tryRoute: string;
  readonly fastPathLabel: string;
  readonly fallbackLabel: string;
  readonly statusBooting: string;
  readonly statusReady: string;
  readonly statusError: string;
  readonly fixesHeading: string;
  readonly viewErrorDocs: string;
  readonly timeoutError: string;
  readonly presetLabel: string;
  readonly scenarioLabel: string;
  readonly requestMethodLabel: string;
  readonly requestPathLabel: string;
  readonly headersPlaceholder: string;
  readonly bodyPlaceholder: string;
  readonly scopeLabel: string;
  readonly depsLabel: string;
  readonly ownerLabel: string;
  readonly initTimeLabel: string;
}

const COPY: Record<Lang, PgCopy> = {
  en: {
    runBtn: "Run",
    running: "Running…",
    resetBtn: "Reset",
    shareBtn: "Share",
    sharedBtn: "Copied!",
    sendBtn: "Send",
    sending: "Sending…",
    newFilePrompt: "Enter file name (e.g. logger.guard.ts):",
    headersLabel: "Headers",
    bodyLabel: "Body",
    tabPipeline: "Pipeline X-Ray",
    tabGraph: "DI Graph",
    tabRoutes: "Routes",
    tabOpenApi: "OpenAPI 3.1",
    tabConsole: "Console",
    replayStart: "Replay Steps",
    replayStop: "Stop Replay",
    stageClickHint: "Click any stage to inspect live captured data",
    responseTitle: "HTTP Response",
    pipelineTitle: "11-Stage Execution Pipeline Trace (ADR-008)",
    noRequestYet: "Click Send or pick a scenario above to trace a live Bunest request.",
    graphCols: { modules: "MODULES", controllers: "CONTROLLERS", providers: "PROVIDERS" },
    graphEmpty: "Boot the application to inspect its live DI & module graph.",
    routesEmpty: "No compiled HTTP routes found.",
    openApiEmpty: "No OpenAPI operations detected yet. Add @Controller and @Get/@Post decorators.",
    consoleEmpty: "No console or Bunest Logger output yet.",
    clearConsole: "Clear",
    copyJson: "Copy JSON",
    copiedJson: "Copied!",
    toggleRawJson: "Raw JSON",
    toggleVisual: "Visual",
    tryRoute: "Try →",
    fastPathLabel: "FAST PATH • Native Zig",
    fallbackLabel: "FALLBACK • Radix",
    statusBooting: "Compiling & booting Bunest…",
    statusReady: "Ready",
    statusError: "Bootstrap failed",
    fixesHeading: "Actionable fixes (error-catalog.ts)",
    viewErrorDocs: "Open error guide →",
    timeoutError: "Execution exceeded 5s watchdog (possible infinite loop). Worker restarted cleanly.",
    presetLabel: "Interactive Tour",
    scenarioLabel: "Quick Scenarios",
    requestMethodLabel: "HTTP Method",
    requestPathLabel: "Request path",
    headersPlaceholder: "x-api-key: bunest-demo",
    bodyPlaceholder: '{\n  "title": "Hello Bunest"\n}',
    scopeLabel: "Scope",
    depsLabel: "Dependencies",
    ownerLabel: "Module",
    initTimeLabel: "Init time",
  },
  vi: {
    runBtn: "Chạy",
    running: "Đang chạy…",
    resetBtn: "Khôi phục",
    shareBtn: "Chia sẻ",
    sharedBtn: "Đã chép!",
    sendBtn: "Gửi",
    sending: "Đang gửi…",
    newFilePrompt: "Nhập tên file mới (vd: logger.guard.ts):",
    headersLabel: "Headers",
    bodyLabel: "Body",
    tabPipeline: "X-Ray Pipeline",
    tabGraph: "Đồ thị DI",
    tabRoutes: "Routes",
    tabOpenApi: "OpenAPI 3.1",
    tabConsole: "Console",
    replayStart: "Phát lại từng bước",
    replayStop: "Dừng phát lại",
    stageClickHint: "Bấm vào từng chặng để soi dữ liệu thực tế",
    responseTitle: "Phản hồi HTTP",
    pipelineTitle: "Dấu vết Pipeline Thực thi 11 Bước (ADR-008)",
    noRequestYet: "Bấm Gửi hoặc chọn kịch bản nhanh phía trên để theo dõi request thật qua Bunest.",
    graphCols: { modules: "MODULES", controllers: "CONTROLLERS", providers: "PROVIDERS" },
    graphEmpty: "Khởi chạy ứng dụng để xem đồ thị DI & module trực tiếp.",
    routesEmpty: "Chưa có route HTTP nào được biên dịch.",
    openApiEmpty: "Chưa có endpoint OpenAPI nào. Hãy thêm decorator @Controller và @Get/@Post.",
    consoleEmpty: "Chưa có log từ console hoặc Bunest Logger.",
    clearConsole: "Xóa log",
    copyJson: "Chép JSON",
    copiedJson: "Đã chép!",
    toggleRawJson: "JSON gốc",
    toggleVisual: "Trực quan",
    tryRoute: "Thử →",
    fastPathLabel: "FAST PATH • Native Zig",
    fallbackLabel: "FALLBACK • Radix",
    statusBooting: "Đang biên dịch & khởi chạy Bunest…",
    statusReady: "Sẵn sàng",
    statusError: "Lỗi khởi chạy",
    fixesHeading: "Gợi ý khắc phục (error-catalog.ts)",
    viewErrorDocs: "Xem tài liệu mã lỗi →",
    timeoutError: "Thực thi quá 5 giây (nghi vòng lặp vô hạn). Worker đã được khởi động lại an toàn.",
    presetLabel: "Ví dụ tương tác",
    scenarioLabel: "Kịch bản nhanh",
    requestMethodLabel: "Phương thức HTTP",
    requestPathLabel: "Đường dẫn request",
    headersPlaceholder: "x-api-key: bunest-demo",
    bodyPlaceholder: '{\n  "title": "Xin chào Bunest"\n}',
    scopeLabel: "Scope",
    depsLabel: "Phụ thuộc",
    ownerLabel: "Module",
    initTimeLabel: "Thời gian init",
  },
};

function esc(str: string): string {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatJsonPretty(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function parseHeadersText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function stringifyHeaders(headers?: Readonly<Record<string, string>>): string {
  if (!headers) return "";
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function statusClass(code: number): string {
  if (code >= 200 && code < 300) return "is-2xx";
  if (code >= 300 && code < 400) return "is-3xx";
  if (code >= 400 && code < 500) return "is-4xx";
  return "is-5xx";
}

function resolveSchemaRef(
  schema: PlaygroundOpenApiSchema | undefined,
  doc: PlaygroundOpenApiDocument | null,
): { resolved?: PlaygroundOpenApiSchema; name: string } {
  if (!schema) return { resolved: undefined, name: "" };
  if (schema.$ref && doc?.components?.schemas) {
    const name = schema.$ref.split("/").pop() ?? "";
    const target = doc.components.schemas[name];
    return { resolved: target ?? schema, name };
  }
  return { resolved: schema, name: "" };
}

function sampleBodyFromSchema(
  schema: PlaygroundOpenApiSchema | undefined,
  doc: PlaygroundOpenApiDocument | null,
): Record<string, unknown> | undefined {
  const { resolved } = resolveSchemaRef(schema, doc);
  if (!resolved?.properties) return undefined;
  const sample: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(resolved.properties)) {
    if (prop.example !== undefined) {
      sample[key] = prop.example;
    } else if (prop.type === "number" || prop.type === "integer") {
      sample[key] = prop.minimum ?? 1;
    } else if (prop.type === "boolean") {
      sample[key] = false;
    } else if (prop.type === "array") {
      sample[key] = [];
    } else {
      sample[key] = `sample-${key}`;
    }
  }
  return sample;
}

(() => {
  const rootEl = document.getElementById("bn-playground-root");
  if (!rootEl) return;

  const BASE_PATH = (
    document.body.getAttribute("data-base-path") || ""
  ).replace(/\/+$/, "");
  const LANG: Lang =
    document.body.getAttribute("data-lang") === "vi" ? "vi" : "en";
  const T = COPY[LANG];

  const withBase = (p: string): string => {
    if (!BASE_PATH) return p;
    return `${BASE_PATH}${p.startsWith("/") ? p : `/${p}`}`;
  };

  const getCurrentTheme = (): "dark" | "light" =>
    document.documentElement.getAttribute("data-theme") === "dark"
      ? "dark"
      : "light";

  // Theme toggle (syncs docs site theme key, Monaco theme, and Browser Preview theme)
  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const html = document.documentElement;
      const next: "dark" | "light" =
        html.getAttribute("data-theme") === "dark" ? "light" : "dark";
      html.setAttribute("data-theme", next);
      try {
        localStorage.setItem("bunest-docs-theme", next);
      } catch {}
      editorAdapter.setTheme(next);
      refreshPreviewTheme();
    });
  });

  // -------------------------------------------------------------------------
  // Worker Client with 5s Watchdog
  // -------------------------------------------------------------------------
  const WORKER_URL = withBase("/assets/playground-worker.js");
  let worker: Worker | null = null;
  let reqSeq = 0;
  const pending = new Map<
    number,
    {
      resolve: (res: PlaygroundWorkerResponse) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  function respawnWorker(): Worker {
    if (worker) {
      try {
        worker.terminate();
      } catch {}
    }
    const w = new Worker(WORKER_URL);
    w.onmessage = (ev: MessageEvent<PlaygroundWorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      entry.resolve(msg);
    };
    w.onerror = (ev) => {
      for (const [id, entry] of pending.entries()) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(new Error(ev.message || "Worker runtime error"));
      }
    };
    worker = w;
    return w;
  }

  type WorkerRequestPayload =
    | { readonly type: "BOOT"; readonly files: readonly PlaygroundFile[] }
    | { readonly type: "REQUEST"; readonly request: PlaygroundHttpRequestInput }
    | { readonly type: "RESET" };

  function callWorker(
    payload: WorkerRequestPayload,
  ): Promise<PlaygroundWorkerResponse> {
    const w = worker ?? respawnWorker();
    const id = ++reqSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        respawnWorker();
        reject(new Error(T.timeoutError));
      }, 5000);
      pending.set(id, { resolve, reject, timer });
      w.postMessage({ ...payload, id } as PlaygroundWorkerRequest);
    });
  }

  // -------------------------------------------------------------------------
  // Playground State
  // -------------------------------------------------------------------------
  let activePreset: PlaygroundPreset = PLAYGROUND_PRESETS[0]!;
  let files: PlaygroundFile[] = [];
  let activeFilePath = "";
  let activeTab: TabId = "preview";
  let lastBoot: PlaygroundBootResult | null = null;
  let lastHttp: PlaygroundRequestResponse | null = null;
  let selectedStageNum: string = "01";
  let selectedGraphNodeId: string | null = null;
  let openApiRawMode = false;
  let consoleEntries: PlaygroundConsoleEntry[] = [];
  let replayTimer: ReturnType<typeof setInterval> | null = null;
  let replayIndex = -1;
  let bootDebounce: ReturnType<typeof setTimeout> | null = null;
  let isBooting = false;
  let pendingReboot = false;
  let pendingRebootAutoRefresh = false;
  let liveMode = true;

  // Browser Preview State
  const previewChannelToken =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `pg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  let browserHistory: string[] = ["/"];
  let browserHistoryIdx = 0;
  let browserCurrentPath = "/";
  let lastPreviewResponse: {
    method: string;
    path: string;
    status: number;
    headers: Readonly<Record<string, string>>;
    bodyText: string;
  } | null = null;

  // DOM References
  const presetSelect = document.getElementById("pg-preset-select") as HTMLSelectElement;
  const presetDescEl = document.getElementById("pg-preset-desc")!;
  const statusPill = document.getElementById("pg-status-pill")!;
  const liveToggleBtn = document.getElementById("pg-live-toggle") as HTMLButtonElement | null;
  const formatBtn = document.getElementById("pg-format-btn") as HTMLButtonElement | null;
  const runBtn = document.getElementById("pg-run-btn") as HTMLButtonElement;
  const resetBtn = document.getElementById("pg-reset-btn") as HTMLButtonElement;
  const shareBtn = document.getElementById("pg-share-btn") as HTMLButtonElement;
  const quickPatchesBar = document.getElementById("pg-quick-patches")!;
  const fileTabsEl = document.getElementById("pg-file-tabs")!;
  const editorHost = document.getElementById("pg-editor-host")!;
  const cursorPosEl = document.getElementById("pg-cursor-pos")!;
  const compileMetaEl = document.getElementById("pg-compile-meta")!;
  const errorDrawerEl = document.getElementById("pg-error-drawer")!;

  const scenariosBar = document.getElementById("pg-scenarios")!;
  const methodSelect = document.getElementById("pg-http-method") as HTMLSelectElement;
  const pathInput = document.getElementById("pg-http-path") as HTMLInputElement;
  const sendBtn = document.getElementById("pg-http-send") as HTMLButtonElement;
  const toggleExtrasBtn = document.getElementById("pg-toggle-extras") as HTMLButtonElement;
  const extrasPanel = document.getElementById("pg-http-extras")!;
  const headersInput = document.getElementById("pg-http-headers") as HTMLTextAreaElement;
  const bodyInput = document.getElementById("pg-http-body") as HTMLTextAreaElement;

  const browserBackBtn = document.getElementById("pg-browser-back") as HTMLButtonElement | null;
  const browserFwdBtn = document.getElementById("pg-browser-fwd") as HTMLButtonElement | null;
  const browserReloadBtn = document.getElementById("pg-browser-reload") as HTMLButtonElement | null;
  const browserUrlForm = document.getElementById("pg-browser-url-form") as HTMLFormElement | null;
  const browserUrlInput = document.getElementById("pg-browser-url") as HTMLInputElement | null;
  const browserXrayPill = document.getElementById("pg-browser-xray-pill") as HTMLButtonElement | null;
  const previewIframe = document.getElementById("pg-preview-iframe") as HTMLIFrameElement | null;

  const tabButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-pg-tab]"),
  );
  const tabPanels = new Map<TabId, HTMLElement>();
  for (const id of ["preview", "pipeline", "graph", "routes", "openapi", "console"] as TabId[]) {
    const el = document.getElementById(`pg-panel-${id}`);
    if (el) tabPanels.set(id, el);
  }

  // Self-hosted Monaco Editor with automatic lightweight fallback if AMD load fails
  let fallbackEditor: BunestCodeEditor | null = null;
  let monacoEditor: BunestMonacoEditor | null = null;

  const handleEditorContentChange = (changedPath: string, nextVal: string): void => {
    files = files.map((f) =>
      f.path === changedPath ? { ...f, content: nextVal } : f,
    );
    if (!liveMode) return;
    if (bootDebounce) clearTimeout(bootDebounce);
    bootDebounce = setTimeout(() => {
      void bootCurrentProject(true, true);
    }, 380);
  };

  const handleEditorRunShortcut = (): void => {
    if (bootDebounce) clearTimeout(bootDebounce);
    void bootCurrentProject(true, false);
  };

  const editorAdapter = {
    syncFiles(nextFiles: readonly PlaygroundFile[], activePath: string): void {
      if (fallbackEditor) {
        const cur = nextFiles.find((f) => f.path === activePath) ?? nextFiles[0];
        if (cur) fallbackEditor.setValue(cur.content);
        return;
      }
      monacoEditor?.syncFiles(nextFiles, activePath);
    },
    switchFile(path: string, focus = false): void {
      if (fallbackEditor) {
        const cur = files.find((f) => f.path === path);
        if (cur) fallbackEditor.setValue(cur.content);
        return;
      }
      monacoEditor?.switchFile(path, focus);
    },
    setDiagnostics(diags: readonly MonacoDiagnosticInput[]): void {
      if (fallbackEditor) {
        const curErr = diags.find((d) => d.file === activeFilePath);
        fallbackEditor.setErrorLine(curErr ? curErr.line : null);
        return;
      }
      monacoEditor?.setDiagnostics(diags);
    },
    revealLine(filePath: string, line: number, col = 1): void {
      if (fallbackEditor) {
        if (filePath !== activeFilePath) selectFile(filePath);
        fallbackEditor.setErrorLine(line);
        return;
      }
      if (filePath !== activeFilePath && files.some((f) => f.path === filePath)) {
        activeFilePath = filePath;
        renderFileTabs();
      }
      monacoEditor?.revealLine(filePath, line, col);
    },
    setTheme(theme: "dark" | "light"): void {
      monacoEditor?.setTheme(theme);
    },
    formatDocument(): void {
      monacoEditor?.formatDocument();
    },
    layout(): void {
      monacoEditor?.layout();
    },
  };

  monacoEditor = new BunestMonacoEditor({
    container: editorHost,
    basePath: BASE_PATH,
    theme: getCurrentTheme(),
    onChange: handleEditorContentChange,
    onCursorChange: (line, column) => {
      cursorPosEl.textContent = `Ln ${line}, Col ${column}`;
    },
    onRunShortcut: handleEditorRunShortcut,
    onNavigateFile: (filePath, line, col) => {
      if (!files.some((f) => f.path === filePath)) return;
      activeFilePath = filePath;
      renderFileTabs();
      monacoEditor?.switchFile(filePath, true);
      if (line) monacoEditor?.revealLine(filePath, line, col ?? 1);
    },
    onError: (err) => {
      console.warn("[Bunest Playground] Monaco fallback activated:", err.message);
      monacoEditor = null;
      editorHost.innerHTML = "";
      fallbackEditor = new BunestCodeEditor({
        container: editorHost,
        onChange: (nextVal) => handleEditorContentChange(activeFilePath, nextVal),
        onRunShortcut: handleEditorRunShortcut,
        onCursorChange: ({ line, column }) => {
          cursorPosEl.textContent = `Ln ${line}, Col ${column}`;
        },
      });
      const cur = files.find((f) => f.path === activeFilePath) ?? files[0];
      if (cur) fallbackEditor.setValue(cur.content);
    },
  });

  // -------------------------------------------------------------------------
  // Split-pane Horizontal Resize Handle
  // -------------------------------------------------------------------------
  const splitEl = document.getElementById("pg-split");
  const dividerEl = document.getElementById("pg-divider");
  if (splitEl && dividerEl) {
    let dragging = false;
    dividerEl.addEventListener("pointerdown", (e) => {
      dragging = true;
      dividerEl.setPointerCapture(e.pointerId);
      document.body.classList.add("pg-resizing");
    });
    dividerEl.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = splitEl.getBoundingClientRect();
      const pct = Math.min(72, Math.max(28, ((e.clientX - rect.left) / rect.width) * 100));
      splitEl.style.setProperty("--pg-left-col", `${pct.toFixed(1)}%`);
      editorAdapter.layout();
    });
    const endDrag = () => {
      dragging = false;
      document.body.classList.remove("pg-resizing");
      editorAdapter.layout();
    };
    dividerEl.addEventListener("pointerup", endDrag);
    dividerEl.addEventListener("pointercancel", endDrag);
  }

  // -------------------------------------------------------------------------
  // Live Browser Preview Controller (Embedded iframe + Worker Network Bridge)
  // -------------------------------------------------------------------------
  function syncBrowserNavButtons(): void {
    if (browserBackBtn) browserBackBtn.disabled = browserHistoryIdx <= 0;
    if (browserFwdBtn) {
      browserFwdBtn.disabled = browserHistoryIdx >= browserHistory.length - 1;
    }
    if (browserUrlInput) browserUrlInput.value = browserCurrentPath;
  }

  function updateBrowserXrayPill(
    method: string,
    path: string,
    status: number,
    durationMs: number,
  ): void {
    if (!browserXrayPill) return;
    browserXrayPill.hidden = false;
    browserXrayPill.className = `pg-browser-xray-pill ${statusClass(status)}`;
    browserXrayPill.textContent = `${method} ${path} → ${status} • ${durationMs}ms • X-Ray →`;
  }

  function renderPreviewIframeFromResponse(res: {
    method: string;
    path: string;
    status: number;
    headers: Readonly<Record<string, string>>;
    bodyText: string;
  }): void {
    lastPreviewResponse = res;
    if (!previewIframe) return;
    const routes = lastBoot?.ok ? lastBoot.routes : [];
    previewIframe.srcdoc = buildPreviewSrcDoc({
      method: res.method,
      path: res.path,
      status: res.status,
      headers: res.headers,
      bodyText: res.bodyText,
      routes,
      theme: getCurrentTheme(),
      channelToken: previewChannelToken,
      lang: LANG,
    });
  }

  function renderPreviewError(err: Extract<PlaygroundBootResult, { ok: false }>): void {
    if (!previewIframe) return;
    previewIframe.srcdoc = buildPreviewErrorSrcDoc({
      title: err.title ? `${err.name} — ${err.title}` : err.name,
      code: err.code,
      message: err.message,
      fixes: err.fixes,
      theme: getCurrentTheme(),
      lang: LANG,
    });
  }

  function refreshPreviewTheme(): void {
    if (lastPreviewResponse) {
      renderPreviewIframeFromResponse(lastPreviewResponse);
    } else if (lastBoot && !lastBoot.ok) {
      renderPreviewError(lastBoot);
    }
  }

  function resolveInitialPreviewPath(routes: readonly PlaygroundRouteDiagnostic[]): string {
    if (routes.some((r) => r.method.toUpperCase() === "GET" && r.fullPath === "/")) {
      return "/";
    }
    const firstGetScenario = activePreset.scenarios.find(
      (s) => (s.request.method || "GET").toUpperCase() === "GET",
    );
    if (firstGetScenario) return firstGetScenario.request.path || "/";
    const firstGetRoute = routes.find((r) => r.method.toUpperCase() === "GET");
    if (firstGetRoute) {
      return firstGetRoute.fullPath
        .replace(/:([A-Za-z0-9_]+)\?/g, "2026")
        .replace(/:([A-Za-z0-9_]+)(\([^)]+\))?/g, "1")
        .replace(/\/\*.*$/, "/sample");
    }
    return "/";
  }

  async function navigateBrowserPreview(
    rawPath: string,
    pushHistory = true,
    method = "GET",
    headers?: Record<string, string>,
    body?: string,
  ): Promise<void> {
    if (!lastBoot?.ok) return;
    let currentMethod = method.toUpperCase();
    let currentPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
    let currentHeaders = headers;
    let currentBody = body;

    for (let hops = 0; hops < 4; hops++) {
      const msg = await callWorker({
        type: "REQUEST",
        request: {
          method: currentMethod,
          path: currentPath,
          headers: currentHeaders,
          body: currentBody,
        },
      });
      if (msg.type !== "REQUEST_RESULT") return;
      lastHttp = msg.result;
      if (msg.result.logs.length > 0) {
        consoleEntries = [...consoleEntries, ...msg.result.logs];
      }

      if (!msg.result.ok) {
        renderPipelinePanel();
        renderConsolePanel();
        updateTabCounters();
        return;
      }

      const locHeader = Object.entries(msg.result.headers).find(
        ([k]) => k.toLowerCase() === "location",
      )?.[1];
      if (
        locHeader &&
        [301, 302, 303, 307, 308].includes(msg.result.status) &&
        hops < 3
      ) {
        try {
          const nextUrl = new URL(locHeader, "http://bunest.local/");
          if (nextUrl.origin === "http://bunest.local") {
            currentPath = nextUrl.pathname + nextUrl.search;
            if (msg.result.status === 303 || msg.result.status === 302) {
              currentMethod = "GET";
              currentBody = undefined;
            }
            continue;
          }
        } catch {}
      }

      browserCurrentPath = currentPath;
      if (pushHistory && browserHistory[browserHistoryIdx] !== currentPath) {
        browserHistory = browserHistory.slice(0, browserHistoryIdx + 1);
        browserHistory.push(currentPath);
        browserHistoryIdx = browserHistory.length - 1;
      }
      syncBrowserNavButtons();
      updateBrowserXrayPill(
        currentMethod,
        currentPath,
        msg.result.status,
        msg.result.durationMs,
      );

      const failed = msg.result.stages.find((s) => s.status === "failed");
      const shortCirc = msg.result.stages.find((s) => s.status === "short-circuited");
      selectedStageNum = failed?.num ?? shortCirc?.num ?? "01";

      renderPreviewIframeFromResponse({
        method: currentMethod,
        path: currentPath,
        status: msg.result.status,
        headers: msg.result.headers,
        bodyText: msg.result.bodyText,
      });
      renderPipelinePanel();
      renderConsolePanel();
      updateTabCounters();
      return;
    }
  }

  // Listen to fetch / navigation / console bridge messages from the Browser Preview iframe
  window.addEventListener("message", async (ev: MessageEvent) => {
    const raw = ev.data as Partial<PreviewBridgeMessage> | null;
    if (!raw || raw.__bunestPreview !== previewChannelToken) return;
    if (previewIframe && ev.source !== previewIframe.contentWindow) return;

    if (raw.kind === "console" && typeof raw.message === "string") {
      const now = new Date();
      const ts = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}.${String(now.getMilliseconds()).padStart(3, "0")}`;
      consoleEntries = [
        ...consoleEntries,
        {
          id: Date.now() + consoleEntries.length,
          level: raw.level ?? "log",
          timestamp: ts,
          source: "browser",
          message: raw.message.replace(/^\[browser\]\s*/, ""),
        },
      ];
      renderConsolePanel();
      updateTabCounters();
      return;
    }

    if (raw.kind === "navigate" && typeof raw.path === "string") {
      void navigateBrowserPreview(
        raw.path,
        true,
        raw.method ?? "GET",
        raw.headers,
        raw.body,
      );
      return;
    }

    if (raw.kind === "fetch" && typeof raw.reqId === "number") {
      const targetWin = previewIframe?.contentWindow;
      try {
        if (!lastBoot?.ok) {
          throw new Error("Bunest application is not running");
        }
        const msg = await callWorker({
          type: "REQUEST",
          request: {
            method: (raw.method ?? "GET").toUpperCase(),
            path: raw.path ?? "/",
            headers: raw.headers,
            body: raw.body,
          },
        });
        if (msg.type !== "REQUEST_RESULT") return;
        lastHttp = msg.result;
        if (msg.result.logs.length > 0) {
          consoleEntries = [...consoleEntries, ...msg.result.logs];
        }

        if (msg.result.ok) {
          const failed = msg.result.stages.find((s) => s.status === "failed");
          const shortCirc = msg.result.stages.find(
            (s) => s.status === "short-circuited",
          );
          selectedStageNum = failed?.num ?? shortCirc?.num ?? "01";
          updateBrowserXrayPill(
            (raw.method ?? "GET").toUpperCase(),
            raw.path ?? "/",
            msg.result.status,
            msg.result.durationMs,
          );
          const reply: PreviewBridgeFetchReply = {
            __bunestPreviewReply: previewChannelToken,
            reqId: raw.reqId,
            ok: true,
            status: msg.result.status,
            statusText: msg.result.statusText,
            headers: { ...msg.result.headers },
            bodyText: msg.result.bodyText,
          };
          targetWin?.postMessage(reply, "*");
        } else {
          const reply: PreviewBridgeFetchReply = {
            __bunestPreviewReply: previewChannelToken,
            reqId: raw.reqId,
            ok: false,
            status: 500,
            statusText: "Internal Server Error",
            headers: {},
            bodyText: "",
            error: msg.result.message,
          };
          targetWin?.postMessage(reply, "*");
        }

        renderPipelinePanel();
        renderConsolePanel();
        updateTabCounters();
      } catch (err) {
        const reply: PreviewBridgeFetchReply = {
          __bunestPreviewReply: previewChannelToken,
          reqId: raw.reqId,
          ok: false,
          status: 500,
          statusText: "Error",
          headers: {},
          bodyText: "",
          error: err instanceof Error ? err.message : String(err),
        };
        targetWin?.postMessage(reply, "*");
      }
    }
  });

  browserBackBtn?.addEventListener("click", () => {
    if (browserHistoryIdx <= 0) return;
    browserHistoryIdx--;
    void navigateBrowserPreview(browserHistory[browserHistoryIdx]!, false);
  });

  browserFwdBtn?.addEventListener("click", () => {
    if (browserHistoryIdx >= browserHistory.length - 1) return;
    browserHistoryIdx++;
    void navigateBrowserPreview(browserHistory[browserHistoryIdx]!, false);
  });

  browserReloadBtn?.addEventListener("click", () => {
    void navigateBrowserPreview(browserCurrentPath, false);
  });

  browserUrlForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = browserUrlInput?.value.trim() || "/";
    void navigateBrowserPreview(raw, true);
  });

  browserXrayPill?.addEventListener("click", () => {
    setActiveTab("pipeline");
  });

  // -------------------------------------------------------------------------
  // Tabs & Navigation Helpers
  // -------------------------------------------------------------------------
  function setActiveTab(tab: TabId): void {
    activeTab = tab;
    tabButtons.forEach((btn) => {
      const match = btn.getAttribute("data-pg-tab") === tab;
      btn.classList.toggle("is-active", match);
      btn.setAttribute("aria-selected", match ? "true" : "false");
    });
    for (const [id, panel] of tabPanels.entries()) {
      panel.hidden = id !== tab;
    }
    if (tab === "preview" && lastBoot?.ok && !lastPreviewResponse) {
      const initialPath = resolveInitialPreviewPath(lastBoot.routes);
      browserHistory = [initialPath];
      browserHistoryIdx = 0;
      void navigateBrowserPreview(initialPath, false);
    }
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-pg-tab") as TabId | null;
      if (tab) setActiveTab(tab);
    });
  });

  function updateTabCounters(): void {
    const routesCount = lastBoot?.ok ? lastBoot.routes.length : 0;
    const opsCount = lastBoot?.ok && lastBoot.openapi
      ? Object.values(lastBoot.openapi.paths).reduce(
          (acc, p) => acc + Object.keys(p).length,
          0,
        )
      : 0;
    const setBadge = (tab: TabId, count: number | string) => {
      const badge = document.querySelector(`[data-pg-tab-count="${tab}"]`);
      if (badge) badge.textContent = String(count);
    };
    setBadge("routes", routesCount);
    setBadge("openapi", opsCount);
    setBadge("console", consoleEntries.length);
  }

  // -------------------------------------------------------------------------
  // File Tabs & Presets Rendering
  // -------------------------------------------------------------------------
  function renderPresetOptions(): void {
    presetSelect.innerHTML = PLAYGROUND_PRESETS.map(
      (p) =>
        `<option value="${esc(p.id)}">${esc(p.title[LANG])} (${esc(p.badge)})</option>`,
    ).join("");
  }

  function renderFileTabs(): void {
    const tabsHtml = files
      .map((f) => {
        const active = f.path === activeFilePath;
        const canClose = files.length > 1;
        return `<div class="pg-file-tab${active ? " is-active" : ""}" data-file-path="${esc(f.path)}">
          <button type="button" class="pg-file-tab-btn" data-select-file="${esc(f.path)}"><span class="pg-file-ts-dot" aria-hidden="true">TS</span><span>${esc(f.path)}</span></button>
          ${canClose ? `<button type="button" class="pg-file-close" data-delete-file="${esc(f.path)}" aria-label="Close ${esc(f.path)}">&times;</button>` : ""}
        </div>`;
      })
      .join("");

    fileTabsEl.innerHTML = `${tabsHtml}<button type="button" class="pg-file-add" id="pg-add-file-btn" title="Add TypeScript file">+</button>`;

    fileTabsEl.querySelectorAll("[data-select-file]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const path = btn.getAttribute("data-select-file");
        if (path) selectFile(path);
      });
    });

    fileTabsEl.querySelectorAll("[data-delete-file]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const path = btn.getAttribute("data-delete-file");
        if (!path || files.length <= 1) return;
        files = files.filter((f) => f.path !== path);
        if (activeFilePath === path) {
          activeFilePath = files[0]!.path;
        }
        editorAdapter.syncFiles(files, activeFilePath);
        renderFileTabs();
        void bootCurrentProject(true, false);
      });
    });

    document.getElementById("pg-add-file-btn")?.addEventListener("click", () => {
      const raw = window.prompt(T.newFilePrompt, "custom.service.ts");
      if (!raw) return;
      const clean = raw.trim().replace(/^\/+/, "");
      if (!clean) return;
      const finalPath = clean.endsWith(".ts") ? clean : `${clean}.ts`;
      if (files.some((f) => f.path === finalPath)) {
        selectFile(finalPath);
        return;
      }
      files = [
        ...files,
        {
          path: finalPath,
          content: `import { Injectable } from "@bunest/core";\n\n@Injectable()\nexport class CustomService {\n  ping() {\n    return { ok: true };\n  }\n}\n`,
        },
      ];
      activeFilePath = finalPath;
      editorAdapter.syncFiles(files, finalPath);
      renderFileTabs();
    });
  }

  function selectFile(path: string): void {
    const target = files.find((f) => f.path === path);
    if (!target) return;
    activeFilePath = target.path;
    editorAdapter.switchFile(target.path, true);
    renderFileTabs();
  }

  function renderQuickPatches(): void {
    const patches = activePreset.quickPatches;
    if (!patches || patches.length === 0) {
      quickPatchesBar.hidden = true;
      quickPatchesBar.innerHTML = "";
      return;
    }
    quickPatchesBar.hidden = false;
    quickPatchesBar.innerHTML = patches
      .map(
        (p, idx) =>
          `<button type="button" class="pg-patch-btn${idx === 1 ? " is-fix" : ""}" data-patch-id="${esc(p.id)}">${esc(p.label[LANG])}</button>`,
      )
      .join("");

    quickPatchesBar.querySelectorAll("[data-patch-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.getAttribute("data-patch-id");
        const patch = patches.find((p) => p.id === pid);
        if (!patch) return;
        files = patch.files.map((f) => ({ ...f }));
        activeFilePath = files[0]!.path;
        editorAdapter.syncFiles(files, activeFilePath);
        renderFileTabs();
        void bootCurrentProject(true, false);
      });
    });
  }

  function renderScenarios(): void {
    scenariosBar.innerHTML = activePreset.scenarios
      .map(
        (s) =>
          `<button type="button" class="pg-scenario-chip${s.badge ? ` is-${s.badge}` : ""}" data-scenario-id="${esc(s.id)}">${esc(s.label[LANG])}</button>`,
      )
      .join("");

    scenariosBar.querySelectorAll("[data-scenario-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.getAttribute("data-scenario-id");
        const sc = activePreset.scenarios.find((s) => s.id === sid);
        if (!sc) return;
        applyRequestInput(sc.request);
        const method = (sc.request.method || "GET").toUpperCase();
        if (sc.id === "open-app" || (activeTab === "preview" && method === "GET")) {
          setActiveTab("preview");
          void navigateBrowserPreview(sc.request.path || "/", true, method);
        } else {
          setActiveTab("pipeline");
          void sendCurrentRequest();
        }
      });
    });
  }

  function applyRequestInput(req: PlaygroundHttpRequestInput): void {
    methodSelect.value = (req.method || "GET").toUpperCase();
    pathInput.value = req.path || "/";
    headersInput.value = stringifyHeaders(req.headers);
    bodyInput.value = req.body ?? "";
    const hasExtras =
      Boolean(req.body && req.body.length > 0) ||
      Boolean(req.headers && Object.keys(req.headers).length > 0);
    extrasPanel.hidden = !hasExtras;
    toggleExtrasBtn.setAttribute("aria-expanded", hasExtras ? "true" : "false");
  }

  // -------------------------------------------------------------------------
  // Boot & Request Execution (with Live Coding Auto-Refresh)
  // -------------------------------------------------------------------------
  function setStatus(kind: "booting" | "ready" | "error", text: string): void {
    statusPill.className = `pg-status-pill is-${kind}`;
    statusPill.innerHTML = `<span class="pg-status-dot"></span><span>${esc(text)}</span>`;
  }

  const setButtonLabel = (btn: HTMLButtonElement, text: string): void => {
    const span = btn.querySelector("span");
    if (span) span.textContent = text;
    else btn.textContent = text;
  };

  async function bootCurrentProject(
    runLiveRefresh: boolean,
    fromLiveTyping = false,
  ): Promise<void> {
    if (isBooting) {
      pendingReboot = true;
      pendingRebootAutoRefresh = pendingRebootAutoRefresh || runLiveRefresh;
      return;
    }
    isBooting = true;
    stopReplay();
    runBtn.disabled = true;
    setButtonLabel(runBtn, T.running);
    setStatus("booting", T.statusBooting);

    try {
      const msg = await callWorker({ type: "BOOT", files });
      if (msg.type !== "BOOT_RESULT") return;
      lastBoot = msg.result;

      if (msg.result.ok) {
        consoleEntries = [...msg.result.logs];
        errorDrawerEl.hidden = true;
        errorDrawerEl.innerHTML = "";
        editorAdapter.setDiagnostics([]);
        setStatus(
          "ready",
          `${liveMode ? "Live" : T.statusReady} • ${msg.result.bootMs}ms • ${msg.result.routes.length} routes`,
        );
        compileMetaEl.textContent = `TS ${msg.result.transpileMs}ms • Boot ${msg.result.bootMs}ms`;
        renderDiGraphPanel();
        renderRoutesPanel();
        renderOpenApiPanel();
        renderConsolePanel();
        updateTabCounters();

        if (runLiveRefresh) {
          if (activeTab === "preview") {
            const targetPath =
              fromLiveTyping && browserCurrentPath
                ? browserCurrentPath
                : resolveInitialPreviewPath(msg.result.routes);
            if (!fromLiveTyping) {
              browserHistory = [targetPath];
              browserHistoryIdx = 0;
            }
            await navigateBrowserPreview(targetPath, false);
          } else if (activePreset.scenarios.length > 0) {
            await sendCurrentRequest();
          }
        }
      } else {
        const bootErr = msg.result;
        consoleEntries = [...bootErr.logs];
        const codeLabel = bootErr.code ? `${bootErr.code} • ` : "";
        setStatus("error", `${T.statusError}: ${codeLabel}${bootErr.name}`);
        compileMetaEl.textContent = bootErr.phase.toUpperCase();
        if (bootErr.file && bootErr.line) {
          editorAdapter.setDiagnostics([
            {
              file: bootErr.file,
              line: bootErr.line,
              column: bootErr.column ?? 1,
              message: bootErr.code
                ? `[${bootErr.code}] ${bootErr.message}`
                : bootErr.message,
              severity: "error",
            },
          ]);
        } else {
          editorAdapter.setDiagnostics([]);
        }
        renderErrorDrawer(bootErr);
        renderDiGraphPanel();
        renderRoutesPanel();
        renderOpenApiPanel();
        renderConsolePanel();
        updateTabCounters();

        // Keep existing live preview alive during mid-keystroke syntax errors,
        // but show explicit error screen on initial/manual boot or fail-fast DI errors.
        if (!fromLiveTyping || !lastPreviewResponse || bootErr.phase === "bootstrap") {
          renderPreviewError(bootErr);
        }

        if (!fromLiveTyping && bootErr.phase === "bootstrap" && bootErr.partialGraph) {
          setActiveTab("graph");
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      lastBoot = {
        ok: false,
        phase: "evaluate",
        name: "SandboxTimeoutError",
        message,
        logs: consoleEntries,
      };
      setStatus("error", T.statusError);
      renderErrorDrawer(lastBoot);
      renderPreviewError(lastBoot);
    } finally {
      isBooting = false;
      runBtn.disabled = false;
      setButtonLabel(runBtn, T.runBtn);
      if (pendingReboot) {
        const autoRef = pendingRebootAutoRefresh;
        pendingReboot = false;
        pendingRebootAutoRefresh = false;
        void bootCurrentProject(autoRef, true);
      }
    }
  }

  async function sendCurrentRequest(): Promise<void> {
    if (!lastBoot?.ok) {
      await bootCurrentProject(false);
      if (!lastBoot?.ok) return;
    }
    stopReplay();
    sendBtn.disabled = true;
    sendBtn.textContent = T.sending;

    try {
      const request: PlaygroundHttpRequestInput = {
        method: methodSelect.value,
        path: pathInput.value.trim() || "/",
        headers: parseHeadersText(headersInput.value),
        body: bodyInput.value,
      };
      const msg = await callWorker({ type: "REQUEST", request });
      if (msg.type !== "REQUEST_RESULT") return;
      lastHttp = msg.result;
      if (msg.result.logs.length > 0) {
        consoleEntries = [...consoleEntries, ...msg.result.logs];
      }

      if (msg.result.ok) {
        // Auto-select the most interesting stage (failed stage, or stage 08/09, or 01)
        const failed = msg.result.stages.find((s) => s.status === "failed");
        const shortCirc = msg.result.stages.find((s) => s.status === "short-circuited");
        selectedStageNum = failed?.num ?? shortCirc?.num ?? "01";
        updateBrowserXrayPill(
          request.method,
          request.path,
          msg.result.status,
          msg.result.durationMs,
        );
        if (request.method.toUpperCase() === "GET") {
          browserCurrentPath = request.path;
          syncBrowserNavButtons();
        }
        renderPreviewIframeFromResponse({
          method: request.method,
          path: request.path,
          status: msg.result.status,
          headers: msg.result.headers,
          bodyText: msg.result.bodyText,
        });
      }

      renderPipelinePanel();
      renderConsolePanel();
      updateTabCounters();
    } catch (err) {
      lastHttp = {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        logs: [],
      };
      renderPipelinePanel();
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = T.sendBtn;
    }
  }

  // -------------------------------------------------------------------------
  // Error Drawer (BUNEST_E* Catalog + Actionable Fixes)
  // -------------------------------------------------------------------------
  function renderErrorDrawer(err: Extract<PlaygroundBootResult, { ok: false }>): void {
    const locBadge =
      err.file && err.line
        ? `<button type="button" class="pg-err-loc pg-err-loc-btn" data-jump-error>${esc(err.file)}:${err.line}${err.column ? `:${err.column}` : ""}</button>`
        : "";
    const codeBadge = err.code
      ? `<span class="pg-err-code">${esc(err.code)}</span>`
      : "";
    const fixesHtml =
      err.fixes && err.fixes.length > 0
        ? `<div class="pg-err-fixes">
            <div class="pg-err-fixes-title">${esc(T.fixesHeading)}</div>
            <ol>${err.fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ol>
            <a class="pg-err-docs-link" href="${esc(withBase(`${LANG === "vi" ? "/vi" : ""}/faq/common-errors`))}" target="_blank" rel="noopener">${esc(T.viewErrorDocs)}</a>
          </div>`
        : "";

    errorDrawerEl.hidden = false;
    errorDrawerEl.innerHTML = `<div class="pg-err-card">
      <div class="pg-err-head">
        ${codeBadge}
        <strong>${esc(err.title ? `${err.name} — ${err.title}` : err.name)}</strong>
        ${locBadge}
      </div>
      <p class="pg-err-msg">${esc(err.message)}</p>
      ${fixesHtml}
    </div>`;

    if (err.file && err.line) {
      errorDrawerEl
        .querySelector("[data-jump-error]")
        ?.addEventListener("click", () => {
          editorAdapter.revealLine(err.file!, err.line!, err.column ?? 1);
        });
    }
  }

  // -------------------------------------------------------------------------
  // Tab 1: Live 11-Stage Execution Pipeline X-Ray + Step-by-Step Replay
  // -------------------------------------------------------------------------
  function stopReplay(): void {
    if (replayTimer) {
      clearInterval(replayTimer);
      replayTimer = null;
    }
    replayIndex = -1;
    const btn = document.getElementById("pg-replay-btn");
    if (btn) btn.textContent = `▶ ${T.replayStart}`;
  }

  function renderPipelinePanel(): void {
    const panel =
      document.getElementById("pg-pipeline-content") ?? tabPanels.get("pipeline");
    if (!panel) return;

    if (!lastHttp) {
      panel.innerHTML = `<div class="pg-empty-state">${esc(T.noRequestYet)}</div>`;
      return;
    }

    if (!lastHttp.ok) {
      panel.innerHTML = `<div class="pg-err-card"><strong>Request Error</strong><p class="pg-err-msg">${esc(lastHttp.message)}</p></div>`;
      return;
    }

    const res = lastHttp;
    const formattedBody = res.isJson ? formatJsonPretty(res.bodyText) : res.bodyText;
    const headersEntries = Object.entries(res.headers);
    const maxStageMs = Math.max(
      0.05,
      ...res.stages.map((s) => s.durationMs),
    );

    const activeStage: PlaygroundPipelineStageEvent =
      res.stages.find((s) => s.num === selectedStageNum) ?? res.stages[0]!;

    const timelineHtml = res.stages
      .map((s) => {
        const isActive = s.num === activeStage.num;
        const barPct = Math.min(100, Math.max(4, (s.durationMs / maxStageMs) * 100));
        return `<button type="button" class="pg-stage-pill status-${s.status}${isActive ? " is-active" : ""}" data-stage-num="${esc(s.num)}">
          <span class="pg-stage-num">${esc(s.num)}</span>
          <span class="pg-stage-name">${esc(s.name)}</span>
          <span class="pg-stage-meta">
            <span class="pg-stage-ms">${s.durationMs > 0 ? `${s.durationMs.toFixed(2)}ms` : "—"}</span>
            <span class="pg-stage-bar"><span style="width:${s.status === "skipped" ? 0 : barPct}%"></span></span>
          </span>
        </button>`;
      })
      .join("");

    const detailJson = activeStage.detail
      ? `<pre class="pg-detail-json"><code>${highlightTsCode(JSON.stringify(activeStage.detail, null, 2))}</code></pre>`
      : "";

    panel.innerHTML = `
      <div class="pg-response-card">
        <div class="pg-section-head">
          <div class="pg-response-badges">
            <span class="pg-section-title">${esc(T.responseTitle)}</span>
            <span class="pg-http-status ${statusClass(res.status)}">${res.status} ${esc(res.statusText)}</span>
            <span class="pg-metric-pill">${res.durationMs.toFixed(2)} ms</span>
          </div>
          <span class="pg-headers-count">${headersEntries.length} headers</span>
        </div>
        <details class="pg-resp-headers-details">
          <summary>Response Headers (${headersEntries.length})</summary>
          <div class="pg-resp-headers-grid">
            ${headersEntries.map(([k, v]) => `<span class="pg-hk">${esc(k)}</span><span class="pg-hv">${esc(v)}</span>`).join("")}
          </div>
        </details>
        <pre class="pg-response-body"><code>${res.bodyText ? highlightTsCode(formattedBody) : '<span class="pg-muted">(empty body)</span>'}</code></pre>
      </div>

      <div class="pg-xray-card">
        <div class="pg-section-head">
          <div>
            <div class="pg-section-title">${esc(T.pipelineTitle)}</div>
            <div class="pg-section-hint">${esc(T.stageClickHint)}</div>
          </div>
          <button type="button" class="pg-btn pg-btn-sm" id="pg-replay-btn">
            ${replayTimer ? `■ ${esc(T.replayStop)}` : `▶ ${esc(T.replayStart)}`}
          </button>
        </div>

        <div class="pg-stage-grid">${timelineHtml}</div>

        <div class="pg-stage-inspector">
          <div class="pg-stage-inspector-head">
            <span class="pg-stage-badge status-${activeStage.status}">${activeStage.num === "EX" ? "EXCEPTION" : `STAGE ${activeStage.num}`}</span>
            <strong>${esc(activeStage.name)}</strong>
            <span class="pg-stage-status-tag status-${activeStage.status}">${esc(activeStage.status.toUpperCase())}</span>
            <span class="pg-metric-pill">${activeStage.durationMs.toFixed(2)} ms</span>
          </div>
          <p class="pg-stage-summary">${esc(activeStage.summary)}</p>
          ${detailJson}
        </div>
      </div>
    `;

    panel.querySelectorAll("[data-stage-num]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopReplay();
        const num = btn.getAttribute("data-stage-num");
        if (num) {
          selectedStageNum = num;
          renderPipelinePanel();
        }
      });
    });

    document.getElementById("pg-replay-btn")?.addEventListener("click", () => {
      if (replayTimer) {
        stopReplay();
        return;
      }
      const playable = res.stages.filter((s) => s.status !== "skipped");
      if (playable.length === 0) return;
      replayIndex = 0;
      selectedStageNum = playable[0]!.num;
      renderPipelinePanel();
      replayTimer = setInterval(() => {
        replayIndex++;
        if (replayIndex >= playable.length) {
          stopReplay();
          renderPipelinePanel();
          return;
        }
        selectedStageNum = playable[replayIndex]!.num;
        renderPipelinePanel();
      }, 600);
    });
  }

  // -------------------------------------------------------------------------
  // Tab 2: Live DI & Module Graph (+ Fail-Fast Error Graph)
  // -------------------------------------------------------------------------
  function renderDiGraphPanel(): void {
    const panel = tabPanels.get("graph");
    if (!panel) return;

    if (!lastBoot) {
      panel.innerHTML = `<div class="pg-empty-state">${esc(T.graphEmpty)}</div>`;
      return;
    }

    let layout: GraphLayout | null = null;
    let bannerHtml = "";

    if (lastBoot.ok) {
      layout = layoutLiveDevtoolsGraph(lastBoot.graph);
      bannerHtml = `<div class="pg-graph-stats">
        <span class="pg-metric-pill">${lastBoot.graph.modules.length} Modules</span>
        <span class="pg-metric-pill">${lastBoot.graph.controllers.length} Controllers</span>
        <span class="pg-metric-pill">${lastBoot.graph.providers.length} Providers</span>
        <span class="pg-metric-pill is-ok">0 Cycles • DI Verified</span>
      </div>`;
    } else if (lastBoot.partialGraph) {
      layout = layoutPartialErrorGraph(lastBoot.partialGraph);
      bannerHtml = `<div class="pg-graph-error-banner">
        <strong>${esc(lastBoot.code ? `[${lastBoot.code}] ` : "")}${esc(lastBoot.name)}</strong>
        <span>${esc(lastBoot.message)}</span>
      </div>`;
    } else {
      panel.innerHTML = `<div class="pg-empty-state">${esc(lastBoot.message)}</div>`;
      return;
    }

    const svgHtml = renderDiGraphSvg(layout, selectedGraphNodeId, T.graphCols);
    const selectedNode = layout.nodes.find((n) => n.id === selectedGraphNodeId) ?? layout.nodes[0];

    const inspectorHtml = selectedNode
      ? `<div class="pg-node-inspector">
          <div class="pg-node-inspector-head">
            <span class="pg-node-kind kind-${selectedNode.kind}">${esc(selectedNode.kind.toUpperCase())}</span>
            <strong>${esc(selectedNode.label)}</strong>
            ${selectedNode.isError ? `<span class="pg-stage-status-tag status-failed">ERROR</span>` : ""}
          </div>
          <div class="pg-node-inspector-meta">
            <span><strong>${esc(T.ownerLabel)}:</strong> ${esc(selectedNode.moduleName)}</span>
            ${selectedNode.scope ? `<span><strong>${esc(T.scopeLabel)}:</strong> <code>${esc(selectedNode.scope)}</code></span>` : ""}
            ${selectedNode.initTimeMs !== undefined ? `<span><strong>${esc(T.initTimeLabel)}:</strong> ${selectedNode.initTimeMs.toFixed(2)}ms</span>` : ""}
            <span><strong>${esc(T.depsLabel)}:</strong> ${selectedNode.dependencies.length > 0 ? selectedNode.dependencies.map((d) => `<code>${esc(d)}</code>`).join(", ") : "None"}</span>
          </div>
        </div>`
      : "";

    panel.innerHTML = `
      ${bannerHtml}
      <div class="pg-graph-legend">
        <span><i class="pg-dot is-mod"></i>Module</span>
        <span><i class="pg-dot is-ctrl"></i>Controller</span>
        <span><i class="pg-dot is-prov"></i>Provider</span>
        <span><i class="pg-dot is-req"></i>Scope.REQUEST</span>
        <span><i class="pg-dot is-err"></i>Fail-Fast Error</span>
      </div>
      <div class="pg-graph-canvas">${svgHtml}</div>
      ${inspectorHtml}
    `;

    panel.querySelectorAll("[data-graph-node]").forEach((el) => {
      el.addEventListener("click", () => {
        selectedGraphNodeId = el.getAttribute("data-graph-node");
        renderDiGraphPanel();
      });
    });
  }

  // -------------------------------------------------------------------------
  // Tab 3: Compiled Route Table & Hybrid Router Inspector (ADR-011)
  // -------------------------------------------------------------------------
  function renderRoutesPanel(): void {
    const panel = tabPanels.get("routes");
    if (!panel) return;

    if (!lastBoot?.ok || lastBoot.routes.length === 0) {
      panel.innerHTML = `<div class="pg-empty-state">${esc(T.routesEmpty)}</div>`;
      return;
    }

    const routes = lastBoot.routes;
    const nativeCount = routes.filter((r) => r.lane === "native-zig").length;
    const fallbackCount = routes.length - nativeCount;

    const rowsHtml = routes
      .map((r: PlaygroundRouteDiagnostic, idx) => {
        const isFast = r.lane === "native-zig";
        const enhancers = [
          ...r.guards.map((g) => `<span class="pg-enh-tag is-guard">Guard: ${esc(g)}</span>`),
          ...r.interceptors.map((ic) => `<span class="pg-enh-tag is-ic">Int: ${esc(ic)}</span>`),
          ...r.pipes.map((p) => `<span class="pg-enh-tag is-pipe">Pipe: ${esc(p)}</span>`),
          ...r.filters.map((f) => `<span class="pg-enh-tag is-filter">Filter: ${esc(f)}</span>`),
        ].join("");

        return `<div class="pg-route-row">
          <div class="pg-route-main">
            <span class="pg-method-badge m-${r.method.toLowerCase()}">${esc(r.method)}</span>
            <code class="pg-route-path">${esc(r.fullPath)}</code>
            <span class="pg-lane-badge ${isFast ? "is-fast" : "is-fallback"}" title="${esc(r.fallbackReason ?? "Compiled into O(1) Bun.serve({ routes }) native Zig table")}">
              ${esc(isFast ? T.fastPathLabel : T.fallbackLabel)}
            </span>
            <button type="button" class="pg-btn pg-btn-xs pg-try-route-btn" data-try-route="${idx}">${esc(T.tryRoute)}</button>
          </div>
          <div class="pg-route-sub">
            <span class="pg-route-handler">${esc(r.controller)}.${esc(r.handler)}()</span>
            ${r.requiresRequestScope ? `<span class="pg-enh-tag is-req">Scope.REQUEST</span>` : ""}
            ${r.fallbackReason ? `<span class="pg-route-reason">${esc(r.fallbackReason)}</span>` : ""}
          </div>
          ${enhancers ? `<div class="pg-route-enhancers">${enhancers}</div>` : ""}
        </div>`;
      })
      .join("");

    panel.innerHTML = `
      <div class="pg-routes-summary">
        <span class="pg-lane-badge is-fast">${nativeCount} ${esc(T.fastPathLabel)}</span>
        <span class="pg-lane-badge is-fallback">${fallbackCount} ${esc(T.fallbackLabel)}</span>
      </div>
      <div class="pg-routes-list">${rowsHtml}</div>
    `;

    panel.querySelectorAll("[data-try-route]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-try-route"));
        const route = routes[idx];
        if (!route) return;
        const concretePath = route.fullPath
          .replace(/:([A-Za-z0-9_]+)\?/g, "2026")
          .replace(/:([A-Za-z0-9_]+)(\([^)]+\))?/g, "1")
          .replace(/\/\*.*$/, "/sample");

        // Auto-populate JSON body sample from generated OpenAPI doc if POST/PUT/PATCH
        let body: string | undefined;
        let headers: Record<string, string> | undefined;
        if (route.method === "POST" || route.method === "PUT" || route.method === "PATCH") {
          const doc = lastBoot?.ok ? lastBoot.openapi : null;
          const openApiPath = route.fullPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
          const pathItem = doc?.paths?.[openApiPath];
          const op = pathItem?.[route.method.toLowerCase()];
          const schema = op?.requestBody?.content?.["application/json"]?.schema;
          const sample = sampleBodyFromSchema(schema, doc);
          body = JSON.stringify(sample ?? { title: "Sample item" }, null, 2);
          headers = { "content-type": "application/json" };
        }

        applyRequestInput({
          method: route.method === "ALL" ? "GET" : route.method,
          path: concretePath,
          headers,
          body,
        });
        setActiveTab("pipeline");
        void sendCurrentRequest();
      });
    });
  }

  // -------------------------------------------------------------------------
  // Tab 4: Live OpenAPI 3.1 Spec Viewer (Real @bunest/swagger)
  // -------------------------------------------------------------------------
  function renderOpenApiPanel(): void {
    const panel = tabPanels.get("openapi");
    if (!panel) return;

    const doc = lastBoot?.ok ? lastBoot.openapi : null;
    if (!doc || Object.keys(doc.paths).length === 0) {
      panel.innerHTML = `<div class="pg-empty-state">${esc(T.openApiEmpty)}</div>`;
      return;
    }

    const rawJson = JSON.stringify(doc, null, 2);
    const toolbar = `<div class="pg-section-head">
      <div class="pg-response-badges">
        <span class="pg-section-title">OpenAPI ${esc(doc.openapi)}</span>
        <span class="pg-metric-pill">${Object.keys(doc.paths).length} paths</span>
        <span class="pg-metric-pill">${Object.keys(doc.components?.schemas ?? {}).length} schemas</span>
      </div>
      <div class="pg-btn-group">
        <button type="button" class="pg-btn pg-btn-sm" id="pg-oas-toggle">${esc(openApiRawMode ? T.toggleVisual : T.toggleRawJson)}</button>
        <button type="button" class="pg-btn pg-btn-sm" id="pg-oas-copy">${esc(T.copyJson)}</button>
      </div>
    </div>`;

    let bodyHtml = "";
    if (openApiRawMode) {
      bodyHtml = `<pre class="pg-oas-raw"><code>${highlightTsCode(rawJson)}</code></pre>`;
    } else {
      const opCards: string[] = [];
      for (const [pathKey, pathItem] of Object.entries(doc.paths)) {
        for (const [method, rawOp] of Object.entries(pathItem)) {
          if (!rawOp || typeof rawOp !== "object") continue;
          const op: PlaygroundOpenApiOperation = rawOp;
          const tags = (op.tags ?? [])
            .map((t: string) => `<span class="pg-enh-tag">${esc(t)}</span>`)
            .join("");
          const paramsHtml =
            op.parameters && op.parameters.length > 0
              ? `<div class="pg-oas-sub"><strong>Params:</strong> ${op.parameters.map((p: PlaygroundOpenApiParameter) => `<code>${esc(p.in)}:${esc(p.name)}</code>`).join(", ")}</div>`
              : "";

          let bodySchemaHtml = "";
          const reqSchema = op.requestBody?.content?.["application/json"]?.schema;
          if (reqSchema) {
            const { resolved, name: schemaName } = resolveSchemaRef(reqSchema, doc);
            const props = resolved?.properties ?? {};
            const reqSet = new Set(resolved?.required ?? []);
            const propList = Object.entries(props)
              .map(([k, s]: [string, PlaygroundOpenApiSchema]) => {
                const rules: string[] = [];
                if (s.type) rules.push(String(s.type));
                if (reqSet.has(k)) rules.push("required");
                if (s.minLength !== undefined) rules.push(`minLength:${s.minLength}`);
                if (s.maxLength !== undefined) rules.push(`maxLength:${s.maxLength}`);
                if (s.minimum !== undefined) rules.push(`min:${s.minimum}`);
                if (s.maximum !== undefined) rules.push(`max:${s.maximum}`);
                if (s.example !== undefined) rules.push(`eg:${JSON.stringify(s.example)}`);
                return `<li><code>${esc(k)}</code> <span class="pg-muted">(${esc(rules.join(", "))})</span></li>`;
              })
              .join("");
            bodySchemaHtml = `<div class="pg-oas-sub">
              <strong>Request Body ${schemaName ? `<code>${esc(schemaName)}</code>` : ""}:</strong>
              ${propList ? `<ul class="pg-oas-props">${propList}</ul>` : ""}
            </div>`;
          }

          const respBadges = Object.entries(op.responses ?? {})
            .map(([code, r]: [string, PlaygroundOpenApiResponse | undefined]) => {
              return `<span class="pg-http-status ${statusClass(Number(code))}">${esc(code)} ${esc(r?.description ?? "")}</span>`;
            })
            .join(" ");

          opCards.push(`<div class="pg-oas-card">
            <div class="pg-oas-card-head">
              <span class="pg-method-badge m-${esc(method.toLowerCase())}">${esc(method.toUpperCase())}</span>
              <code class="pg-route-path">${esc(pathKey)}</code>
              ${tags}
            </div>
            ${op.summary ? `<div class="pg-oas-summary">${esc(op.summary)}</div>` : ""}
            ${paramsHtml}
            ${bodySchemaHtml}
            <div class="pg-oas-responses">${respBadges}</div>
          </div>`);
        }
      }
      bodyHtml = `<div class="pg-oas-list">${opCards.join("")}</div>`;
    }

    panel.innerHTML = `${toolbar}${bodyHtml}`;

    document.getElementById("pg-oas-toggle")?.addEventListener("click", () => {
      openApiRawMode = !openApiRawMode;
      renderOpenApiPanel();
    });
    document.getElementById("pg-oas-copy")?.addEventListener("click", async () => {
      const btn = document.getElementById("pg-oas-copy");
      try {
        await navigator.clipboard.writeText(rawJson);
        if (btn) {
          btn.textContent = T.copiedJson;
          setTimeout(() => {
            btn.textContent = T.copyJson;
          }, 1600);
        }
      } catch {}
    });
  }

  // -------------------------------------------------------------------------
  // Tab 5: Console & Bunest Logger Output
  // -------------------------------------------------------------------------
  function renderConsolePanel(): void {
    const panel = tabPanels.get("console");
    if (!panel) return;

    const head = `<div class="pg-section-head">
      <span class="pg-section-title">Console &amp; Bunest Logger (${consoleEntries.length})</span>
      <button type="button" class="pg-btn pg-btn-sm" id="pg-clear-console">${esc(T.clearConsole)}</button>
    </div>`;

    if (consoleEntries.length === 0) {
      panel.innerHTML = `${head}<div class="pg-empty-state">${esc(T.consoleEmpty)}</div>`;
    } else {
      const rows = consoleEntries
        .map(
          (e) => `<div class="pg-log-row level-${e.level}">
            <span class="pg-log-ts">${esc(e.timestamp)}</span>
            <span class="pg-log-src src-${e.source}">${esc(e.source)}</span>
            <span class="pg-log-msg">${esc(e.message)}</span>
          </div>`,
        )
        .join("");
      panel.innerHTML = `${head}<div class="pg-log-list">${rows}</div>`;
    }

    document.getElementById("pg-clear-console")?.addEventListener("click", () => {
      consoleEntries = [];
      renderConsolePanel();
      updateTabCounters();
    });
  }

  // -------------------------------------------------------------------------
  // Preset Loading & Shareable URL Hydration
  // -------------------------------------------------------------------------
  function loadPreset(preset: PlaygroundPreset, customFiles?: readonly PlaygroundFile[], customActive?: string, customReq?: PlaygroundHttpRequestInput): void {
    activePreset = preset;
    presetSelect.value = preset.id;
    presetDescEl.textContent = preset.subtitle[LANG];
    files = (customFiles ?? preset.files).map((f) => ({ ...f }));
    activeFilePath =
      customActive && files.some((f) => f.path === customActive)
        ? customActive
        : files[0]!.path;
    lastHttp = null;
    lastPreviewResponse = null;
    selectedGraphNodeId = null;
    browserHistory = ["/"];
    browserHistoryIdx = 0;
    browserCurrentPath = "/";
    if (browserXrayPill) browserXrayPill.hidden = true;
    syncBrowserNavButtons();

    editorAdapter.syncFiles(files, activeFilePath);
    renderFileTabs();
    renderQuickPatches();
    renderScenarios();

    const initialReq = customReq ?? preset.scenarios[0]?.request ?? { method: "GET", path: "/" };
    applyRequestInput(initialReq);
    setActiveTab(preset.defaultTab ?? "preview");
    renderPipelinePanel();

    void bootCurrentProject(true, false);
  }

  // Event wiring
  presetSelect.addEventListener("change", () => {
    const next = getPresetById(presetSelect.value);
    const url = new URL(window.location.href);
    url.searchParams.set("preset", next.id);
    url.hash = "";
    history.replaceState({}, "", url.toString());
    loadPreset(next);
  });

  liveToggleBtn?.addEventListener("click", () => {
    liveMode = !liveMode;
    liveToggleBtn.classList.toggle("is-on", liveMode);
    liveToggleBtn.setAttribute("aria-pressed", liveMode ? "true" : "false");
    if (liveMode) {
      void bootCurrentProject(true, false);
    }
  });

  formatBtn?.addEventListener("click", () => {
    editorAdapter.formatDocument();
  });

  runBtn.addEventListener("click", () => {
    if (bootDebounce) clearTimeout(bootDebounce);
    void bootCurrentProject(true, false);
  });

  resetBtn.addEventListener("click", () => {
    const url = new URL(window.location.href);
    url.hash = "";
    history.replaceState({}, "", url.toString());
    loadPreset(activePreset);
  });

  shareBtn.addEventListener("click", async () => {
    const encoded = await encodeShareState({
      v: 1,
      presetId: activePreset.id,
      activeFile: activeFilePath,
      files,
      request: {
        method: methodSelect.value,
        path: pathInput.value.trim() || "/",
        headers: parseHeadersText(headersInput.value),
        body: bodyInput.value,
      },
    });
    const url = new URL(window.location.href);
    url.searchParams.set("preset", activePreset.id);
    url.hash = `code=${encoded}`;
    history.replaceState({}, "", url.toString());
    try {
      await navigator.clipboard.writeText(url.toString());
    } catch {}
    setButtonLabel(shareBtn, T.sharedBtn);
    shareBtn.classList.add("is-copied");
    setTimeout(() => {
      setButtonLabel(shareBtn, T.shareBtn);
      shareBtn.classList.remove("is-copied");
    }, 1800);
  });

  sendBtn.addEventListener("click", () => void sendCurrentRequest());
  pathInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void sendCurrentRequest();
    }
  });

  toggleExtrasBtn.addEventListener("click", () => {
    extrasPanel.hidden = !extrasPanel.hidden;
    toggleExtrasBtn.setAttribute(
      "aria-expanded",
      extrasPanel.hidden ? "false" : "true",
    );
  });

  // -------------------------------------------------------------------------
  // Initial Boot (Restore #code=... or ?preset=... or Default)
  // -------------------------------------------------------------------------
  async function init(): Promise<void> {
    renderPresetOptions();
    const url = new URL(window.location.href);
    const hash = url.hash;
    if (hash.startsWith("#code=")) {
      const decoded = await decodeShareState(hash.slice("#code=".length));
      if (decoded) {
        loadPreset(
          getPresetById(decoded.presetId),
          decoded.files,
          decoded.activeFile,
          decoded.request,
        );
        return;
      }
    }
    const presetParam = url.searchParams.get("preset");
    loadPreset(getPresetById(presetParam));
  }

  void init();
})();
