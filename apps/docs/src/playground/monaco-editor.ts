/**
 * Self-hosted Monaco Editor controller + Official Microsoft TypeScript 5.9
 * Emitter + Built-in Bunest IDE Extension (CodeLens, Static Diagnostics,
 * Lightbulb Quick Fixes, Hover Docs, Snippets) for the Bunest Playground.
 */
import { BUNEST_PLAYGROUND_DTS } from "./bunest-dts";
import {
  BUNEST_DECORATOR_HOVER_DOCS,
  BUNEST_MONACO_SNIPPETS,
  analyzeBunestStaticRules,
  extractRoutesForCodeLens,
  type BunestStaticDiagnostic,
} from "./bunest-monaco-extension";
import { BUNEST_TS_MONARCH_LANGUAGE } from "./monaco-ts-grammar";
import type { PlaygroundFile } from "./protocol";

export interface MonacoDiagnosticInput {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly severity?: "error" | "warning";
}

export interface MonacoExtensionSettings {
  readonly bunestExtension: boolean;
  readonly codeLens: boolean;
  readonly officialTsEmit: boolean;
  readonly minimap: boolean;
  readonly wordWrap: boolean;
  readonly stickyScroll: boolean;
  readonly inlayHints: boolean;
}

export interface MonacoEditorOptions {
  readonly container: HTMLElement;
  readonly basePath: string;
  readonly theme: "dark" | "light";
  readonly extensionSettings: MonacoExtensionSettings;
  readonly onChange: (filePath: string, value: string) => void;
  readonly onCursorChange?: (line: number, column: number) => void;
  readonly onRunShortcut?: () => void;
  readonly onNavigateFile?: (
    filePath: string,
    line?: number,
    column?: number,
  ) => void;
  readonly onCodeLensAction?: (
    action: "run" | "browser" | "xray",
    method: string,
    fullPath: string,
  ) => void;
  readonly onStaticDiagnostics?: (
    diagnostics: readonly BunestStaticDiagnostic[],
  ) => void;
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

interface MonacoWordAtPosition {
  readonly word: string;
  readonly startColumn: number;
  readonly endColumn: number;
}

interface MonacoTextModel {
  readonly uri: MonacoUri;
  getValue(): string;
  setValue(value: string): void;
  getLineContent(lineNumber: number): string;
  getLineMaxColumn(lineNumber: number): number;
  getLineCount(): number;
  getWordAtPosition(position: MonacoPosition): MonacoWordAtPosition | null;
  getLanguageId(): string;
  updateOptions?(options: Record<string, unknown>): void;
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
  updateOptions(options: Record<string, unknown>): void;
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
  readonly code?: string;
  readonly severity: number;
  readonly message: string;
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
}

interface MonacoTsEmitOutput {
  readonly outputFiles?: ReadonlyArray<{
    readonly name: string;
    readonly text: string;
  }>;
  readonly emitSkipped?: boolean;
}

interface MonacoTsWorker {
  getEmitOutput(fileName: string): Promise<MonacoTsEmitOutput>;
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
    registerCommand(
      id: string,
      handler: (_accessor: unknown, ...args: unknown[]) => void,
    ): MonacoDisposable;
    registerEditorOpener(opener: {
      openCodeEditor(
        source: unknown,
        resource: MonacoUri,
        selectionOrPosition?: MonacoSelection | MonacoPosition,
      ): boolean | Promise<boolean>;
    }): MonacoDisposable;
  };
  readonly languages: {
    readonly CompletionItemKind: { readonly Snippet: number };
    readonly CompletionItemInsertTextRule: { readonly InsertAsSnippet: number };
    setMonarchTokensProvider(
      languageId: string,
      languageDef: Record<string, unknown>,
    ): MonacoDisposable;
    onLanguage?(
      languageId: string,
      callback: () => void,
    ): MonacoDisposable;
    registerCodeLensProvider(
      languageId: string,
      provider: {
        provideCodeLenses(model: MonacoTextModel): {
          lenses: Array<{
            range: {
              startLineNumber: number;
              startColumn: number;
              endLineNumber: number;
              endColumn: number;
            };
            command: {
              id: string;
              title: string;
              tooltip?: string;
              arguments?: unknown[];
            };
          }>;
          dispose(): void;
        };
      },
    ): MonacoDisposable;
    registerHoverProvider(
      languageId: string,
      provider: {
        provideHover(
          model: MonacoTextModel,
          position: MonacoPosition,
        ): { contents: Array<{ value: string }> } | null;
      },
    ): MonacoDisposable;
    registerCompletionItemProvider(
      languageId: string,
      provider: {
        provideCompletionItems(
          model: MonacoTextModel,
          position: MonacoPosition,
        ): { suggestions: Array<Record<string, unknown>> };
      },
    ): MonacoDisposable;
    registerCodeActionProvider(
      languageId: string,
      provider: {
        provideCodeActions(
          model: MonacoTextModel,
          range: unknown,
          context: { readonly markers: readonly MonacoMarkerData[] },
        ): { actions: Array<Record<string, unknown>>; dispose(): void };
      },
    ): MonacoDisposable;
    readonly typescript: {
      readonly ScriptTarget: { readonly ES2022: number };
      readonly ModuleKind: { readonly CommonJS: number; readonly ESNext: number };
      readonly ModuleResolutionKind: { readonly NodeJs: number };
      readonly JsxEmit: { readonly React: number };
      readonly getTypeScriptWorker: () => Promise<
        (...uris: MonacoUri[]) => Promise<MonacoTsWorker>
      >;
      readonly getJavaScriptWorker: () => Promise<
        (...uris: MonacoUri[]) => Promise<MonacoTsWorker>
      >;
      readonly typescriptDefaults: {
        setCompilerOptions(options: Record<string, unknown>): void;
        setDiagnosticsOptions(options: Record<string, unknown>): void;
        setEagerModelSync(value: boolean): void;
        addExtraLib(content: string, filePath?: string): MonacoDisposable;
      };
      readonly javascriptDefaults: {
        setCompilerOptions(options: Record<string, unknown>): void;
        setDiagnosticsOptions(options: Record<string, unknown>): void;
        setEagerModelSync(value: boolean): void;
        addExtraLib(content: string, filePath?: string): MonacoDisposable;
      };
    };
  };
}

interface AmdRequire {
  (
    deps: string[],
    onLoad: (monaco: MonacoApi) => void,
    onError?: (err: unknown) => void,
  ): void;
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
let extensionCommandHandler:
  | ((
      action: "run" | "browser" | "xray",
      method: string,
      fullPath: string,
    ) => void)
  | null = null;
let extensionFlagsRef: MonacoExtensionSettings = {
  bunestExtension: true,
  codeLens: false,
  officialTsEmit: true,
  minimap: false,
  wordWrap: false,
  stickyScroll: false,
  inlayHints: false,
};

function normalizeFilePath(path: string): string {
  return path.replace(/^\/+/, "");
}

function modelUriString(filePath: string): string {
  return `file:///${normalizeFilePath(filePath)}`;
}

/**
 * Maps every common web/backend file extension to its native Monaco language
 * (full syntax highlighting + dedicated workers for TS/JS/HTML/CSS/JSON).
 */
export function languageForFile(filePath: string): string {
  const lower = filePath.toLowerCase();
  const baseName = lower.split("/").pop() ?? lower;
  if (baseName === ".env" || baseName.startsWith(".env.") || lower.endsWith(".env")) {
    return "ini";
  }
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    return "typescript";
  }
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return "javascript";
  }
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  if (lower.endsWith(".css")) return "css";
  if (lower.endsWith(".scss")) return "scss";
  if (lower.endsWith(".less")) return "less";
  if (lower.endsWith(".sql")) return "sql";
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) return "markdown";
  if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
  if (lower.endsWith(".xml") || lower.endsWith(".svg")) return "xml";
  if (lower.endsWith(".graphql") || lower.endsWith(".gql")) return "graphql";
  if (lower.endsWith(".sh")) return "shell";
  if (lower.endsWith(".dockerfile") || baseName === "dockerfile") return "dockerfile";
  return "plaintext";
}

function isTypeScriptFile(path: string): boolean {
  return /\.(ts|tsx|mts|cts)$/i.test(path);
}

function isJavaScriptFile(path: string): boolean {
  return /\.(js|jsx|mjs|cjs)$/i.test(path);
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

  // Authentic VS Code Atom One Dark Pro theme
  monaco.editor.defineTheme("bunest-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "", foreground: "abb2bf", background: "282c34" },
      { token: "comment", foreground: "5c6370", fontStyle: "italic" },
      { token: "comment.doc", foreground: "5c6370", fontStyle: "italic" },
      { token: "keyword", foreground: "c678dd" },
      { token: "keyword.arrow", foreground: "c678dd" },
      { token: "keyword.operator", foreground: "56b6c2" },
      { token: "storage", foreground: "c678dd" },
      { token: "string", foreground: "98c379" },
      { token: "string.escape", foreground: "56b6c2" },
      { token: "regexp", foreground: "56b6c2" },
      { token: "regexp.escape", foreground: "d19a66" },
      { token: "regexp.escape.control", foreground: "e06c75" },
      { token: "number", foreground: "d19a66" },
      { token: "number.float", foreground: "d19a66" },
      { token: "number.hex", foreground: "d19a66" },
      { token: "constant", foreground: "d19a66" },
      { token: "constant.language", foreground: "d19a66" },
      { token: "constant.enum", foreground: "d19a66" },
      { token: "type", foreground: "e5c07b" },
      { token: "type.identifier", foreground: "e5c07b" },
      { token: "type.primitive", foreground: "e5c07b" },
      { token: "support.class", foreground: "e5c07b" },
      { token: "class", foreground: "e5c07b" },
      { token: "interface", foreground: "e5c07b" },
      { token: "function", foreground: "61afef" },
      { token: "decorator", foreground: "61afef" },
      { token: "annotation", foreground: "61afef" },
      { token: "variable", foreground: "e06c75" },
      { token: "variable.this", foreground: "e06c75" },
      { token: "property", foreground: "e06c75" },
      { token: "identifier", foreground: "abb2bf" },
      { token: "tag", foreground: "e06c75" },
      { token: "attribute.name", foreground: "d19a66", fontStyle: "italic" },
      { token: "attribute.value", foreground: "98c379" },
      { token: "metatag", foreground: "e06c75" },
      { token: "delimiter", foreground: "abb2bf" },
      { token: "delimiter.bracket", foreground: "abb2bf" },
      { token: "delimiter.angle", foreground: "abb2bf" },
      { token: "delimiter.tag", foreground: "abb2bf" },
      { token: "delimiter.template", foreground: "c678dd" },
      { token: "delimiter.html", foreground: "abb2bf" },
      { token: "delimiter.xml", foreground: "abb2bf" },
      { token: "operator", foreground: "56b6c2" },
      { token: "string.key.json", foreground: "e06c75" },
      { token: "string.value.json", foreground: "98c379" },
      { token: "number.json", foreground: "d19a66" },
      { token: "keyword.json", foreground: "d19a66" },
    ],
    colors: {
      "editor.background": "#282c34",
      "editor.foreground": "#abb2bf",
      "editor.lineHighlightBackground": "#2c313c55",
      "editor.lineHighlightBorder": "#00000000",
      "editorLineNumber.foreground": "#495162",
      "editorLineNumber.activeForeground": "#abb2bf",
      "editor.selectionBackground": "#3e4451",
      "editor.inactiveSelectionBackground": "#3e445188",
      "editor.selectionHighlightBackground": "#3e445199",
      "editor.wordHighlightBackground": "#484e5b77",
      "editorCursor.foreground": "#528bff",
      "editorWhitespace.foreground": "#323842",
      "editorIndentGuide.background": "#323842",
      "editorIndentGuide.background1": "#323842",
      "editorIndentGuide.activeBackground": "#4b5263",
      "editorIndentGuide.activeBackground1": "#4b5263",
      "editorBracketHighlight.foreground1": "#abb2bf",
      "editorBracketHighlight.foreground2": "#abb2bf",
      "editorBracketHighlight.foreground3": "#abb2bf",
      "editorBracketHighlight.foreground4": "#abb2bf",
      "editorBracketHighlight.foreground5": "#abb2bf",
      "editorBracketHighlight.foreground6": "#abb2bf",
      "editorBracketHighlight.unexpectedBracket.foreground": "#e06c75",
      "editorBracketMatch.background": "#515a6b55",
      "editorBracketMatch.border": "#528bff88",
      "editorGutter.background": "#282c34",
      "editorWidget.background": "#21252b",
      "editorWidget.border": "#181a1f",
      "editorSuggestWidget.background": "#21252b",
      "editorSuggestWidget.border": "#181a1f",
      "editorSuggestWidget.foreground": "#abb2bf",
      "editorSuggestWidget.selectedBackground": "#2c313a",
      "editorSuggestWidget.highlightForeground": "#61afef",
      "editorHoverWidget.background": "#21252b",
      "editorHoverWidget.border": "#323842",
      "editorCodeLens.foreground": "#7f848e",
      "scrollbarSlider.background": "#4e566660",
      "scrollbarSlider.hoverBackground": "#5a637580",
      "scrollbarSlider.activeBackground": "#747d9190",
    },
  });

  // Authentic VS Code Atom One Light theme
  monaco.editor.defineTheme("bunest-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "", foreground: "383a42", background: "fafafa" },
      { token: "comment", foreground: "a0a1a7", fontStyle: "italic" },
      { token: "comment.doc", foreground: "a0a1a7", fontStyle: "italic" },
      { token: "keyword", foreground: "a626a4" },
      { token: "keyword.arrow", foreground: "a626a4" },
      { token: "string", foreground: "50a14f" },
      { token: "string.escape", foreground: "0184bc" },
      { token: "regexp", foreground: "0184bc" },
      { token: "number", foreground: "986801" },
      { token: "number.float", foreground: "986801" },
      { token: "number.hex", foreground: "986801" },
      { token: "constant", foreground: "986801" },
      { token: "constant.language", foreground: "986801" },
      { token: "constant.enum", foreground: "986801" },
      { token: "type", foreground: "c18401" },
      { token: "type.identifier", foreground: "c18401" },
      { token: "type.primitive", foreground: "c18401" },
      { token: "support.class", foreground: "c18401" },
      { token: "function", foreground: "4078f2" },
      { token: "decorator", foreground: "4078f2" },
      { token: "annotation", foreground: "4078f2" },
      { token: "variable", foreground: "e45649" },
      { token: "variable.this", foreground: "e45649" },
      { token: "property", foreground: "e45649" },
      { token: "identifier", foreground: "383a42" },
      { token: "tag", foreground: "e45649" },
      { token: "attribute.name", foreground: "986801", fontStyle: "italic" },
      { token: "attribute.value", foreground: "50a14f" },
      { token: "delimiter", foreground: "383a42" },
      { token: "delimiter.bracket", foreground: "383a42" },
      { token: "delimiter.angle", foreground: "383a42" },
      { token: "delimiter.tag", foreground: "383a42" },
      { token: "delimiter.template", foreground: "a626a4" },
      { token: "operator", foreground: "0184bc" },
      { token: "string.key.json", foreground: "e45649" },
      { token: "string.value.json", foreground: "50a14f" },
      { token: "number.json", foreground: "986801" },
      { token: "keyword.json", foreground: "986801" },
    ],
    colors: {
      "editor.background": "#fafafa",
      "editor.foreground": "#383a42",
      "editor.lineHighlightBackground": "#f2f2f388",
      "editor.lineHighlightBorder": "#00000000",
      "editorLineNumber.foreground": "#9d9d9f",
      "editorLineNumber.activeForeground": "#383a42",
      "editor.selectionBackground": "#e5e5e6",
      "editorCursor.foreground": "#526fff",
      "editorIndentGuide.background": "#e5e5e6",
      "editorIndentGuide.background1": "#e5e5e6",
      "editorIndentGuide.activeBackground": "#c8c9cc",
      "editorIndentGuide.activeBackground1": "#c8c9cc",
      "editorBracketHighlight.foreground1": "#383a42",
      "editorBracketHighlight.foreground2": "#383a42",
      "editorBracketHighlight.foreground3": "#383a42",
      "editorBracketHighlight.foreground4": "#383a42",
      "editorBracketHighlight.foreground5": "#383a42",
      "editorBracketHighlight.foreground6": "#383a42",
      "editorBracketHighlight.unexpectedBracket.foreground": "#e45649",
      "editorBracketMatch.background": "#e5e5e6aa",
      "editorBracketMatch.border": "#4078f288",
      "editorGutter.background": "#fafafa",
      "editorWidget.background": "#eaeaea",
      "editorWidget.border": "#dbdbdc",
      "editorSuggestWidget.background": "#f2f2f3",
      "editorSuggestWidget.border": "#dbdbdc",
      "editorSuggestWidget.selectedBackground": "#e5e5e6",
      "editorCodeLens.foreground": "#7a7d87",
    },
  });

  // Override Monaco's minimal built-in TS/JS Monarch grammar with our authentic
  // VS Code Atom One Dark Pro TypeScript/TSX/JavaScript/JSX tokenizer.
  const applyAuthenticTsGrammar = () => {
    monaco.languages.setMonarchTokensProvider(
      "typescript",
      BUNEST_TS_MONARCH_LANGUAGE,
    );
    monaco.languages.setMonarchTokensProvider(
      "javascript",
      BUNEST_TS_MONARCH_LANGUAGE,
    );
  };
  applyAuthenticTsGrammar();
  for (const langId of ["typescript", "javascript"]) {
    monaco.languages.onLanguage?.(langId, () => {
      setTimeout(applyAuthenticTsGrammar, 0);
    });
  }

  // Configure official Microsoft TypeScript 5.9 compiler with FULL syntax + JSX/TSX + legacy decorators + emit!
  const ts = monaco.languages.typescript;
  const compilerOptions: Record<string, unknown> = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
    useDefineForClassFields: false,
    jsx: ts.JsxEmit.React,
    jsxFactory: "__jsx",
    jsxFragmentFactory: "__Fragment",
    strict: true,
    strictPropertyInitialization: false,
    allowNonTsExtensions: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
    allowJs: true,
    resolveJsonModule: true,
    noEmit: false,
    lib: ["es2022", "dom", "dom.iterable"],
  };

  ts.typescriptDefaults.setEagerModelSync(true);
  ts.typescriptDefaults.setCompilerOptions(compilerOptions);
  ts.typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });
  ts.typescriptDefaults.addExtraLib(
    BUNEST_PLAYGROUND_DTS,
    "file:///node_modules/@types/bunest-playground/index.d.ts",
  );

  ts.javascriptDefaults.setEagerModelSync(true);
  ts.javascriptDefaults.setCompilerOptions(compilerOptions);
  ts.javascriptDefaults.addExtraLib(
    BUNEST_PLAYGROUND_DTS,
    "file:///node_modules/@types/bunest-playground/index.d.ts",
  );

  // Register Bunest IDE Extension providers (CodeLens, Hover, Snippets, Quick Fixes)
  registerBunestIdeProviders(monaco);
}

function registerBunestIdeProviders(monaco: MonacoApi): void {
  const RUN_CMD_ID = "bunest.playground.codelens";
  monaco.editor.registerCommand(
    RUN_CMD_ID,
    (_accessor, action, method, fullPath) => {
      if (
        extensionCommandHandler &&
        (action === "run" || action === "browser" || action === "xray") &&
        typeof method === "string" &&
        typeof fullPath === "string"
      ) {
        extensionCommandHandler(action, method, fullPath);
      }
    },
  );

  for (const langId of ["typescript", "javascript"]) {
    // 1. Live Route CodeLens above @Get / @Post / @Patch / @Put / @Delete
    monaco.languages.registerCodeLensProvider(langId, {
      provideCodeLenses(model) {
        if (!extensionFlagsRef.bunestExtension || !extensionFlagsRef.codeLens) {
          return { lenses: [], dispose() {} };
        }
        const routes = extractRoutesForCodeLens(model.getValue());
        const lenses: Array<{
          range: {
            startLineNumber: number;
            startColumn: number;
            endLineNumber: number;
            endColumn: number;
          };
          command: {
            id: string;
            title: string;
            tooltip?: string;
            arguments?: unknown[];
          };
        }> = [];

        for (const r of routes) {
          const samplePath = r.fullPath.replace(/:([A-Za-z0-9_]+)\??/g, "1");
          const range = {
            startLineNumber: r.line,
            startColumn: 1,
            endLineNumber: r.line,
            endColumn: 1,
          };
          lenses.push({
            range,
            command: {
              id: RUN_CMD_ID,
              title: `▶ Send ${r.method} ${samplePath}`,
              tooltip: `Execute ${r.method} ${samplePath} in Bunest Sandbox`,
              arguments: ["run", r.method, samplePath],
            },
          });
          if (r.method === "GET") {
            lenses.push({
              range,
              command: {
                id: RUN_CMD_ID,
                title: "Open Browser",
                tooltip: `Open ${samplePath} in Live Browser Demo`,
                arguments: ["browser", "GET", samplePath],
              },
            });
          }
          lenses.push({
            range,
            command: {
              id: RUN_CMD_ID,
              title: "X-Ray",
              tooltip: `Trace ${r.method} ${samplePath} through 11-Stage Pipeline`,
              arguments: ["xray", r.method, samplePath],
            },
          });
        }

        return { lenses, dispose() {} };
      },
    });

    // 2. Rich Bunest Hover Docs (ADR-008 stage + resolved full route URL)
    monaco.languages.registerHoverProvider(langId, {
      provideHover(model, position) {
        if (!extensionFlagsRef.bunestExtension) return null;
        const wordInfo = model.getWordAtPosition(position);
        if (!wordInfo) return null;
        const doc = BUNEST_DECORATOR_HOVER_DOCS[wordInfo.word];
        if (!doc) return null;

        const lineText = model.getLineContent(position.lineNumber);
        if (!lineText.includes(`@${wordInfo.word}`)) return null;

        const routes = extractRoutesForCodeLens(model.getValue());
        const routeAtLine = routes.find((r) => r.line === position.lineNumber);
        const routeBadge = routeAtLine
          ? `\n\n**Resolved Route:** \`${routeAtLine.method} ${routeAtLine.fullPath}\``
          : "";

        return {
          contents: [
            {
              value: `**Bunest \`@${wordInfo.word}\`** — *${doc.stage}*\n\n${doc.summary}${routeBadge}`,
            },
          ],
        };
      },
    });

    // 3. Bunest Code Snippets (`bunest-ctrl`, `bunest-dto`, `bunest-tsx`, ...)
    monaco.languages.registerCompletionItemProvider(langId, {
      provideCompletionItems(model, position) {
        if (!extensionFlagsRef.bunestExtension) return { suggestions: [] };
        const word = model.getWordAtPosition(position);
        const startColumn = word ? word.startColumn : position.column;
        const endColumn = word ? word.endColumn : position.column;
        const range = {
          startLineNumber: position.lineNumber,
          startColumn,
          endLineNumber: position.lineNumber,
          endColumn,
        };
        return {
          suggestions: BUNEST_MONACO_SNIPPETS.map((s) => ({
            label: s.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: s.insertText,
            insertTextRules:
              monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: s.detail,
            documentation: `Bunest IDE Extension snippet: ${s.detail}`,
            range,
          })),
        };
      },
    });

    // 4. 1-Click Lightbulb Quick Fixes for BUNEST003 / BUNEST008
    monaco.languages.registerCodeActionProvider(langId, {
      provideCodeActions(model, _range, context) {
        if (!extensionFlagsRef.bunestExtension) {
          return { actions: [], dispose() {} };
        }
        const actions: Array<Record<string, unknown>> = [];

        for (const marker of context.markers) {
          if (marker.message.includes("[BUNEST003]")) {
            const lineContent = model.getLineContent(marker.startLineNumber);
            const patched = lineContent.includes("@Injectable()")
              ? lineContent.replace(
                  "@Injectable()",
                  "@Injectable({ scope: Scope.REQUEST })",
                )
              : lineContent.includes("@Controller()")
                ? lineContent.replace(
                    "@Controller()",
                    "@Controller({ scope: Scope.REQUEST })",
                  )
                : null;
            if (patched) {
              actions.push({
                title: "Bunest Quick Fix: Mark class as Scope.REQUEST (ADR-012)",
                kind: "quickfix",
                diagnostics: [marker],
                isPreferred: true,
                edit: {
                  edits: [
                    {
                      resource: model.uri,
                      textEdit: {
                        range: {
                          startLineNumber: marker.startLineNumber,
                          startColumn: 1,
                          endLineNumber: marker.startLineNumber,
                          endColumn: lineContent.length + 1,
                        },
                        text: patched,
                      },
                    },
                  ],
                },
              });
            }
          }

          if (marker.message.includes("[BUNEST008]")) {
            const tokMatch = /add @Inject\("([^"]+)"\)/.exec(marker.message);
            const tokName = tokMatch?.[1];
            const lineContent = model.getLineContent(marker.startLineNumber);
            if (tokName && lineContent.includes(`: ${tokName}`)) {
              const patched = lineContent.replace(
                /(\b(?:private|public|protected|readonly)\s+)*([a-zA-Z_$][a-zA-Z0-9_$]*\s*:\s*)/,
                `@Inject("${tokName}") $1$2`,
              );
              actions.push({
                title: `Bunest Quick Fix: Add @Inject("${tokName}") decorator`,
                kind: "quickfix",
                diagnostics: [marker],
                isPreferred: true,
                edit: {
                  edits: [
                    {
                      resource: model.uri,
                      textEdit: {
                        range: {
                          startLineNumber: marker.startLineNumber,
                          startColumn: 1,
                          endLineNumber: marker.startLineNumber,
                          endColumn: lineContent.length + 1,
                        },
                        text: patched,
                      },
                    },
                  ],
                },
              });
            }
          }
        }

        return { actions, dispose() {} };
      },
    });
  }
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
  private settings: MonacoExtensionSettings;
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;
  private readyResolve: (() => void) | null = null;
  private readonly readyPromise: Promise<void>;

  constructor(opts: MonacoEditorOptions) {
    this.opts = opts;
    this.currentTheme = opts.theme;
    this.settings = { ...opts.extensionSettings };
    extensionFlagsRef = { ...this.settings };
    extensionCommandHandler = opts.onCodeLensAction ?? null;
    this.readyPromise = new Promise((resolve) => {
      this.readyResolve = resolve;
    });
    this.mountLoadingPlaceholder();
    void this.initMonaco();
  }

  private mountLoadingPlaceholder(): void {
    this.opts.container.innerHTML = `<div class="pg-monaco-loading"><span class="pg-monaco-spinner"></span><span>Loading Monaco TypeScript 5.9 Engine…</span></div>`;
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
          '"JetBrains Mono", "Cascadia Code", "Fira Code", "SF Mono", Menlo, Consolas, monospace',
        fontLigatures: true,
        fontSize: 13,
        lineHeight: 21,
        tabSize: 2,
        insertSpaces: true,
        minimap: { enabled: this.settings.minimap },
        wordWrap: this.settings.wordWrap ? "on" : "off",
        stickyScroll: { enabled: this.settings.stickyScroll },
        codeLens: this.settings.bunestExtension && this.settings.codeLens,
        inlayHints: { enabled: this.settings.inlayHints ? "on" : "off" },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: "smooth",
        cursorSmoothCaretAnimation: "on",
        bracketPairColorization: { enabled: false },
        guides: { bracketPairs: false, indentation: true },
        padding: { top: 14, bottom: 20 },
        quickSuggestions: { other: true, comments: false, strings: true },
        suggestOnTriggerCharacters: true,
        parameterHints: { enabled: true },
        formatOnPaste: true,
        renderLineHighlight: "line",
        overviewRulerLanes: 0,
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        showFoldingControls: "mouseover",
        lineNumbersMinChars: 3,
        glyphMargin: false,
        fixedOverflowWidgets: true,
        lightbulb: { enabled: "on" },
      });
      this.editor = editor;

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () =>
        this.opts.onRunShortcut?.(),
      );
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
        this.opts.onRunShortcut?.(),
      );

      this.disposables.push(
        editor.onDidChangeModelContent(() => {
          if (this.suppressChange || !this.activeFilePath) return;
          const model = editor.getModel();
          if (!model) return;
          const nextVal = model.getValue();
          this.opts.onChange(this.activeFilePath, nextVal);
          this.runStaticDiagnosticsFromModels();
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

      this.readyResolve?.();
      this.opts.onReady?.();
    } catch (err) {
      this.readyResolve?.();
      const error = err instanceof Error ? err : new Error(String(err));
      this.opts.onError?.(error);
    }
  }

  public isReady(): boolean {
    return this.editor !== null && this.monaco !== null;
  }

  public updateExtensionSettings(next: MonacoExtensionSettings): void {
    this.settings = { ...next };
    extensionFlagsRef = { ...this.settings };
    if (this.editor) {
      this.editor.updateOptions({
        minimap: { enabled: next.minimap },
        wordWrap: next.wordWrap ? "on" : "off",
        stickyScroll: { enabled: next.stickyScroll },
        codeLens: next.bunestExtension && next.codeLens,
        inlayHints: { enabled: next.inlayHints ? "on" : "off" },
      });
    }
    this.runStaticDiagnosticsFromModels();
  }

  private runStaticDiagnosticsFromModels(): void {
    if (!this.monaco) return;
    if (!this.settings.bunestExtension) {
      for (const model of this.models.values()) {
        this.monaco.editor.setModelMarkers(model, "bunest-static", []);
      }
      this.opts.onStaticDiagnostics?.([]);
      return;
    }

    const snapshot: PlaygroundFile[] = [];
    for (const [path, model] of this.models.entries()) {
      snapshot.push({ path, content: model.getValue() });
    }
    const diags = analyzeBunestStaticRules(snapshot);
    this.opts.onStaticDiagnostics?.(diags);

    const grouped = new Map<string, MonacoMarkerData[]>();
    for (const d of diags) {
      const path = normalizeFilePath(d.file);
      const model = this.models.get(path);
      if (!model) continue;
      const line = Math.max(1, Math.min(d.line, model.getLineCount()));
      const maxCol = model.getLineMaxColumn(line);
      const arr = grouped.get(path) ?? [];
      arr.push({
        code: d.code,
        severity:
          d.severity === "warning"
            ? this.monaco.MarkerSeverity.Warning
            : this.monaco.MarkerSeverity.Error,
        message: d.message,
        startLineNumber: line,
        startColumn: 1,
        endLineNumber: line,
        endColumn: Math.max(2, maxCol),
      });
      grouped.set(path, arr);
    }

    for (const [path, model] of this.models.entries()) {
      this.monaco.editor.setModelMarkers(
        model,
        "bunest-static",
        grouped.get(path) ?? [],
      );
    }
  }

  private readonly emitCache = new Map<string, string>();

  private static hashSource(input: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  /**
   * Emits executable CommonJS JavaScript for changed TS/TSX/JS/JSX workspace files
   * using Monaco's official Microsoft TypeScript 5.9 worker with a content-hash
   * incremental cache (unchanged files hit cache in 0ms with zero Worker IPC).
   */
  public async emitFilesWithTypeScript(
    files: readonly PlaygroundFile[],
    options: { readonly waitForReadyMs?: number } = {},
  ): Promise<PlaygroundFile[]> {
    if (!this.settings.officialTsEmit) {
      return [...files];
    }

    // Dual-lane cold boot: if waitForReadyMs === 0 and Monaco isn't ready yet,
    // let the Worker boot immediately with the fast built-in AST transpiler!
    const waitMs = options.waitForReadyMs ?? 2500;
    if (!this.monaco && waitMs > 0) {
      await Promise.race([
        this.readyPromise,
        new Promise<void>((r) => setTimeout(r, waitMs)),
      ]);
    }
    if (!this.monaco) return [...files];

    const tsUris: MonacoUri[] = [];
    const jsUris: MonacoUri[] = [];
    const pathByUri = new Map<string, string>();
    const cacheKeyByPath = new Map<string, string>();
    const emittedByPath = new Map<string, string>();

    for (const f of files) {
      const norm = normalizeFilePath(f.path);
      const isTs = isTypeScriptFile(norm);
      const isJs = isJavaScriptFile(norm);
      if (!isTs && !isJs) continue;

      const cacheKey = `${norm}\0${BunestMonacoEditor.hashSource(f.content)}`;
      cacheKeyByPath.set(norm, cacheKey);
      const cached = this.emitCache.get(cacheKey);
      if (cached !== undefined) {
        emittedByPath.set(norm, cached);
        continue;
      }

      const model = this.models.get(norm);
      if (!model) continue;
      const uriStr = model.uri.toString();
      if (isTs) {
        tsUris.push(model.uri);
        pathByUri.set(uriStr, norm);
      } else {
        jsUris.push(model.uri);
        pathByUri.set(uriStr, norm);
      }
    }

    try {
      if (tsUris.length > 0) {
        const getWorker =
          await this.monaco.languages.typescript.getTypeScriptWorker();
        const worker = await getWorker(...tsUris);
        await Promise.all(
          tsUris.map(async (uri) => {
            const out = await worker.getEmitOutput(uri.toString());
            const jsOut = out.outputFiles?.find((o) =>
              /\.(?:c|m)?js$/i.test(o.name),
            );
            const path = pathByUri.get(uri.toString());
            if (path && jsOut?.text) {
              emittedByPath.set(path, jsOut.text);
              const key = cacheKeyByPath.get(path);
              if (key) {
                if (this.emitCache.size >= 64) {
                  const oldest = this.emitCache.keys().next().value;
                  if (oldest !== undefined) this.emitCache.delete(oldest);
                }
                this.emitCache.set(key, jsOut.text);
              }
            }
          }),
        );
      }

      if (jsUris.length > 0) {
        const getJsWorker =
          await this.monaco.languages.typescript.getJavaScriptWorker();
        const worker = await getJsWorker(...jsUris);
        await Promise.all(
          jsUris.map(async (uri) => {
            const out = await worker.getEmitOutput(uri.toString());
            const jsOut = out.outputFiles?.find((o) =>
              /\.(?:c|m)?js$/i.test(o.name),
            );
            const path = pathByUri.get(uri.toString());
            if (path && jsOut?.text) {
              emittedByPath.set(path, jsOut.text);
              const key = cacheKeyByPath.get(path);
              if (key) {
                if (this.emitCache.size >= 64) {
                  const oldest = this.emitCache.keys().next().value;
                  if (oldest !== undefined) this.emitCache.delete(oldest);
                }
                this.emitCache.set(key, jsOut.text);
              }
            }
          }),
        );
      }
    } catch {
      // Gracefully fall back to built-in AST transpiler if worker emit fails
      return [...files];
    }

    return files.map((f) => {
      const norm = normalizeFilePath(f.path);
      const compiledJs = emittedByPath.get(norm);
      return compiledJs ? { ...f, compiledJs } : f;
    });
  }

  public setTheme(theme: "dark" | "light"): void {
    this.currentTheme = theme;
    if (this.monaco) {
      this.monaco.editor.setTheme(
        theme === "dark" ? "bunest-dark" : "bunest-light",
      );
    }
  }

  public syncFiles(files: readonly PlaygroundFile[], activePath: string): void {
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
          model.updateOptions?.({
            bracketColorizationOptions: {
              enabled: false,
              independentColorPoolPerBracketType: false,
            },
          });
          this.models.set(path, model);
        } else {
          this.models.set(path, model);
          if (model.getValue() !== file.content) {
            model.setValue(file.content);
          }
        }
      }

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

    this.runStaticDiagnosticsFromModels();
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
  }
}
