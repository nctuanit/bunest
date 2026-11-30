/**
 * Self-hosted, zero-dependency TypeScript code editor for Bunest Playground.
 *
 * Uses a synchronized syntax-highlighted `<pre><code>` overlay beneath a
 * transparent `<textarea>` plus a line-number gutter, error-line marker,
 * IDE editing shortcuts (Tab, Shift+Tab, smart Enter, Ctrl+/, auto-pairs),
 * and a context-aware Bunest decorator/API autocomplete popup (`@` or Ctrl+Space).
 */

export interface EditorCursorInfo {
  readonly line: number;
  readonly column: number;
}

export interface CodeEditorOptions {
  readonly container: HTMLElement;
  readonly onChange: (value: string) => void;
  readonly onRunShortcut: () => void;
  readonly onCursorChange?: (cursor: EditorCursorInfo) => void;
}

interface AutocompleteItem {
  readonly label: string;
  readonly insertText: string;
  readonly kind: "decorator" | "class" | "pipe" | "util";
  readonly detail: string;
}

const BUNEST_COMPLETIONS: readonly AutocompleteItem[] = [
  { label: "@Module", insertText: '@Module({\n  controllers: [],\n  providers: [],\n})', kind: "decorator", detail: "Declare a Bunest module" },
  { label: "@Controller", insertText: '@Controller("/items", { tag: "items" })', kind: "decorator", detail: "Unified HTTP controller + OpenAPI tag" },
  { label: "@Injectable", insertText: "@Injectable()", kind: "decorator", detail: "Mark class as DI provider (SINGLETON default)" },
  { label: "@Injectable({ scope: Scope.REQUEST })", insertText: "@Injectable({ scope: Scope.REQUEST })", kind: "decorator", detail: "Request-scoped DI provider (ADR-012)" },
  { label: "@Get", insertText: '@Get({ summary: "" })', kind: "decorator", detail: "HTTP GET route handler" },
  { label: "@Post", insertText: '@Post({ summary: "" })', kind: "decorator", detail: "HTTP POST route handler (201 default)" },
  { label: "@Put", insertText: '@Put(":id", { summary: "" })', kind: "decorator", detail: "HTTP PUT route handler" },
  { label: "@Patch", insertText: '@Patch(":id", { summary: "" })', kind: "decorator", detail: "HTTP PATCH route handler" },
  { label: "@Delete", insertText: '@Delete(":id", { status: HttpStatus.NO_CONTENT })', kind: "decorator", detail: "HTTP DELETE route handler" },
  { label: "@Sse", insertText: '@Sse("events")', kind: "decorator", detail: "Server-Sent Events async generator route" },
  { label: "@Param", insertText: '@Param("id", ParseIntPipe)', kind: "decorator", detail: "Extract route path parameter" },
  { label: "@Query", insertText: '@Query("q")', kind: "decorator", detail: "Extract URL query parameter" },
  { label: "@Body", insertText: "@Body()", kind: "decorator", detail: "Extract & validate JSON request body" },
  { label: "@Headers", insertText: '@Headers("authorization")', kind: "decorator", detail: "Extract HTTP request header" },
  { label: "@Req", insertText: "@Req()", kind: "decorator", detail: "Inject native Web Request" },
  { label: "@Res", insertText: "@Res()", kind: "decorator", detail: "Inject ResponseContext" },
  { label: "@Inject", insertText: "@Inject(TOKEN)", kind: "decorator", detail: "Inject custom DI token" },
  { label: "@Optional", insertText: "@Optional()", kind: "decorator", detail: "Mark DI dependency as optional" },
  { label: "@UseGuards", insertText: "@UseGuards()", kind: "decorator", detail: "Bind CanActivate guard (Stage 05)" },
  { label: "@UseInterceptors", insertText: "@UseInterceptors()", kind: "decorator", detail: "Bind Promise onion interceptor (Stage 06/10)" },
  { label: "@UsePipes", insertText: "@UsePipes()", kind: "decorator", detail: "Bind PipeTransform (Stage 08)" },
  { label: "@UseFilters", insertText: "@UseFilters()", kind: "decorator", detail: "Bind ExceptionFilter (Stage EX)" },
  { label: "@Catch", insertText: "@Catch(HttpException)", kind: "decorator", detail: "Declare exception types handled by filter" },
  { label: "@HttpCode", insertText: "@HttpCode(HttpStatus.OK)", kind: "decorator", detail: "Override default HTTP status code" },
  { label: "@Header", insertText: '@Header("x-powered-by", "Bunest")', kind: "decorator", detail: "Set static response header" },
  { label: "@Prop", insertText: '@Prop({ minLength: 2, example: "" })', kind: "decorator", detail: "Single-decorator validation + OpenAPI (@bunest/validation)" },
  { label: "ValidationPipe", insertText: "new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })", kind: "pipe", detail: "Secure-by-default DTO validator" },
  { label: "ParseIntPipe", insertText: "ParseIntPipe", kind: "pipe", detail: "Parse integer route/query param" },
  { label: "ParseBoolPipe", insertText: "ParseBoolPipe", kind: "pipe", detail: "Parse boolean param" },
  { label: "DefaultValuePipe", insertText: 'new DefaultValuePipe("")', kind: "pipe", detail: "Supply fallback when param is missing" },
  { label: "Scope.REQUEST", insertText: "Scope.REQUEST", kind: "util", detail: "Per-request DI scope (AsyncLocalStorage)" },
  { label: "forwardRef", insertText: "forwardRef(() => )", kind: "util", detail: "Break intentional circular dependency" },
  { label: "defineRoutes", insertText: 'defineRoutes("/api", (r) => {\n  r.get("/hello", () => ({ ok: true }));\n})', kind: "util", detail: "Zero-decorator functional route builder" },
];

const TS_KEYWORDS = new Set([
  "import", "export", "from", "as", "type", "interface", "class", "extends",
  "implements", "abstract", "constructor", "public", "private", "protected",
  "readonly", "static", "override", "async", "await", "function", "return",
  "const", "let", "var", "new", "if", "else", "for", "of", "in", "while",
  "switch", "case", "default", "break", "continue", "try", "catch", "finally",
  "throw", "typeof", "instanceof", "keyof", "void", "null", "undefined",
  "true", "false", "this", "super", "enum", "declare", "satisfies", "yield",
]);

const TS_BUILTINS = new Set([
  "Promise", "Response", "Request", "Headers", "URL", "Blob", "ReadableStream",
  "AsyncIterable", "AsyncGenerator", "Uint8Array", "ArrayBuffer", "Record",
  "Array", "Map", "Set", "Date", "Error", "Symbol", "Number", "String",
  "Boolean", "Object", "Function", "console", "JSON", "crypto", "performance",
  "unknown", "never", "any", "string", "number", "boolean", "bigint", "symbol",
  "object",
]);

const AUTO_PAIRS: Record<string, string> = {
  "{": "}",
  "(": ")",
  "[": "]",
  '"': '"',
  "'": "'",
  "`": "`",
};

function escHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function highlightTsCode(code: string): string {
  let out = "";
  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i]!;
    const next = code[i + 1];

    if (ch === "/" && next === "/") {
      const end = code.indexOf("\n", i);
      const slice = end === -1 ? code.slice(i) : code.slice(i, end);
      out += `<span class="tok-comment">${escHtml(slice)}</span>`;
      i += slice.length;
      continue;
    }

    if (ch === "/" && next === "*") {
      const end = code.indexOf("*/", i + 2);
      const slice = end === -1 ? code.slice(i) : code.slice(i, end + 2);
      out += `<span class="tok-comment">${escHtml(slice)}</span>`;
      i += slice.length;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (code[j] === "\\") {
          j += 2;
          continue;
        }
        if (code[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += `<span class="tok-string">${escHtml(code.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    if (ch === "@" && next && /[A-Za-z_$]/.test(next)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$.]/.test(code[j]!)) j += 1;
      out += `<span class="tok-decorator">${escHtml(code.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(code[i - 1]!))) {
      let j = i;
      while (j < len && /[0-9a-fA-FxXoObB._]/.test(code[j]!)) j += 1;
      out += `<span class="tok-number">${escHtml(code.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$]/.test(code[j]!)) j += 1;
      const word = code.slice(i, j);
      const after = code[j];
      if (TS_KEYWORDS.has(word)) {
        out += `<span class="tok-keyword">${escHtml(word)}</span>`;
      } else if (TS_BUILTINS.has(word)) {
        out += `<span class="tok-type">${escHtml(word)}</span>`;
      } else if (after === "(") {
        out += `<span class="tok-fn">${escHtml(word)}</span>`;
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        out += `<span class="tok-class">${escHtml(word)}</span>`;
      } else {
        out += escHtml(word);
      }
      i = j;
      continue;
    }

    if ("{}[]()<>:;,.=+-*/!&|?".includes(ch)) {
      out += `<span class="tok-punct">${escHtml(ch)}</span>`;
      i += 1;
      continue;
    }

    out += escHtml(ch);
    i += 1;
  }

  return out;
}

export class BunestCodeEditor {
  private readonly root: HTMLElement;
  private readonly gutter: HTMLDivElement;
  private readonly pre: HTMLPreElement;
  private readonly codeEl: HTMLElement;
  private readonly textarea: HTMLTextAreaElement;
  private readonly popup: HTMLDivElement;
  private readonly opts: CodeEditorOptions;

  private errorLine: number | null = null;
  private acMatches: readonly AutocompleteItem[] = [];
  private acSelected = 0;
  private acTokenStart = 0;

  constructor(opts: CodeEditorOptions) {
    this.opts = opts;
    this.root = document.createElement("div");
    this.root.className = "pg-editor-wrap";

    this.gutter = document.createElement("div");
    this.gutter.className = "pg-editor-gutter";
    this.gutter.setAttribute("aria-hidden", "true");

    const surface = document.createElement("div");
    surface.className = "pg-editor-surface";

    this.pre = document.createElement("pre");
    this.pre.className = "pg-editor-highlight";
    this.pre.setAttribute("aria-hidden", "true");
    this.codeEl = document.createElement("code");
    this.pre.appendChild(this.codeEl);

    this.textarea = document.createElement("textarea");
    this.textarea.className = "pg-editor-input";
    this.textarea.spellcheck = false;
    this.textarea.autocomplete = "off";
    this.textarea.setAttribute("autocapitalize", "off");
    this.textarea.setAttribute("aria-label", "TypeScript code editor");

    this.popup = document.createElement("div");
    this.popup.className = "pg-ac-popup";
    this.popup.hidden = true;

    surface.appendChild(this.pre);
    surface.appendChild(this.textarea);
    surface.appendChild(this.popup);

    this.root.appendChild(this.gutter);
    this.root.appendChild(surface);
    opts.container.innerHTML = "";
    opts.container.appendChild(this.root);

    this.bindEvents();
  }

  getValue(): string {
    return this.textarea.value;
  }

  setValue(value: string): void {
    this.textarea.value = value;
    this.errorLine = null;
    this.closeAutocomplete();
    this.render();
    this.emitCursor();
  }

  setErrorLine(line: number | null): void {
    this.errorLine = line;
    this.renderGutter();
  }

  focus(): void {
    this.textarea.focus();
  }

  private bindEvents(): void {
    this.textarea.addEventListener("input", () => {
      this.errorLine = null;
      this.render();
      this.emitCursor();
      this.updateAutocomplete();
      this.opts.onChange(this.textarea.value);
    });

    this.textarea.addEventListener("scroll", () => {
      this.pre.scrollTop = this.textarea.scrollTop;
      this.pre.scrollLeft = this.textarea.scrollLeft;
      this.gutter.scrollTop = this.textarea.scrollTop;
    });

    this.textarea.addEventListener("click", () => {
      this.closeAutocomplete();
      this.emitCursor();
    });

    this.textarea.addEventListener("keyup", (e) => {
      if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "Home" ||
        e.key === "End"
      ) {
        this.emitCursor();
      }
    });

    this.textarea.addEventListener("blur", () => {
      setTimeout(() => this.closeAutocomplete(), 140);
    });

    this.textarea.addEventListener("keydown", (e) => this.handleKeydown(e));
  }

  private handleKeydown(e: KeyboardEvent): void {
    // Run shortcut: Ctrl/Cmd + Enter or Ctrl/Cmd + S
    if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.key.toLowerCase() === "s")) {
      e.preventDefault();
      this.closeAutocomplete();
      this.opts.onRunShortcut();
      return;
    }

    // Trigger autocomplete: Ctrl+Space
    if (e.ctrlKey && e.code === "Space") {
      e.preventDefault();
      this.updateAutocomplete(true);
      return;
    }

    // Autocomplete popup navigation
    if (!this.popup.hidden && this.acMatches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.acSelected = (this.acSelected + 1) % this.acMatches.length;
        this.renderAutocomplete();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.acSelected =
          (this.acSelected - 1 + this.acMatches.length) % this.acMatches.length;
        this.renderAutocomplete();
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const picked = this.acMatches[this.acSelected];
        if (picked) this.applyCompletion(picked);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        this.closeAutocomplete();
        return;
      }
    }

    // Toggle line comment: Ctrl/Cmd + /
    if ((e.ctrlKey || e.metaKey) && e.key === "/") {
      e.preventDefault();
      this.toggleComment();
      return;
    }

    // Tab / Shift+Tab indentation (2 spaces)
    if (e.key === "Tab") {
      e.preventDefault();
      this.handleIndent(e.shiftKey);
      return;
    }

    // Smart Enter auto-indent
    if (e.key === "Enter") {
      e.preventDefault();
      this.handleSmartEnter();
      return;
    }

    // Auto-close brackets/quotes when no selection or wrapping selection
    const closing = AUTO_PAIRS[e.key];
    if (closing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;
      const val = this.textarea.value;
      const nextChar = val[end] ?? "";
      // Skip typing duplicate closing quote
      if (start === end && e.key === closing && nextChar === closing) {
        e.preventDefault();
        this.textarea.selectionStart = this.textarea.selectionEnd = start + 1;
        this.emitCursor();
        return;
      }
      if (start === end && (!nextChar || /[\s)\]},;:]/.test(nextChar))) {
        e.preventDefault();
        this.replaceRange(start, end, `${e.key}${closing}`, start + 1);
        return;
      }
    }
  }

  private replaceRange(
    start: number,
    end: number,
    insert: string,
    cursorPos = start + insert.length,
  ): void {
    const val = this.textarea.value;
    const next = val.slice(0, start) + insert + val.slice(end);
    this.textarea.value = next;
    this.textarea.selectionStart = this.textarea.selectionEnd = cursorPos;
    this.errorLine = null;
    this.render();
    this.emitCursor();
    this.opts.onChange(next);
  }

  private handleIndent(outdent: boolean): void {
    const val = this.textarea.value;
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;

    if (!outdent && start === end) {
      this.replaceRange(start, end, "  ");
      return;
    }

    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const selected = val.slice(lineStart, end);
    const lines = selected.split("\n");
    let deltaStart = 0;

    const updated = lines.map((line, idx) => {
      if (outdent) {
        if (line.startsWith("  ")) {
          if (idx === 0) deltaStart = -2;
          return line.slice(2);
        }
        if (line.startsWith(" ") || line.startsWith("\t")) {
          if (idx === 0) deltaStart = -1;
          return line.slice(1);
        }
        return line;
      }
      if (idx === 0) deltaStart = 2;
      return `  ${line}`;
    });

    const replaced = updated.join("\n");
    const next = val.slice(0, lineStart) + replaced + val.slice(end);
    this.textarea.value = next;
    this.textarea.selectionStart = Math.max(lineStart, start + deltaStart);
    this.textarea.selectionEnd = lineStart + replaced.length;
    this.render();
    this.emitCursor();
    this.opts.onChange(next);
  }

  private handleSmartEnter(): void {
    const val = this.textarea.value;
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const currentLine = val.slice(lineStart, start);
    const indentMatch = /^([ \t]*)/.exec(currentLine);
    const baseIndent = indentMatch ? indentMatch[1]! : "";
    const trimmed = currentLine.trimEnd();
    const afterChar = val[end] ?? "";

    if (
      (trimmed.endsWith("{") && afterChar === "}") ||
      (trimmed.endsWith("[") && afterChar === "]") ||
      (trimmed.endsWith("(") && afterChar === ")")
    ) {
      const insert = `\n${baseIndent}  \n${baseIndent}`;
      this.replaceRange(start, end, insert, start + 1 + baseIndent.length + 2);
      return;
    }

    const extra =
      trimmed.endsWith("{") || trimmed.endsWith("(") || trimmed.endsWith("[")
        ? "  "
        : "";
    this.replaceRange(start, end, `\n${baseIndent}${extra}`);
  }

  private toggleComment(): void {
    const val = this.textarea.value;
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const lineEndIdx = val.indexOf("\n", end);
    const lineEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
    const block = val.slice(lineStart, lineEnd);
    const lines = block.split("\n");
    const allCommented = lines.every(
      (l) => l.trim().length === 0 || /^\s*\/\//.test(l),
    );
    const nextLines = lines.map((l) => {
      if (l.trim().length === 0) return l;
      return allCommented
        ? l.replace(/^(\s*)\/\/\s?/, "$1")
        : l.replace(/^(\s*)/, "$1// ");
    });
    const replaced = nextLines.join("\n");
    const next = val.slice(0, lineStart) + replaced + val.slice(lineEnd);
    this.textarea.value = next;
    this.textarea.selectionStart = lineStart;
    this.textarea.selectionEnd = lineStart + replaced.length;
    this.render();
    this.emitCursor();
    this.opts.onChange(next);
  }

  private updateAutocomplete(force = false): void {
    const pos = this.textarea.selectionStart;
    if (pos !== this.textarea.selectionEnd) {
      this.closeAutocomplete();
      return;
    }
    const val = this.textarea.value;
    const lineStart = val.lastIndexOf("\n", pos - 1) + 1;
    const before = val.slice(lineStart, pos);
    const match = /(@[A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_.]{1,})$/.exec(before);
    const token = match ? match[1]! : "";

    if (!force && !token.startsWith("@")) {
      this.closeAutocomplete();
      return;
    }

    const q = token.toLowerCase();
    const matches = BUNEST_COMPLETIONS.filter((item) =>
      q ? item.label.toLowerCase().includes(q) : true,
    ).slice(0, 8);

    if (matches.length === 0) {
      this.closeAutocomplete();
      return;
    }

    this.acMatches = matches;
    this.acSelected = 0;
    this.acTokenStart = pos - token.length;
    this.renderAutocomplete();
  }

  private renderAutocomplete(): void {
    if (this.acMatches.length === 0) {
      this.closeAutocomplete();
      return;
    }
    this.popup.hidden = false;
    this.popup.innerHTML = this.acMatches
      .map(
        (item, idx) => `<button type="button" class="pg-ac-item${idx === this.acSelected ? " is-selected" : ""}" data-ac-idx="${idx}">
          <span class="pg-ac-kind pg-ac-kind-${item.kind}">${item.kind === "decorator" ? "@" : item.kind[0]!.toUpperCase()}</span>
          <span class="pg-ac-label">${escHtml(item.label)}</span>
          <span class="pg-ac-detail">${escHtml(item.detail)}</span>
        </button>`,
      )
      .join("");

    this.popup.querySelectorAll("[data-ac-idx]").forEach((btn) => {
      btn.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        const idx = Number(btn.getAttribute("data-ac-idx"));
        const picked = this.acMatches[idx];
        if (picked) this.applyCompletion(picked);
      });
    });
  }

  private applyCompletion(item: AutocompleteItem): void {
    const end = this.textarea.selectionStart;
    this.closeAutocomplete();
    this.replaceRange(this.acTokenStart, end, item.insertText);
    this.textarea.focus();
  }

  private closeAutocomplete(): void {
    this.popup.hidden = true;
    this.acMatches = [];
  }

  private emitCursor(): void {
    if (!this.opts.onCursorChange) return;
    const pos = this.textarea.selectionStart;
    const before = this.textarea.value.slice(0, pos);
    const lines = before.split("\n");
    this.opts.onCursorChange({
      line: lines.length,
      column: (lines[lines.length - 1]?.length ?? 0) + 1,
    });
  }

  private renderGutter(): void {
    const lineCount = Math.max(1, this.textarea.value.split("\n").length);
    const rows: string[] = [];
    for (let i = 1; i <= lineCount; i++) {
      const isErr = this.errorLine === i;
      rows.push(
        `<div class="pg-gutter-ln${isErr ? " is-error" : ""}">${i}</div>`,
      );
    }
    this.gutter.innerHTML = rows.join("");
  }

  private render(): void {
    const val = this.textarea.value;
    // Append trailing newline so final empty line renders identically to textarea
    this.codeEl.innerHTML = highlightTsCode(val) + "\n";
    this.renderGutter();
    this.pre.scrollTop = this.textarea.scrollTop;
    this.pre.scrollLeft = this.textarea.scrollLeft;
    this.gutter.scrollTop = this.textarea.scrollTop;
  }
}
