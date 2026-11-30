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
  MATERIAL_UI_ICONS,
  languageModeLabel,
  materialFileIconSvg,
  materialFolderIconSvg,
} from "./material-icons";
import {
  BunestMonacoEditor,
  type MonacoDiagnosticInput,
  type MonacoExtensionSettings,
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
type TabId = "preview" | "pipeline" | "inspect" | "console";
type InspectSubTabId = "graph" | "routes" | "openapi";

function isInspectSubTab(tab: string): tab is InspectSubTabId {
  return tab === "graph" || tab === "routes" || tab === "openapi";
}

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
  // Cloudflare-Workers-Style Worker Isolate Client (Pre-Warmed + 5s Watchdog + Direct MessagePort)
  // -------------------------------------------------------------------------
  const WORKER_URL = withBase("/assets/playground-worker.js");
  let worker: Worker | null = null;
  let reqSeq = 0;
  let directChannelActive = false;
  let hasCompletedFirstBoot = false;
  let openApiFetchPromise: Promise<PlaygroundOpenApiDocument | null> | null = null;
  const pending = new Map<
    number,
    {
      resolve: (res: PlaygroundWorkerResponse) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  let onPreviewTracePush:
    | ((method: string, path: string, result: PlaygroundRequestResponse) => void)
    | null = null;

  function respawnWorker(): Worker {
    if (worker) {
      try {
        worker.terminate();
      } catch {}
    }
    directChannelActive = false;
    const w = new Worker(WORKER_URL);
    w.onmessage = (ev: MessageEvent<PlaygroundWorkerResponse>) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === "PREVIEW_TRACE") {
        onPreviewTracePush?.(msg.method, msg.path, msg.result);
        return;
      }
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
    // Immediately pre-warm isolate in parallel with Monaco download
    try {
      w.postMessage({ id: ++reqSeq, type: "WARM" } satisfies PlaygroundWorkerRequest);
    } catch {}
    return w;
  }

  // Spawn & pre-warm the Worker isolate right away (0ms wait when initial boot triggers!)
  respawnWorker();

  type WorkerRequestPayload =
    | { readonly type: "WARM" }
    | {
        readonly type: "BOOT";
        readonly files: readonly PlaygroundFile[];
        readonly deferOpenApi?: boolean;
        readonly force?: boolean;
      }
    | { readonly type: "REQUEST"; readonly request: PlaygroundHttpRequestInput }
    | { readonly type: "GET_OPENAPI" }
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

  function attachDirectPreviewPort(): void {
    const win = previewIframe?.contentWindow;
    const w = worker;
    if (!win || !w || typeof MessageChannel === "undefined") return;
    try {
      const channel = new MessageChannel();
      w.postMessage(
        {
          id: 0,
          type: "ATTACH_PREVIEW_PORT",
          channelToken: previewChannelToken,
        } satisfies PlaygroundWorkerRequest,
        [channel.port1],
      );
      win.postMessage(
        { __bunestAttachPort: previewChannelToken },
        "*",
        [channel.port2],
      );
      directChannelActive = true;
    } catch {
      directChannelActive = false;
    }
  }

  // -------------------------------------------------------------------------
  // Playground State
  // -------------------------------------------------------------------------
  let activePreset: PlaygroundPreset = PLAYGROUND_PRESETS[0]!;
  let files: PlaygroundFile[] = [];
  let activeFilePath = "";
  let activeTab: TabId = "preview";
  let activeInspectSubTab: InspectSubTabId = "graph";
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
  const presetSelect = document.getElementById("pg-preset-select") as HTMLSelectElement | null;
  const presetDescEl = document.getElementById("pg-preset-desc");
  const statusPill = document.getElementById("pg-status-pill");
  const liveToggleBtn = document.getElementById("pg-live-toggle") as HTMLButtonElement | null;
  const formatBtn = document.getElementById("pg-format-btn") as HTMLButtonElement | null;
  const runBtn = document.getElementById("pg-run-btn") as HTMLButtonElement | null;
  const resetBtn = document.getElementById("pg-reset-btn") as HTMLButtonElement | null;
  const shareBtn = document.getElementById("pg-share-btn") as HTMLButtonElement | null;
  const extToggleBtn = document.getElementById("pg-ext-toggle") as HTMLButtonElement | null;
  const settingsBtn = document.getElementById("pg-settings-btn") as HTMLButtonElement | null;
  const extDrawerEl = document.getElementById("pg-ext-drawer") as HTMLElement | null;
  const drawerBackdropEl = document.getElementById("pg-drawer-backdrop") as HTMLElement | null;
  const extCloseBtn = document.getElementById("pg-ext-close") as HTMLButtonElement | null;
  const extBodyEl = document.getElementById("pg-ext-body") as HTMLElement | null;

  // Persisted IDE Extension Settings (v2 defaults codeLens to false for zero-clutter editing)
  const EXT_STORAGE_KEY = "bunest-pg-extensions-v2";
  const DEFAULT_EXT_SETTINGS: MonacoExtensionSettings = {
    bunestExtension: true,
    codeLens: false,
    officialTsEmit: true,
    minimap: false,
    wordWrap: false,
    stickyScroll: false,
    inlayHints: false,
  };
  let extSettings: MonacoExtensionSettings = { ...DEFAULT_EXT_SETTINGS };
  try {
    const savedExt = localStorage.getItem(EXT_STORAGE_KEY);
    if (savedExt) {
      extSettings = {
        ...DEFAULT_EXT_SETTINGS,
        ...(JSON.parse(savedExt) as Partial<MonacoExtensionSettings>),
      };
    }
  } catch {}
  const persistExtSettings = (): void => {
    try {
      localStorage.setItem(EXT_STORAGE_KEY, JSON.stringify(extSettings));
    } catch {}
  };
  const quickPatchesBar = document.getElementById("pg-quick-patches");
  const explorerToggleBtn = document.getElementById("pg-explorer-toggle") as HTMLButtonElement | null;
  const explorerEl = document.getElementById("pg-explorer") as HTMLElement | null;
  const explorerAddBtn = document.getElementById("pg-explorer-add") as HTMLButtonElement | null;
  const explorerFolderBtn = document.getElementById("pg-explorer-folder") as HTMLButtonElement | null;
  const folderIconEl = document.getElementById("pg-folder-icon") as HTMLElement | null;
  const fileTreeEl = document.getElementById("pg-file-tree") as HTMLElement | null;
  const presetBadgeEl = document.getElementById("pg-bc-badge") as HTMLElement | null;
  const bcIconEl = document.getElementById("pg-bc-icon") as HTMLElement | null;
  const bcFileEl = document.getElementById("pg-bc-file") as HTMLElement | null;
  const langModeEl = document.getElementById("pg-lang-mode") as HTMLElement | null;
  const statusLiveBtn = document.getElementById("pg-status-live") as HTMLButtonElement | null;
  const isolatePillEl = document.getElementById("pg-isolate-pill") as HTMLElement | null;
  const fileTabsEl = document.getElementById("pg-file-tabs");
  const addFileBtn = document.getElementById("pg-add-file-btn") as HTMLButtonElement | null;
  const editorHost = document.getElementById("pg-editor-host")!;
  const cursorPosEl = document.getElementById("pg-cursor-pos");
  const compileMetaEl = document.getElementById("pg-compile-meta");
  const errorDrawerEl = document.getElementById("pg-error-drawer");

  const scenariosBar = document.getElementById("pg-scenarios");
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
  const vpToggleBtn = document.getElementById("pg-vp-toggle") as HTMLButtonElement | null;
  const expandPreviewBtn = document.getElementById("pg-expand-preview") as HTMLButtonElement | null;
  const mobCodeBtn = document.getElementById("pg-mob-code") as HTMLButtonElement | null;
  const mobPreviewBtn = document.getElementById("pg-mob-preview") as HTMLButtonElement | null;
  const toastEl = document.getElementById("pg-toast") as HTMLElement | null;
  const previewStageEl = document.getElementById("pg-preview-stage") as HTMLElement | null;
  const previewIframe = document.getElementById("pg-preview-iframe") as HTMLIFrameElement | null;

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const showToast = (msg: string): void => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2000);
  };

  const tabButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-pg-tab]"),
  );
  const tabPanels = new Map<TabId, HTMLElement>();
  for (const id of ["preview", "pipeline", "inspect", "console"] as TabId[]) {
    const el = document.getElementById(`pg-panel-${id}`);
    if (el) tabPanels.set(id, el);
  }

  const subTabButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-pg-subtab]"),
  );
  const subTabPanels = new Map<InspectSubTabId, HTMLElement>();
  for (const id of ["graph", "routes", "openapi"] as InspectSubTabId[]) {
    const el = document.getElementById(`pg-panel-${id}`);
    if (el) subTabPanels.set(id, el);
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
    extensionSettings: extSettings,
    onChange: handleEditorContentChange,
    onCursorChange: (line, column) => {
      if (cursorPosEl) cursorPosEl.textContent = `Ln ${line}, Col ${column}`;
    },
    onRunShortcut: handleEditorRunShortcut,
    onNavigateFile: (filePath, line, col) => {
      if (!files.some((f) => f.path === filePath)) return;
      activeFilePath = filePath;
      renderFileTabs();
      monacoEditor?.switchFile(filePath, true);
      if (line) monacoEditor?.revealLine(filePath, line, col ?? 1);
    },
    onCodeLensAction: (action, method, fullPath) => {
      if (action === "browser") {
        setActiveTab("preview");
        void navigateBrowserPreview(fullPath, true, "GET");
        return;
      }
      applyRequestInput({ method, path: fullPath });
      setActiveTab("pipeline");
      void sendCurrentRequest();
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
          if (cursorPosEl) cursorPosEl.textContent = `Ln ${line}, Col ${column}`;
        },
      });
      const cur = files.find((f) => f.path === activeFilePath) ?? files[0];
      if (cur) fallbackEditor.setValue(cur.content);
    },
  });

  // -------------------------------------------------------------------------
  // Split-pane Horizontal Resize Handle (persisted + double-click reset 50/50)
  // -------------------------------------------------------------------------
  const splitEl = document.getElementById("pg-split");
  const dividerEl = document.getElementById("pg-divider");
  if (splitEl && dividerEl) {
    try {
      const savedSplit = Number(localStorage.getItem("bunest-pg-split"));
      if (Number.isFinite(savedSplit) && savedSplit >= 28 && savedSplit <= 72) {
        splitEl.style.setProperty("--pg-left-col", `${savedSplit.toFixed(1)}%`);
      }
    } catch {}

    let dragging = false;
    let lastPct = 50;
    dividerEl.addEventListener("pointerdown", (e) => {
      dragging = true;
      dividerEl.setPointerCapture(e.pointerId);
      document.body.classList.add("pg-resizing");
    });
    dividerEl.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = splitEl.getBoundingClientRect();
      lastPct = Math.min(72, Math.max(28, ((e.clientX - rect.left) / rect.width) * 100));
      splitEl.style.setProperty("--pg-left-col", `${lastPct.toFixed(1)}%`);
      editorAdapter.layout();
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("pg-resizing");
      try {
        localStorage.setItem("bunest-pg-split", lastPct.toFixed(1));
      } catch {}
      editorAdapter.layout();
    };
    dividerEl.addEventListener("pointerup", endDrag);
    dividerEl.addEventListener("pointercancel", endDrag);
    dividerEl.addEventListener("dblclick", () => {
      lastPct = 56;
      splitEl.style.setProperty("--pg-left-col", "56%");
      try {
        localStorage.removeItem("bunest-pg-split");
      } catch {}
      editorAdapter.layout();
    });
  }

  // -------------------------------------------------------------------------
  // Live Browser Preview Controller (Embedded iframe + Worker Network Bridge)
  // -------------------------------------------------------------------------
  function syncBrowserNavButtons(): void {
    const hasHistory = browserHistory.length > 1;
    if (browserBackBtn) {
      browserBackBtn.hidden = !hasHistory;
      browserBackBtn.disabled = browserHistoryIdx <= 0;
    }
    if (browserFwdBtn) {
      browserFwdBtn.hidden = !hasHistory;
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
    browserXrayPill.textContent = `${status} · ${durationMs}ms →`;
    browserXrayPill.title = `${method} ${path} → ${status} (${durationMs}ms) — Open Pipeline X-Ray`;
  }

  previewIframe?.addEventListener("load", () => {
    attachDirectPreviewPort();
  });

  onPreviewTracePush = (method, path, result) => {
    lastHttp = result;
    if (result.logs.length > 0) {
      consoleEntries = [...consoleEntries, ...result.logs];
    }
    if (result.ok) {
      const failed = result.stages.find((s) => s.status === "failed");
      const shortCirc = result.stages.find(
        (s) => s.status === "short-circuited",
      );
      selectedStageNum = failed?.num ?? shortCirc?.num ?? "01";
      updateBrowserXrayPill(method, path, result.status, result.durationMs);
    }
    renderPipelinePanel();
    renderConsolePanel();
    updateTabCounters();
  };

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
  // Tabs & Navigation Helpers (4 Top-Level Tabs + 3 Inspect Sub-Tabs)
  // -------------------------------------------------------------------------
  async function ensureOpenApiLoaded(): Promise<PlaygroundOpenApiDocument | null> {
    if (!lastBoot?.ok) return null;
    if (lastBoot.openapi) return lastBoot.openapi;
    if (!lastBoot.isolate?.deferredOpenApi) return null;
    if (openApiFetchPromise) return openApiFetchPromise;

    openApiFetchPromise = (async () => {
      try {
        const msg = await callWorker({ type: "GET_OPENAPI" });
        if (msg.type === "OPENAPI_RESULT" && lastBoot?.ok) {
          lastBoot = {
            ...lastBoot,
            openapi: msg.openapi,
            isolate: lastBoot.isolate
              ? { ...lastBoot.isolate, deferredOpenApi: false }
              : undefined,
          };
          renderOpenApiPanel();
          updateTabCounters();
          return msg.openapi;
        }
      } catch {}
      return null;
    })().finally(() => {
      openApiFetchPromise = null;
    });
    return openApiFetchPromise;
  }

  function setInspectSubTab(subTab: InspectSubTabId): void {
    activeInspectSubTab = subTab;
    subTabButtons.forEach((btn) => {
      const match = btn.getAttribute("data-pg-subtab") === subTab;
      btn.classList.toggle("is-active", match);
      btn.setAttribute("aria-selected", match ? "true" : "false");
    });
    for (const [id, panel] of subTabPanels.entries()) {
      panel.hidden = id !== subTab;
    }
    if (subTab === "openapi") {
      void ensureOpenApiLoaded();
    }
  }

  function setActiveTab(tab: TabId | InspectSubTabId): void {
    const topTab: TabId = isInspectSubTab(tab) ? "inspect" : tab;
    if (isInspectSubTab(tab)) {
      setInspectSubTab(tab);
    }
    activeTab = topTab;
    tabButtons.forEach((btn) => {
      const match = btn.getAttribute("data-pg-tab") === topTab;
      btn.classList.toggle("is-active", match);
      btn.setAttribute("aria-selected", match ? "true" : "false");
    });
    for (const [id, panel] of tabPanels.entries()) {
      panel.hidden = id !== topTab;
    }
    if (topTab === "inspect") {
      setInspectSubTab(activeInspectSubTab);
    }
    if (topTab === "preview" && lastBoot?.ok && !lastPreviewResponse) {
      const initialPath = resolveInitialPreviewPath(lastBoot.routes);
      browserHistory = [initialPath];
      browserHistoryIdx = 0;
      void navigateBrowserPreview(initialPath, false);
    }
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-pg-tab") as TabId | InspectSubTabId | null;
      if (tab) setActiveTab(tab);
    });
  });

  subTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const sub = btn.getAttribute("data-pg-subtab");
      if (sub && isInspectSubTab(sub)) {
        setInspectSubTab(sub);
      }
    });
  });

  function updateTabCounters(): void {
    const routesCount = lastBoot?.ok ? lastBoot.routes.length : 0;
    const opsCount = lastBoot?.ok
      ? lastBoot.openapi
        ? Object.values(lastBoot.openapi.paths).reduce(
            (acc, p) => acc + Object.keys(p).length,
            0,
          )
        : lastBoot.isolate?.deferredOpenApi
          ? routesCount
          : 0
      : 0;
    const setBadge = (
      tab: "routes" | "openapi" | "console",
      count: number,
      hideWhenZero = false,
    ) => {
      const badge = document.querySelector<HTMLElement>(
        `[data-pg-tab-count="${tab}"]`,
      );
      if (!badge) return;
      badge.textContent = String(count);
      if (hideWhenZero) {
        badge.hidden = count === 0;
      }
    };
    setBadge("routes", routesCount);
    setBadge("openapi", opsCount);
    setBadge("console", consoleEntries.length, true);
  }

  // -------------------------------------------------------------------------
  // File Tabs & Presets Rendering
  // -------------------------------------------------------------------------
  function renderPresetOptions(): void {
    if (!presetSelect) return;
    presetSelect.innerHTML = PLAYGROUND_PRESETS.map(
      (p) => `<option value="${esc(p.id)}">${esc(p.title[LANG])}</option>`,
    ).join("");
  }

  function starterContentForFile(path: string): string {
    const lower = path.toLowerCase();
    const base = lower.split("/").pop() ?? lower;
    if (base === ".env" || base.startsWith(".env.") || lower.endsWith(".env")) {
      return `# Loaded automatically into process.env\nAPP_NAME=My Bunest App\nAPI_VERSION=v1\n`;
    }
    if (lower.endsWith(".tsx")) {
      return `import { Controller, Get } from "@bunest/core";\n\nexport function Banner(props: { title: string }) {\n  return (\n    <section style={{ padding: "20px", fontFamily: "system-ui" }}>\n      <h2>{props.title}</h2>\n      <p>Rendered live from TSX inside Bunest!</p>\n    </section>\n  );\n}\n\n@Controller("/tsx")\nexport class TsxController {\n  @Get("/")\n  index() {\n    return <Banner title="Hello Bunest TSX!" />;\n  }\n}\n`;
    }
    if (lower.endsWith(".html") || lower.endsWith(".htm")) {
      return `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <title>Bunest Page</title>\n</head>\n<body>\n  <h1>Hello from index.html</h1>\n</body>\n</html>\n`;
    }
    if (lower.endsWith(".css") || lower.endsWith(".scss")) {
      return `:root {\n  --accent: #e0234e;\n}\n\nbody {\n  font-family: system-ui, sans-serif;\n  margin: 0;\n  padding: 20px;\n}\n`;
    }
    if (lower.endsWith(".json")) {
      return `{\n  "name": "bunest-demo",\n  "features": ["monaco", "tsx", "live-preview"]\n}\n`;
    }
    if (lower.endsWith(".sql")) {
      return `SELECT id, title, completed\nFROM todos\nWHERE completed = false\nORDER BY id DESC;\n`;
    }
    if (lower.endsWith(".md")) {
      return `# Notes\n\nImport this file in TypeScript via \`import notes from "./${path}";\`.\n`;
    }
    if (lower.endsWith(".graphql") || lower.endsWith(".gql")) {
      return `type Query {\n  hello(name: String): String!\n}\n`;
    }
    return `import { Injectable } from "@bunest/core";\n\n@Injectable()\nexport class CustomService {\n  ping() {\n    return { ok: true };\n  }\n}\n`;
  }

  function createAndOpenFile(rawName: string): void {
    const clean = rawName.trim().replace(/^\/+/, "");
    if (!clean) return;
    const base = clean.split("/").pop() ?? clean;
    const finalPath = base.startsWith(".") || base.includes(".") ? clean : `${clean}.ts`;
    if (files.some((f) => f.path === finalPath)) {
      selectFile(finalPath);
      return;
    }
    files = [...files, { path: finalPath, content: starterContentForFile(finalPath) }];
    activeFilePath = finalPath;
    editorAdapter.syncFiles(files, finalPath);
    renderFileTabs();
    void bootCurrentProject(true, false);
  }

  function promptNewFile(): void {
    const promptMsg =
      LANG === "vi"
        ? "Nhập tên file (hỗ trợ .ts, .tsx, .js, .html, .css, .json, .env, .sql, .md, .gql):"
        : "Enter file name (.ts, .tsx, .js, .html, .css, .json, .env, .sql, .md, .gql):";
    const raw = window.prompt(promptMsg, "widget.tsx");
    if (raw) createAndOpenFile(raw);
  }

  function deleteFileByPath(path: string): void {
    if (!path || files.length <= 1) return;
    files = files.filter((f) => f.path !== path);
    if (activeFilePath === path) {
      activeFilePath = files[0]!.path;
    }
    editorAdapter.syncFiles(files, activeFilePath);
    renderFileTabs();
    void bootCurrentProject(true, false);
  }

  function syncBreadcrumbs(): void {
    if (presetBadgeEl) presetBadgeEl.textContent = activePreset.badge;
    if (bcIconEl && activeFilePath) {
      bcIconEl.innerHTML = materialFileIconSvg(activeFilePath, 14);
    }
    if (bcFileEl) bcFileEl.textContent = activeFilePath;
    if (langModeEl) langModeEl.textContent = languageModeLabel(activeFilePath);
  }

  function renderFileTree(): void {
    if (!fileTreeEl) return;
    const canClose = files.length > 1;
    fileTreeEl.innerHTML = files
      .map((f) => {
        const active = f.path === activeFilePath;
        return `<div class="pg-tree-item${active ? " is-active" : ""}" role="treeitem" aria-selected="${active ? "true" : "false"}" data-tree-select="${esc(f.path)}">
          ${materialFileIconSvg(f.path, 16)}
          <span class="pg-tree-name" title="${esc(f.path)}">${esc(f.path)}</span>
          ${canClose ? `<button type="button" class="pg-tree-del" data-tree-del="${esc(f.path)}" aria-label="Delete ${esc(f.path)}" title="Delete">${MATERIAL_UI_ICONS.close(13)}</button>` : ""}
        </div>`;
      })
      .join("");

    fileTreeEl.querySelectorAll("[data-tree-select]").forEach((row) => {
      row.addEventListener("click", () => {
        const path = row.getAttribute("data-tree-select");
        if (path) selectFile(path);
      });
    });

    fileTreeEl.querySelectorAll("[data-tree-del]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const path = btn.getAttribute("data-tree-del");
        if (path) deleteFileByPath(path);
      });
    });
  }

  function renderFileTabs(): void {
    if (!fileTabsEl) return;
    const tabsHtml = files
      .map((f) => {
        const active = f.path === activeFilePath;
        const canClose = files.length > 1;
        return `<div class="pg-file-tab${active ? " is-active" : ""}" data-file-path="${esc(f.path)}">
          <button type="button" class="pg-file-tab-btn" data-select-file="${esc(f.path)}">${materialFileIconSvg(f.path, 15)}<span>${esc(f.path)}</span></button>
          ${canClose ? `<button type="button" class="pg-file-close" data-delete-file="${esc(f.path)}" aria-label="Close ${esc(f.path)}">${MATERIAL_UI_ICONS.close(13)}</button>` : ""}
        </div>`;
      })
      .join("");

    fileTabsEl.innerHTML = tabsHtml;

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
        if (path) deleteFileByPath(path);
      });
    });

    renderFileTree();
    syncBreadcrumbs();
  }

  function selectFile(path: string): void {
    const target = files.find((f) => f.path === path);
    if (!target) return;
    activeFilePath = target.path;
    editorAdapter.switchFile(target.path, true);
    renderFileTabs();
  }

  function renderQuickPatches(): void {
    if (!quickPatchesBar) return;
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
    if (!scenariosBar) return;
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
  function setStatus(
    kind: "booting" | "ready" | "error",
    text: string,
    title?: string,
  ): void {
    if (!statusPill) return;
    statusPill.className = `pg-status-pill is-${kind}`;
    statusPill.innerHTML = `<span>${esc(text)}</span>`;
    if (title !== undefined) statusPill.title = title;
  }

  const setButtonLabel = (btn: HTMLButtonElement | null, text: string): void => {
    if (!btn) return;
    const span = btn.querySelector("span");
    if (span) span.textContent = text;
    else btn.textContent = text;
  };

  async function bootCurrentProject(
    runLiveRefresh: boolean,
    fromLiveTyping = false,
    force = false,
  ): Promise<void> {
    if (isBooting) {
      pendingReboot = true;
      pendingRebootAutoRefresh = pendingRebootAutoRefresh || runLiveRefresh;
      return;
    }
    isBooting = true;
    stopReplay();
    if (runBtn) runBtn.disabled = true;
    setButtonLabel(runBtn, T.running);
    setStatus("booting", "…", T.statusBooting);

    try {
      // Dual-lane cold boot: on very first load, don't block 2.5s waiting for Monaco TS worker;
      // boot immediately via fast AST transpiler while Monaco loads in parallel.
      const filesToBoot = monacoEditor
        ? await monacoEditor.emitFilesWithTypeScript(files, {
            waitForReadyMs: hasCompletedFirstBoot ? 2500 : 0,
          })
        : files;
      const isViewingOpenApi =
        activeTab === "inspect" && activeInspectSubTab === "openapi";
      const msg = await callWorker({
        type: "BOOT",
        files: filesToBoot,
        deferOpenApi: !isViewingOpenApi,
        force,
      });
      if (msg.type !== "BOOT_RESULT") return;
      hasCompletedFirstBoot = true;
      lastBoot = msg.result;

      if (msg.result.ok) {
        consoleEntries = [...msg.result.logs];
        if (errorDrawerEl) {
          errorDrawerEl.hidden = true;
          errorDrawerEl.innerHTML = "";
        }
        editorAdapter.setDiagnostics([]);
        const iso = msg.result.isolate;
        const isoTag = iso?.snapshotHit
          ? "0ms hit"
          : `${msg.result.bootMs}ms`;
        setStatus(
          "ready",
          isoTag,
          `${T.statusReady} — ${msg.result.bootMs}ms (${msg.result.routes.length} routes${iso ? `, ${iso.state} isolate, ${iso.cacheHits}/${iso.totalCodeFiles} cached` : ""})`,
        );
        if (isolatePillEl && iso) {
          const stateLabel = iso.state === "cold" ? "Cold" : "Warm";
          const cacheSuffix = iso.snapshotHit
            ? " · 0ms hit"
            : iso.cacheHits > 0
              ? ` · ${iso.cacheHits}/${iso.totalCodeFiles} cached`
              : "";
          isolatePillEl.textContent = `Isolate: ${stateLabel}${cacheSuffix}`;
          isolatePillEl.title = `Edge Isolate (${stateLabel}) • Transpile ${msg.result.transpileMs}ms • Boot ${msg.result.bootMs}ms • Cache ${iso.cacheHits}/${iso.totalCodeFiles} • Lazy pkgs: ${iso.lazyPackagesLoaded.length > 0 ? iso.lazyPackagesLoaded.join(", ") : "none"} • Direct MessagePort: ${directChannelActive ? "active" : "standby"}`;
        }
        if (compileMetaEl) {
          compileMetaEl.textContent = `TS ${msg.result.transpileMs}ms · Boot ${msg.result.bootMs}ms`;
        }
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
        const codeLabel = bootErr.code ? `${bootErr.code} · ` : "";
        setStatus("error", `${codeLabel}${bootErr.name}`, bootErr.message);
        if (compileMetaEl) {
          compileMetaEl.textContent = bootErr.phase.toUpperCase();
        }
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
      setStatus("error", T.statusError, message);
      renderErrorDrawer(lastBoot);
      renderPreviewError(lastBoot);
    } finally {
      isBooting = false;
      if (runBtn) runBtn.disabled = false;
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
    if (!errorDrawerEl) return;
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
    const panel = subTabPanels.get("graph");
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
    const panel = subTabPanels.get("routes");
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
      btn.addEventListener("click", async () => {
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
          const doc = (lastBoot?.ok ? lastBoot.openapi : null) ?? (await ensureOpenApiLoaded());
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
    const panel = subTabPanels.get("openapi");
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
    if (presetSelect) presetSelect.value = preset.id;
    if (presetDescEl) presetDescEl.textContent = preset.subtitle[LANG];
    files = (customFiles ?? preset.files).map((f) => ({ ...f }));
    activeFilePath =
      customActive && files.some((f) => f.path === customActive)
        ? customActive
        : files[0]!.path;
    lastHttp = null;
    lastPreviewResponse = null;
    consoleEntries = [];
    selectedGraphNodeId = null;
    browserHistory = ["/"];
    browserHistoryIdx = 0;
    browserCurrentPath = "/";
    if (browserXrayPill) browserXrayPill.hidden = true;
    syncBrowserNavButtons();
    updateTabCounters();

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
  presetSelect?.addEventListener("change", () => {
    const next = getPresetById(presetSelect.value);
    const url = new URL(window.location.href);
    url.searchParams.set("preset", next.id);
    url.hash = "";
    history.replaceState({}, "", url.toString());
    loadPreset(next);
  });

  const setLiveMode = (next: boolean): void => {
    liveMode = next;
    liveToggleBtn?.classList.toggle("is-on", liveMode);
    liveToggleBtn?.setAttribute("aria-pressed", liveMode ? "true" : "false");
    if (statusLiveBtn) {
      statusLiveBtn.classList.toggle("is-on", liveMode);
      statusLiveBtn.setAttribute("aria-pressed", liveMode ? "true" : "false");
      const lbl = statusLiveBtn.querySelector("span");
      if (lbl) {
        lbl.textContent =
          LANG === "vi"
            ? liveMode
              ? "Live: Bật"
              : "Live: Tắt"
            : liveMode
              ? "Live: On"
              : "Live: Off";
      }
    }
    if (liveMode) {
      void bootCurrentProject(true, false);
    }
  };

  liveToggleBtn?.addEventListener("click", () => setLiveMode(!liveMode));
  statusLiveBtn?.addEventListener("click", () => setLiveMode(!liveMode));

  const runFormatAction = (): void => {
    editorAdapter.formatDocument();
    setExtensionsOpen(false);
    showToast(LANG === "vi" ? "Đã định dạng code" : "Document formatted");
  };

  formatBtn?.addEventListener("click", runFormatAction);
  document.querySelectorAll<HTMLButtonElement>('[data-pg-action="format"]').forEach((btn) => {
    btn.addEventListener("click", runFormatAction);
  });

  // -------------------------------------------------------------------------
  // Extensions, File Templates & 14 @bunest/* Runtime Packages Drawer
  // -------------------------------------------------------------------------
  const RUNTIME_PACKAGES: ReadonlyArray<{
    readonly pkg: string;
    readonly desc: { en: string; vi: string };
    readonly sample: string;
  }> = [
    { pkg: "@bunest/core", desc: { en: "DI, @Controller, 11-Stage Pipeline, defineRoutes", vi: "DI, @Controller, Pipeline 11 bước, defineRoutes" }, sample: 'import { Controller, Get, Injectable, Module } from "@bunest/core";' },
    { pkg: "@bunest/validation", desc: { en: "@Prop single-decorator DTO & ValidationPipe", vi: "DTO 1 decorator @Prop & ValidationPipe" }, sample: 'import { Prop, ValidationPipe } from "@bunest/validation";' },
    { pkg: "@bunest/swagger", desc: { en: "Auto OpenAPI 3.1 DocumentBuilder & SwaggerModule", vi: "Tự sinh tài liệu OpenAPI 3.1 trực tiếp" }, sample: 'import { DocumentBuilder, SwaggerModule } from "@bunest/swagger";' },
    { pkg: "@bunest/security", desc: { en: "JwtService, ThrottlerModule, @Roles, @Public", vi: "JwtService, ThrottlerModule, @Roles, @Public" }, sample: 'import { JwtService, Roles } from "@bunest/security";' },
    { pkg: "@bunest/resilience", desc: { en: "@Retry, @Timeout, @CircuitBreaker, @Idempotent", vi: "@Retry, @Timeout, @CircuitBreaker, @Idempotent" }, sample: 'import { Retry, Timeout } from "@bunest/resilience";' },
    { pkg: "@bunest/graphql", desc: { en: "Code-first @Resolver, @ObjectType, @Query", vi: "GraphQL code-first @Resolver, @ObjectType, @Query" }, sample: 'import { Resolver, Query, ObjectType, Field } from "@bunest/graphql";' },
    { pkg: "@bunest/observability", desc: { en: "DevtoolsService, @Span tracing, Health & Metrics", vi: "DevtoolsService, @Span tracing, Health & Metrics" }, sample: 'import { Span } from "@bunest/observability";' },
    { pkg: "@bunest/cache", desc: { en: "CacheModule & in-memory CacheManager", vi: "CacheModule & CacheManager trong bộ nhớ" }, sample: 'import { CacheModule, CacheManager } from "@bunest/cache";' },
    { pkg: "@bunest/messaging", desc: { en: "EventEmitter2, @OnEvent, CQRS CommandBus", vi: "EventEmitter2, @OnEvent, CQRS CommandBus" }, sample: 'import { EventEmitterModule, OnEvent } from "@bunest/messaging";' },
    { pkg: "@bunest/mail", desc: { en: "MailerService with in-memory preview transport", vi: "MailerService chạy thử trong bộ nhớ" }, sample: 'import { MailModule, MailerService } from "@bunest/mail";' },
    { pkg: "@bunest/storage", desc: { en: "StorageService & MemoryStorageDriver", vi: "StorageService & MemoryStorageDriver" }, sample: 'import { StorageModule, StorageService } from "@bunest/storage";' },
    { pkg: "@bunest/workflows", desc: { en: "Durable @Workflow & @Step orchestrator", vi: "Durable @Workflow & @Step" }, sample: 'import { WorkflowsModule, Workflow, Step } from "@bunest/workflows";' },
    { pkg: "@bunest/ai", desc: { en: "AiModule, FakeModel & agent tools", vi: "AiModule, FakeModel & agent tools" }, sample: 'import { AiModule, FakeModel } from "@bunest/ai";' },
    { pkg: "@bunest/testing", desc: { en: "Test.createTestingModule utilities", vi: "Tiện ích kiểm thử Test.createTestingModule" }, sample: 'import { Test } from "@bunest/testing";' },
    { pkg: "bunest/jsx", desc: { en: "Zero-dep JSX/TSX -> HTML runtime (h, raw, Fragment)", vi: "Runtime JSX/TSX -> HTML không phụ thuộc ngoài" }, sample: 'import { raw, renderToHtml } from "bunest/jsx";' },
  ];

  const FILE_EXT_TEMPLATES: ReadonlyArray<{ readonly label: string; readonly name: string; readonly cls: string }> = [
    { label: ".tsx", name: "page.tsx", cls: "ext-tsx" },
    { label: ".ts", name: "feature.service.ts", cls: "ext-ts" },
    { label: ".html", name: "page.html", cls: "ext-html" },
    { label: ".css", name: "extra.css", cls: "ext-css" },
    { label: ".json", name: "config.json", cls: "ext-json" },
    { label: ".env", name: ".env", cls: "ext-env" },
    { label: ".sql", name: "queries.sql", cls: "ext-sql" },
    { label: ".md", name: "README.md", cls: "ext-md" },
    { label: ".gql", name: "schema.gql", cls: "ext-gql" },
  ];

  function renderExtensionsDrawer(): void {
    if (!extBodyEl) return;
    const isVi = LANG === "vi";
    const toggleItem = (
      key: keyof MonacoExtensionSettings,
      title: string,
      desc: string,
    ): string => {
      const checked = extSettings[key];
      return `<label class="pg-ext-row">
        <div class="pg-ext-info">
          <strong>${esc(title)}</strong>
          <span>${esc(desc)}</span>
        </div>
        <input type="checkbox" class="pg-ext-check" data-ext-key="${key}"${checked ? " checked" : ""} />
      </label>`;
    };

    const ideSection = `<div class="pg-ext-section">
      <div class="pg-ext-sec-title">${isVi ? "Bunest IDE & Trình biên dịch" : "Bunest IDE & Compiler Extensions"}</div>
      ${toggleItem("bunestExtension", "Bunest Language Extension", isVi ? "Chẩn đoán tĩnh BUNEST001–011, Quick Fix, Hover ADR-008 & Snippets" : "Live BUNEST001–011 rules, Quick Fixes, ADR-008 Hover & Snippets")}
      ${toggleItem("codeLens", isVi ? "Route CodeLens (tùy chọn)" : "Route CodeLens (opt-in)", isVi ? "Hiện nút ▶ Send / Open Browser / X-Ray ngay trên mỗi @Get/@Post" : "Show inline ▶ Send / Open Browser / X-Ray actions above @Get/@Post")}
      ${toggleItem("officialTsEmit", "TypeScript 5.9 + TSX Compiler", isVi ? "Biên dịch mọi cú pháp TS 5.9, satisfies, const enum, decorators & TSX" : "Official Microsoft TS 5.9 emit: satisfies, const enum, decorators & TSX")}
    </div>`;

    const editorSection = `<div class="pg-ext-section">
      <div class="pg-ext-sec-title">${isVi ? "Tiện ích Monaco Editor" : "Monaco Editor Power-Ups"}</div>
      ${toggleItem("minimap", "Minimap", isVi ? "Bản đồ thu nhỏ code bên phải" : "Overview minimap scrollbar")}
      ${toggleItem("wordWrap", "Word Wrap", isVi ? "Tự động xuống dòng dài" : "Soft-wrap long lines")}
      ${toggleItem("stickyScroll", "Sticky Scroll", isVi ? "Ghim tên class/hàm trên đầu khi cuộn" : "Pin enclosing class/method header while scrolling")}
      ${toggleItem("inlayHints", "Inlay Type Hints", isVi ? "Hiển thị gợi ý kiểu tham số nội tuyến" : "Inline TypeScript type & parameter hints")}
    </div>`;

    const fileSection = `<div class="pg-ext-section">
      <div class="pg-ext-sec-title">${isVi ? "Tạo nhanh file theo đuôi mở rộng" : "Quick-Add Any File Extension"}</div>
      <div class="pg-ext-chips">
        ${FILE_EXT_TEMPLATES.map((t) => `<button type="button" class="pg-ext-file-chip" data-create-ext="${esc(t.name)}">${materialFileIconSvg(t.name, 14)}<span>+ ${esc(t.label)}</span></button>`).join("")}
      </div>
    </div>`;

    const pkgSection = `<div class="pg-ext-section">
      <div class="pg-ext-sec-title">${isVi ? "14 Gói @bunest/* & JSX có sẵn trong Sandbox" : "14 Built-in @bunest/* Packages & JSX Runtime"}</div>
      <div class="pg-pkg-list">
        ${RUNTIME_PACKAGES.map((p) => `<div class="pg-pkg-item">
          <div class="pg-pkg-meta"><code>${esc(p.pkg)}</code><span>${esc(p.desc[LANG])}</span></div>
          <button type="button" class="pg-btn pg-btn-xs" data-copy-import="${esc(p.sample)}">${isVi ? "Chép import" : "Copy import"}</button>
        </div>`).join("")}
      </div>
    </div>`;

    extBodyEl.innerHTML = `${ideSection}${editorSection}${fileSection}${pkgSection}`;

    extBodyEl.querySelectorAll<HTMLInputElement>("[data-ext-key]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const key = cb.getAttribute("data-ext-key") as keyof MonacoExtensionSettings;
        extSettings = { ...extSettings, [key]: cb.checked };
        persistExtSettings();
        monacoEditor?.updateExtensionSettings(extSettings);
        if (key === "officialTsEmit") {
          void bootCurrentProject(true, false);
        }
      });
    });

    extBodyEl.querySelectorAll<HTMLButtonElement>("[data-create-ext]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-create-ext");
        if (!name) return;
        createAndOpenFile(name);
        setExtensionsOpen(false);
      });
    });

    extBodyEl.querySelectorAll<HTMLButtonElement>("[data-copy-import]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const snippet = btn.getAttribute("data-copy-import") ?? "";
        try {
          await navigator.clipboard.writeText(snippet);
          const prev = btn.textContent;
          btn.textContent = T.copiedJson;
          btn.classList.add("is-copied");
          setTimeout(() => {
            btn.textContent = prev;
            btn.classList.remove("is-copied");
          }, 1400);
        } catch {}
      });
    });
  }

  // VS Code Explorer Sidebar Toggle (open by default on >=1400px desktop, collapsed on narrower laptops)
  const EXPLORER_STORAGE_KEY = "bunest-pg-explorer-v2";
  const setExplorerOpen = (open: boolean, persist = false): void => {
    if (!explorerEl || !explorerToggleBtn) return;
    explorerEl.classList.toggle("is-collapsed", !open);
    explorerToggleBtn.classList.toggle("is-active", open);
    explorerToggleBtn.setAttribute("aria-pressed", open ? "true" : "false");
    if (persist) {
      try {
        localStorage.setItem(EXPLORER_STORAGE_KEY, open ? "1" : "0");
      } catch {}
    }
    editorAdapter.layout();
  };
  let initialExplorerOpen = window.innerWidth >= 1400;
  try {
    const savedExplorer = localStorage.getItem(EXPLORER_STORAGE_KEY);
    if (savedExplorer === "1") initialExplorerOpen = true;
    else if (savedExplorer === "0") initialExplorerOpen = false;
  } catch {}
  setExplorerOpen(initialExplorerOpen, false);

  explorerToggleBtn?.addEventListener("click", () => {
    if (!explorerEl) return;
    setExplorerOpen(explorerEl.classList.contains("is-collapsed"), true);
  });

  let folderOpen = true;
  explorerFolderBtn?.addEventListener("click", () => {
    folderOpen = !folderOpen;
    explorerFolderBtn.classList.toggle("is-closed", !folderOpen);
    explorerFolderBtn.setAttribute("aria-expanded", folderOpen ? "true" : "false");
    fileTreeEl?.classList.toggle("is-hidden", !folderOpen);
    if (folderIconEl) {
      folderIconEl.innerHTML = materialFolderIconSvg(folderOpen, 15);
    }
  });

  explorerAddBtn?.addEventListener("click", promptNewFile);
  addFileBtn?.addEventListener("click", promptNewFile);

  // Expand / Restore Right Pane Fullscreen Toggle
  const setPreviewExpanded = (expanded: boolean): void => {
    splitEl?.classList.toggle("is-preview-expanded", expanded);
    expandPreviewBtn?.classList.toggle("is-active", expanded);
    expandPreviewBtn?.setAttribute("aria-pressed", expanded ? "true" : "false");
    if (!expanded) editorAdapter.layout();
  };
  expandPreviewBtn?.addEventListener("click", () => {
    if (!splitEl) return;
    setPreviewExpanded(!splitEl.classList.contains("is-preview-expanded"));
  });

  // Mobile Code / Preview View Switcher (< 900px)
  const setMobilePane = (mode: "code" | "preview"): void => {
    const isPrev = mode === "preview";
    splitEl?.classList.toggle("is-mob-preview", isPrev);
    mobCodeBtn?.classList.toggle("is-active", !isPrev);
    mobCodeBtn?.setAttribute("aria-selected", !isPrev ? "true" : "false");
    mobPreviewBtn?.classList.toggle("is-active", isPrev);
    mobPreviewBtn?.setAttribute("aria-selected", isPrev ? "true" : "false");
    if (!isPrev) editorAdapter.layout();
  };
  mobCodeBtn?.addEventListener("click", () => setMobilePane("code"));
  mobPreviewBtn?.addEventListener("click", () => setMobilePane("preview"));

  // Single Mobile Preview Viewport Toggle (390px phone frame)
  const setPreviewViewport = (isMobile: boolean): void => {
    previewStageEl?.classList.toggle("is-mobile", isMobile);
    vpToggleBtn?.classList.toggle("is-active", isMobile);
    vpToggleBtn?.setAttribute("aria-pressed", isMobile ? "true" : "false");
  };
  vpToggleBtn?.addEventListener("click", () => {
    const nextMobile = !previewStageEl?.classList.contains("is-mobile");
    setPreviewViewport(nextMobile);
  });

  const setExtensionsOpen = (open: boolean): void => {
    if (!extDrawerEl) return;
    extDrawerEl.hidden = !open;
    if (drawerBackdropEl) drawerBackdropEl.hidden = !open;
    extToggleBtn?.classList.toggle("is-active", open);
    extToggleBtn?.setAttribute("aria-expanded", open ? "true" : "false");
    settingsBtn?.classList.toggle("is-active", open);
    settingsBtn?.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) renderExtensionsDrawer();
  };

  const toggleExtensionsDrawer = (): void => {
    if (!extDrawerEl) return;
    setExtensionsOpen(Boolean(extDrawerEl.hidden));
  };

  extToggleBtn?.addEventListener("click", toggleExtensionsDrawer);
  settingsBtn?.addEventListener("click", toggleExtensionsDrawer);

  extCloseBtn?.addEventListener("click", () => {
    setExtensionsOpen(false);
  });

  drawerBackdropEl?.addEventListener("click", () => {
    setExtensionsOpen(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (extDrawerEl && !extDrawerEl.hidden) {
      setExtensionsOpen(false);
    } else if (splitEl?.classList.contains("is-preview-expanded")) {
      setPreviewExpanded(false);
    }
  });

  runBtn?.addEventListener("click", () => {
    if (bootDebounce) clearTimeout(bootDebounce);
    void bootCurrentProject(true, false, true);
  });

  const runResetAction = (): void => {
    const url = new URL(window.location.href);
    url.hash = "";
    history.replaceState({}, "", url.toString());
    void callWorker({ type: "RESET" }).catch(() => {});
    loadPreset(activePreset);
    setExtensionsOpen(false);
    showToast(LANG === "vi" ? "Đã khôi phục mã nguồn mẫu" : "Preset reset to default");
  };

  resetBtn?.addEventListener("click", runResetAction);
  document.querySelectorAll<HTMLButtonElement>('[data-pg-action="reset"]').forEach((btn) => {
    btn.addEventListener("click", runResetAction);
  });

  shareBtn?.addEventListener("click", async () => {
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
    shareBtn.classList.add("is-copied");
    showToast(LANG === "vi" ? "Đã sao chép link chia sẻ!" : "Share URL copied to clipboard!");
    setTimeout(() => {
      shareBtn.classList.remove("is-copied");
    }, 1600);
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
