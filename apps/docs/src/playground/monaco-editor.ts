/**
 * Self-hosted Monaco Editor controller for the Bunest Interactive Playground.
 *
 * Loads the pre-minified Monaco AMD bundle from `${basePath}/assets/monaco/vs/`
 * (zero external CDN), configures TypeScript 5.x language services with
 * Bunest's legacy decorator settings + `@bunest/*` ambient `.d.ts` definitions,
 * and manages multi-file virtual models with preserved view states, live
 * diagnostics markers, and cross-tab Go-to-Definition.
 */
import { BUNEST_PLAYGROUND_DTS } from "./bunest-dts";
import type { PlaygroundFile } from "./protocol";

export interface MonacoDiagnosticInput {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly severity?: "error" | "warning";
}

export interface MonacoEditorOptions {
  readonly container: HTMLElement;
  readonly basePath: string;
  readonly theme: "dark" | "light";
  readonly onChange: (filePath: string, value: string) => void;
  readonly onCursorChange?: (line: number, column: number) => void;
  readonly onRunShortcut?: () => void;
  readonly onNavigateFile?: (filePath: string, line?: number, column?: number) => void;
  readonly onReady?: () => void;
  readonly onError?: (err: Error) => void;
}

// Structural types for the AMD-loaded `window.monaco` runtime API
interface MonacoDisposable {
  dispose(): void;
}

interface MonacoUri {
  readonly path: string;
  toString(): string;
}

interface MonacoPosition {
  readonly lineNumber: number;
  readonly column: number;
}

interface MonacoSelection {
  readonly startLineNumber: number;
  readonly startColumn: number;
}

interface MonacoTextModel {
  readonly uri: MonacoUri;
  getValue(): string;
  setValue(value: string): void;
  getLineMaxColumn(lineNumber: number): number;
  getLineCount(): number;
  isDisposed(): boolean;
  dispose(): void;
}

interface MonacoStandaloneCodeEditor {
  getModel(): MonacoTextModel | null;
  setModel(model: MonacoTextModel | null): void;
  saveViewState(): unknown;
  restoreViewState(state: unknown): void;
  setPosition(position: MonacoPosition): void;
  revealLineInCenter(lineNumber: number): void;
  focus(): void;
  layout(): void;
  getAction(id: string): { run(): Promise<void> } | null;
  addCommand(keybinding: number, handler: () => void): string | null;
  onDidChangeModelContent(listener: () => void): MonacoDisposable;
  onDidChangeCursorPosition(
    listener: (e: { position: MonacoPosition }) => void,
  ): MonacoDisposable;
  dispose(): void;
}

interface MonacoMarkerData {
  readonly severity: number;
  readonly message: string;
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
}

interface MonacoApi {
  readonly KeyMod: { readonly CtrlCmd: number; readonly Shift: number };
  readonly KeyCode: { readonly Enter: number; readonly KeyS: number };
  readonly MarkerSeverity: { readonly Error: number; readonly Warning: number };
  readonly Uri: { parse(value: string): MonacoUri };
  readonly editor: {
    create(
      domElement: HTMLElement,
      options: Record<string, unknown>,
    ): MonacoStandaloneCodeEditor;
    createModel(
      value: string,
      language: string,
      uri: MonacoUri,
    ): MonacoTextModel;
    getModel(uri: MonacoUri): MonacoTextModel | null;
    setModelMarkers(
      model: MonacoTextModel,
      owner: string,
      markers: MonacoMarkerData[],
    ): void;
    defineTheme(name: string, data: Record<string, unknown>): void;
    setTheme(name: string): void;
    registerEditorOpener(opener: {
      openCodeEditor(
        source: unknown,
        resource: MonacoUri,
        selectionOrPosition?: MonacoSelection | MonacoPosition,
      ): boolean | Promise<boolean>;
    }): MonacoDisposable;
  };
  readonly languages: {
    readonly typescript: {
      readonly ScriptTarget: { readonly ES2022: number };
      readonly ModuleKind: { readonly ESNext: number };
      readonly ModuleResolutionKind: { readonly NodeJs: number };
      readonly typescriptDefaults: {
        setCompilerOptions(options: Record<string, unknown>): void;
        setDiagnosticsOptions(options: Record<string, unknown>): void;
        setEagerModelSync(value: boolean): void;
        addExtraLib(content: string, filePath?: string): MonacoDisposable;
      };
    };
  };
}

interface AmdRequire {
  (deps: string[], onLoad: (monaco: MonacoApi) => void, onError?: (err: unknown) => void): void;
  config(cfg: { paths: Record<string, string> }): void;
}

declare global {
  interface Window {
    monaco?: MonacoApi;
    require?: AmdRequire;
  }
}

let monacoLoadPromise: Promise<MonacoApi> | null = null;
let bunestDefaultsConfigured = false;

function normalizeFilePath(path: string): string {
  return path.replace(/^\/+/, "");
}

function modelUriString(filePath: string): string {
  return `file:///${normalizeFilePath(filePath)}`;
}

function languageForFile(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  if (lower.endsWith(".css")) return "css";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "javascript";
  return "typescript";
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-monaco-loader="true"]`,
    );
    if (existing) {
      if (window.require && typeof window.require.config === "function") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error(`Failed to load Monaco loader at ${src}`)),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.monacoLoader = "true";
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error(`Failed to load Monaco loader at ${src}`));
    document.head.appendChild(script);
  });
}

function loadMonacoRuntime(basePath: string): Promise<MonacoApi> {
  if (window.monaco) {
    return Promise.resolve(window.monaco);
  }
  if (monacoLoadPromise) {
    return monacoLoadPromise;
  }

  const normalizedBase = basePath.replace(/\/+$/, "");
  const vsPath = `${normalizedBase}/assets/monaco/vs`;
  const vsAbsUrl = new URL(vsPath, window.location.origin).href;
  const loaderUrl = `${vsAbsUrl}/loader.js`;

  monacoLoadPromise = loadScriptOnce(loaderUrl).then(
    () =>
      new Promise<MonacoApi>((resolve, reject) => {
        const amdRequire = window.require;
        if (!amdRequire || typeof amdRequire.config !== "function") {
          reject(new Error("Monaco AMD loader did not register window.require"));
          return;
        }
        amdRequire.config({ paths: { vs: vsAbsUrl } });
        amdRequire(
          ["vs/editor/editor.main"],
          (loaded) => {
            const api = window.monaco ?? loaded;
            if (!api) {
              reject(new Error("Monaco editor module resolved empty"));
              return;
            }
            configureMonacoOnce(api);
            resolve(api);
          },
          (err) => {
            monacoLoadPromise = null;
            reject(
              err instanceof Error
                ? err
                : new Error(`Failed to initialize Monaco: ${String(err)}`),
            );
          },
        );
      }),
  );

  return monacoLoadPromise;
}

function configureMonacoOnce(monaco: MonacoApi): void {
  if (bunestDefaultsConfigured) return;
  bunestDefaultsConfigured = true;

  // Define crisp Bunest dark & light editor themes synced with the docs palette
  monaco.editor.defineTheme("bunest-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6b7b94", fontStyle: "italic" },
      { token: "keyword", foreground: "ff5d84" },
      { token: "string", foreground: "7ee787" },
      { token: "number", foreground: "fbbf24" },
      { token: "type.identifier", foreground: "79c0ff" },
      { token: "delimiter", foreground: "94a3b8" },
    ],
    colors: {
      "editor.background": "#0c1018",
      "editor.foreground": "#e6edf3",
      "editor.lineHighlightBackground": "#161d2c",
      "editorLineNumber.foreground": "#526079",
      "editorLineNumber.activeForeground": "#f43f6b",
      "editor.selectionBackground": "#e0234e38",
      "editor.inactiveSelectionBackground": "#e0234e1f",
      "editorCursor.foreground": "#ff4d79",
      "editorGutter.background": "#0a0e16",
      "editorWidget.background": "#121826",
      "editorWidget.border": "#263148",
      "editorSuggestWidget.background": "#111725",
      "editorSuggestWidget.border": "#263148",
      "editorSuggestWidget.selectedBackground": "#e0234e33",
    },
  });

  monaco.editor.defineTheme("bunest-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "64748b", fontStyle: "italic" },
      { token: "keyword", foreground: "c81643" },
      { token: "string", foreground: "047857" },
      { token: "number", foreground: "b45309" },
      { token: "type.identifier", foreground: "0369a1" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#1e293b",
      "editor.lineHighlightBackground": "#f8fafc",
      "editorLineNumber.foreground": "#94a3b8",
      "editorLineNumber.activeForeground": "#e0234e",
      "editor.selectionBackground": "#e0234e26",
      "editorCursor.foreground": "#e0234e",
      "editorGutter.background": "#fafbfd",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#e2e8f0",
      "editorSuggestWidget.selectedBackground": "#e0234e1a",
    },
  });

  // Configure TypeScript Language Service for Bunest legacy decorators & multi-file imports
  const ts = monaco.languages.typescript;
  ts.typescriptDefaults.setEagerModelSync(true);
  ts.typescriptDefaults.setCompilerOptions({
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
    strict: true,
    strictPropertyInitialization: false,
    allowNonTsExtensions: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
    noEmit: true,
    lib: ["es2022", "dom", "dom.iterable"],
  });
  ts.typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });
  ts.typescriptDefaults.addExtraLib(
    BUNEST_PLAYGROUND_DTS,
    "file:///node_modules/@types/bunest-playground/index.d.ts",
  );
}

export class BunestMonacoEditor {
  private readonly opts: MonacoEditorOptions;
  private monaco: MonacoApi | null = null;
  private editor: MonacoStandaloneCodeEditor | null = null;
  private readonly models = new Map<string, MonacoTextModel>();
  private readonly viewStates = new Map<string, unknown>();
  private readonly disposables: MonacoDisposable[] = [];
  private activeFilePath = "";
  private suppressChange = false;
  private pendingFiles: readonly PlaygroundFile[] = [];
  private pendingDiagnostics: readonly MonacoDiagnosticInput[] = [];
  private currentTheme: "dark" | "light";
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;

  constructor(opts: MonacoEditorOptions) {
    this.opts = opts;
    this.currentTheme = opts.theme;
    this.mountLoadingPlaceholder();
    void this.initMonaco();
  }

  private mountLoadingPlaceholder(): void {
    this.opts.container.innerHTML = `<div class="pg-monaco-loading"><span class="pg-monaco-spinner"></span><span>Loading Monaco TypeScript Engine…</span></div>`;
  }

  private async initMonaco(): Promise<void> {
    try {
      const monaco = await loadMonacoRuntime(this.opts.basePath);
      if (this.disposed) return;
      this.monaco = monaco;
      this.opts.container.innerHTML = "";

      const editor = monaco.editor.create(this.opts.container, {
        value: "",
        language: "typescript",
        theme: this.currentTheme === "dark" ? "bunest-dark" : "bunest-light",
        automaticLayout: true,
        fontFamily:
          '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: 13.5,
        lineHeight: 22,
        tabSize: 2,
        insertSpaces: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: "smooth",
        cursorSmoothCaretAnimation: "on",
        bracketPairColorization: { enabled: true },
        guides: { bracketPairs: true, indentation: true },
        padding: { top: 12, bottom: 16 },
        quickSuggestions: { other: true, comments: false, strings: true },
        suggestOnTriggerCharacters: true,
        parameterHints: { enabled: true },
        formatOnPaste: true,
        wordWrap: "off",
        renderLineHighlight: "all",
        overviewRulerLanes: 2,
        fixedOverflowWidgets: true,
      });
      this.editor = editor;

      // Ctrl/Cmd+Enter & Ctrl/Cmd+S trigger immediate live run
      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
        () => this.opts.onRunShortcut?.(),
      );
      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
        () => this.opts.onRunShortcut?.(),
      );

      this.disposables.push(
        editor.onDidChangeModelContent(() => {
          if (this.suppressChange || !this.activeFilePath) return;
          const model = editor.getModel();
          if (!model) return;
          this.opts.onChange(this.activeFilePath, model.getValue());
        }),
      );

      this.disposables.push(
        editor.onDidChangeCursorPosition((ev) => {
          this.opts.onCursorChange?.(
            ev.position.lineNumber,
            ev.position.column,
          );
        }),
      );

      // Enable Ctrl/Cmd+Click Go-to-Definition across Playground virtual file tabs
      this.disposables.push(
        monaco.editor.registerEditorOpener({
          openCodeEditor: (_source, resource, selectionOrPosition) => {
            const path = normalizeFilePath(resource.path);
            if (!this.models.has(path)) return false;
            const line =
              selectionOrPosition && "startLineNumber" in selectionOrPosition
                ? selectionOrPosition.startLineNumber
                : selectionOrPosition && "lineNumber" in selectionOrPosition
                  ? selectionOrPosition.lineNumber
                  : undefined;
            const col =
              selectionOrPosition && "startColumn" in selectionOrPosition
                ? selectionOrPosition.startColumn
                : selectionOrPosition && "column" in selectionOrPosition
                  ? selectionOrPosition.column
                  : undefined;
            this.opts.onNavigateFile?.(path, line, col);
            return true;
          },
        }),
      );

      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver(() => editor.layout());
        this.resizeObserver.observe(this.opts.container);
      }

      if (this.pendingFiles.length > 0) {
        this.syncFiles(
          this.pendingFiles,
          this.activeFilePath || this.pendingFiles[0]!.path,
        );
      }
      if (this.pendingDiagnostics.length > 0) {
        this.setDiagnostics(this.pendingDiagnostics);
      }

      this.opts.onReady?.();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.opts.onError?.(error);
    }
  }

  public isReady(): boolean {
    return this.editor !== null && this.monaco !== null;
  }

  public setTheme(theme: "dark" | "light"): void {
    this.currentTheme = theme;
    if (this.monaco) {
      this.monaco.editor.setTheme(
        theme === "dark" ? "bunest-dark" : "bunest-light",
      );
    }
  }

  public syncFiles(
    files: readonly PlaygroundFile[],
    activePath: string,
  ): void {
    this.pendingFiles = files;
    this.activeFilePath = normalizeFilePath(activePath);

    if (!this.monaco || !this.editor) return;

    const keepPaths = new Set<string>();
    this.suppressChange = true;
    try {
      for (const file of files) {
        const path = normalizeFilePath(file.path);
        keepPaths.add(path);
        const uri = this.monaco.Uri.parse(modelUriString(path));
        let model = this.models.get(path) ?? this.monaco.editor.getModel(uri);
        if (!model || model.isDisposed()) {
          model = this.monaco.editor.createModel(
            file.content,
            languageForFile(path),
            uri,
          );
          this.models.set(path, model);
        } else {
          this.models.set(path, model);
          if (model.getValue() !== file.content) {
            model.setValue(file.content);
          }
        }
      }

      // Dispose models removed from the workspace
      for (const [path, model] of [...this.models.entries()]) {
        if (!keepPaths.has(path)) {
          if (this.editor.getModel() === model) {
            this.editor.setModel(null);
          }
          model.dispose();
          this.models.delete(path);
          this.viewStates.delete(path);
        }
      }

      const target =
        this.models.get(this.activeFilePath) ??
        this.models.values().next().value ??
        null;
      if (target && this.editor.getModel() !== target) {
        this.editor.setModel(target);
      }
    } finally {
      this.suppressChange = false;
    }
  }

  public switchFile(filePath: string, focusEditor = false): void {
    const nextPath = normalizeFilePath(filePath);
    if (!this.editor || !this.monaco) {
      this.activeFilePath = nextPath;
      return;
    }

    if (this.activeFilePath && this.editor.getModel()) {
      this.viewStates.set(this.activeFilePath, this.editor.saveViewState());
    }

    this.activeFilePath = nextPath;
    const targetModel = this.models.get(nextPath);
    if (!targetModel) return;

    this.suppressChange = true;
    try {
      if (this.editor.getModel() !== targetModel) {
        this.editor.setModel(targetModel);
      }
      const saved = this.viewStates.get(nextPath);
      if (saved) {
        this.editor.restoreViewState(saved);
      }
    } finally {
      this.suppressChange = false;
    }

    if (focusEditor) {
      this.editor.focus();
    }
  }

  public setDiagnostics(diags: readonly MonacoDiagnosticInput[]): void {
    this.pendingDiagnostics = diags;
    if (!this.monaco) return;

    const grouped = new Map<string, MonacoMarkerData[]>();
    for (const d of diags) {
      const path = normalizeFilePath(d.file);
      const model = this.models.get(path);
      if (!model) continue;
      const line = Math.max(1, Math.min(d.line || 1, model.getLineCount()));
      const maxCol = model.getLineMaxColumn(line);
      const startCol = Math.max(1, Math.min(d.column || 1, maxCol));
      const arr = grouped.get(path) ?? [];
      arr.push({
        severity:
          d.severity === "warning"
            ? this.monaco.MarkerSeverity.Warning
            : this.monaco.MarkerSeverity.Error,
        message: d.message,
        startLineNumber: line,
        startColumn: startCol,
        endLineNumber: line,
        endColumn: Math.max(startCol + 1, maxCol),
      });
      grouped.set(path, arr);
    }

    for (const [path, model] of this.models.entries()) {
      this.monaco.editor.setModelMarkers(
        model,
        "bunest-runtime",
        grouped.get(path) ?? [],
      );
    }
  }

  public revealLine(filePath: string, line: number, column = 1): void {
    const path = normalizeFilePath(filePath);
    if (path && this.models.has(path) && path !== this.activeFilePath) {
      this.switchFile(path, false);
    }
    if (!this.editor) return;
    const safeLine = Math.max(1, line);
    const safeCol = Math.max(1, column);
    this.editor.setPosition({ lineNumber: safeLine, column: safeCol });
    this.editor.revealLineInCenter(safeLine);
    this.editor.focus();
  }

  public formatDocument(): void {
    void this.editor?.getAction("editor.action.formatDocument")?.run();
  }

  public layout(): void {
    this.editor?.layout();
  }

  public dispose(): void {
    this.disposed = true;
    this.resizeObserver?.disconnect();
    for (const d of this.disposables) d.dispose();
    this.editor?.dispose();
    for (const m of this.models.values()) m.dispose();
    this.models.clear();
    this.viewStates.clear();
  }
}
