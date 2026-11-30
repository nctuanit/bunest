/**
 * Bunest IDE Extension for Monaco Editor (browser port of `apps/vscode-bunest`).
 *
 * Provides:
 * - Live Route CodeLens (`▶ Run`, `🌐 Browser`, `⚡ X-Ray`) above HTTP methods
 * - Real-time static diagnostics (`BUNEST001`, `BUNEST003`, `BUNEST005`, `BUNEST008`, `BUNEST011`)
 * - 1-click Lightbulb Quick Fixes (`CodeActionProvider`)
 * - Rich Bunest Hover docs (ADR-008 stage + resolved route path)
 * - Bunest code snippets (`bunest-ctrl`, `bunest-dto`, `bunest-tsx`, `bunest-guard`, ...)
 */
import type { PlaygroundFile } from "./protocol";

export interface BunestStaticDiagnostic {
  readonly code: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly severity: "error" | "warning";
  readonly symbolName?: string;
}

export interface DetectedRouteLens {
  readonly method: string;
  readonly fullPath: string;
  readonly line: number;
  readonly handlerName: string;
}

function joinRoutePaths(prefix: string, sub: string): string {
  const cleanP = prefix.replace(/^\/+|\/+$/g, "");
  const cleanS = sub.replace(/^\/+|\/+$/g, "");
  const combined = [cleanP, cleanS].filter(Boolean).join("/");
  return `/${combined}`;
}

function lineNumberAtOffset(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function extractFirstStringArg(argsText: string): string {
  const trimmed = argsText.trim();
  const strMatch = /^["'`]([^"'`]*)["'`]/.exec(trimmed);
  if (strMatch) return strMatch[1] ?? "";
  const pathOpt = /\bpath\s*:\s*["'`]([^"'`]*)["'`]/.exec(trimmed);
  if (pathOpt) return pathOpt[1] ?? "";
  return "";
}

/**
 * Extracts all HTTP route methods and their resolved paths from a TypeScript/TSX file
 * for live Monaco CodeLens buttons and duplicate-route checks.
 */
export function extractRoutesForCodeLens(source: string): DetectedRouteLens[] {
  const routes: DetectedRouteLens[] = [];
  const ctrlRe = /@Controller\s*\(([^)]*)\)/g;
  const controllers: Array<{ offset: number; prefix: string }> = [];
  for (const m of source.matchAll(ctrlRe)) {
    controllers.push({
      offset: m.index ?? 0,
      prefix: extractFirstStringArg(m[1] ?? ""),
    });
  }
  if (controllers.length === 0) return routes;

  const methodRe =
    /@(Get|Post|Put|Patch|Delete|Options|Head|All|Sse)\s*\(([^)]*)\)/g;
  for (const m of source.matchAll(methodRe)) {
    const offset = m.index ?? 0;
    const decName = (m[1] ?? "Get").toUpperCase();
    const method = decName === "SSE" ? "GET" : decName;
    const subPath = extractFirstStringArg(m[2] ?? "");

    // Find nearest preceding @Controller
    let prefix = "";
    for (const c of controllers) {
      if (c.offset <= offset) prefix = c.prefix;
      else break;
    }

    const tail = source.slice(offset + m[0].length, offset + m[0].length + 180);
    const handlerMatch =
      /(?:public\s+|async\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(tail);
    routes.push({
      method,
      fullPath: joinRoutePaths(prefix, subPath),
      line: lineNumberAtOffset(source, offset),
      handlerName: handlerMatch?.[1] ?? "handler",
    });
  }

  return routes;
}

/**
 * Lightweight, zero-overhead Bunest static analyzer mirroring `packages/cli/src/analyzer`
 * core rules for instant in-editor squiggles before booting the Worker.
 */
export function analyzeBunestStaticRules(
  files: readonly PlaygroundFile[],
): BunestStaticDiagnostic[] {
  const diags: BunestStaticDiagnostic[] = [];
  const routeSeen = new Map<string, { file: string; line: number }>();

  const interfacesAndTypes = new Set<string>();
  const requestScopedClasses = new Set<string>();
  const moduleOwners = new Map<
    string,
    {
      file: string;
      line: number;
      providers: Set<string>;
      exports: Set<string>;
      imports: Set<string>;
      controllers: Set<string>;
    }
  >();

  const codeFiles = files.filter((f) => /\.(ts|tsx|mts|js|jsx)$/i.test(f.path));

  // Pass 1: Collect interfaces/type aliases, Scope.REQUEST providers, modules, and duplicate routes
  for (const file of codeFiles) {
    const src = file.content;

    for (const m of src.matchAll(
      /\b(?:export\s+)?(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)\b/g,
    )) {
      if (m[1]) interfacesAndTypes.add(m[1]);
    }

    // Duplicate routes (BUNEST005)
    for (const r of extractRoutesForCodeLens(src)) {
      const key = `${r.method} ${r.fullPath}`;
      const prev = routeSeen.get(key);
      if (prev) {
        diags.push({
          code: "BUNEST005",
          file: file.path,
          line: r.line,
          column: 1,
          severity: "error",
          message: `[BUNEST005] Duplicate route "${key}" already declared in ${prev.file}:${prev.line}.`,
        });
      } else {
        routeSeen.set(key, { file: file.path, line: r.line });
      }
    }

    // Collect Scope.REQUEST classes
    for (const m of src.matchAll(
      /@(?:Injectable|Controller)\s*\([^)]*Scope\.REQUEST[^)]*\)[\s\S]{0,160}?\bclass\s+([A-Z][A-Za-z0-9_]*)/g,
    )) {
      if (m[1]) requestScopedClasses.add(m[1]);
    }

    // Collect @Module metadata
    for (const m of src.matchAll(
      /@Module\s*\(\s*\{([\s\S]*?)\}\s*\)[\s\S]{0,120}?\bclass\s+([A-Z][A-Za-z0-9_]*)/g,
    )) {
      const body = m[1] ?? "";
      const modName = m[2] ?? "AppModule";
      const modLine = lineNumberAtOffset(src, m.index ?? 0);
      const extractList = (key: string): Set<string> => {
        const lm = new RegExp(`\\b${key}\\s*:\\s*\\[([\\s\\S]*?)\\]`).exec(body);
        if (!lm?.[1]) return new Set();
        return new Set(
          [...lm[1].matchAll(/\b([A-Z][A-Za-z0-9_]*)\b/g)].map((x) => x[1]!),
        );
      };
      const providers = extractList("providers");
      const exportsSet = extractList("exports");
      const importsSet = extractList("imports");
      const controllers = extractList("controllers");
      moduleOwners.set(modName, {
        file: file.path,
        line: modLine,
        providers,
        exports: exportsSet,
        imports: importsSet,
        controllers,
      });

      // BUNEST011: exported token not in providers or imports
      for (const expTok of exportsSet) {
        if (!providers.has(expTok) && !importsSet.has(expTok)) {
          diags.push({
            code: "BUNEST011",
            file: file.path,
            line: modLine,
            column: 1,
            severity: "error",
            symbolName: expTok,
            message: `[BUNEST011] Module "${modName}" exports "${expTok}", which is neither in its providers nor imports.`,
          });
        }
      }
    }
  }

  // Pass 2: Check constructor DI rules (BUNEST003 Scope Leak, BUNEST008 Interface DI, BUNEST001 Missing Export)
  for (const file of codeFiles) {
    const src = file.content;
    const classRe =
      /((?:@[A-Za-z_$][A-Za-z0-9_$]*(?:\s*\([^)]*\))?\s*)+)(?:export\s+)?class\s+([A-Z][A-Za-z0-9_]*)[^{]*\{/g;

    for (const cm of src.matchAll(classRe)) {
      const decorators = cm[1] ?? "";
      const clsName = cm[2] ?? "";
      if (!/@(?:Injectable|Controller)\b/.test(decorators)) continue;

      const isRequestScoped = /Scope\.REQUEST/.test(decorators);
      const isTransientScoped = /Scope\.TRANSIENT/.test(decorators);
      const classStart = cm.index ?? 0;
      const bodySlice = src.slice(classStart, classStart + 1800);
      const ctorMatch = /\bconstructor\s*\(([^)]*)\)/.exec(bodySlice);
      if (!ctorMatch) continue;

      const paramsText = ctorMatch[1] ?? "";
      const ctorOffset = classStart + (ctorMatch.index ?? 0);
      const ctorLine = lineNumberAtOffset(src, ctorOffset);

      for (const paramRaw of paramsText.split(",")) {
        const param = paramRaw.trim();
        if (!param) continue;
        const hasInject = /@Inject\s*\(/.test(param);
        const typeMatch = /:\s*([A-Z][A-Za-z0-9_]*)/.exec(param);
        if (!typeMatch?.[1]) continue;
        const depType = typeMatch[1];

        // BUNEST008: Interface / type alias without @Inject()
        if (!hasInject && interfacesAndTypes.has(depType)) {
          diags.push({
            code: "BUNEST008",
            file: file.path,
            line: ctorLine,
            column: 1,
            severity: "error",
            symbolName: depType,
            message: `[BUNEST008] "${clsName}" injects interface/type "${depType}" without @Inject(). TypeScript erases interfaces at runtime — add @Inject("${depType}").`,
          });
        }

        // BUNEST003: Singleton injecting Scope.REQUEST provider
        if (
          !isRequestScoped &&
          !isTransientScoped &&
          requestScopedClasses.has(depType)
        ) {
          diags.push({
            code: "BUNEST003",
            file: file.path,
            line: lineNumberAtOffset(src, classStart),
            column: 1,
            severity: "error",
            symbolName: depType,
            message: `[BUNEST003] Scope leak (ADR-012): SINGLETON "${clsName}" cannot inject Scope.REQUEST provider "${depType}". Mark "${clsName}" with { scope: Scope.REQUEST }.`,
          });
        }

        // BUNEST001: Dependency belongs to another module that forgot to export it
        let consumerMod: string | undefined;
        let providerOwnerMod: string | undefined;
        for (const [mName, meta] of moduleOwners.entries()) {
          if (meta.providers.has(clsName) || meta.controllers.has(clsName)) {
            consumerMod = mName;
          }
          if (meta.providers.has(depType)) {
            providerOwnerMod = mName;
          }
        }
        if (
          consumerMod &&
          providerOwnerMod &&
          consumerMod !== providerOwnerMod
        ) {
          const ownerMeta = moduleOwners.get(providerOwnerMod)!;
          const consumerMeta = moduleOwners.get(consumerMod)!;
          if (
            consumerMeta.imports.has(providerOwnerMod) &&
            !ownerMeta.exports.has(depType)
          ) {
            diags.push({
              code: "BUNEST001",
              file: file.path,
              line: ctorLine,
              column: 1,
              severity: "error",
              symbolName: depType,
              message: `[BUNEST001] "${depType}" is private to "${providerOwnerMod}". Add "${depType}" to exports: [${depType}] in ${providerOwnerMod} (${ownerMeta.file}).`,
            });
          }
        }
      }
    }
  }

  return diags;
}

export const BUNEST_DECORATOR_HOVER_DOCS: Readonly<
  Record<string, { readonly stage: string; readonly summary: string }>
> = {
  Controller: {
    stage: "Stage 01 • Route Compile (ADR-011)",
    summary:
      "Declares a stateless HTTP controller compiled once at bootstrap into native `Bun.serve({ routes })` closures. Supports inline `{ tag, guards, pipes, interceptors, filters, host, version }`.",
  },
  Get: {
    stage: "Stage 01 → 09 • HTTP GET Route",
    summary:
      "Registers a compiled GET endpoint. Supports unified inline `{ summary, description, status, responses, guards }`.",
  },
  Post: {
    stage: "Stage 01 → 09 • HTTP POST Route (201 Created default)",
    summary:
      "Registers a compiled POST endpoint (defaults to HTTP `201 Created`). Pair with `@Body()` + `@Prop` DTOs for automatic validation & OpenAPI 3.1.",
  },
  Patch: {
    stage: "Stage 01 → 09 • HTTP PATCH Route",
    summary: "Registers a compiled partial-update PATCH endpoint.",
  },
  Put: {
    stage: "Stage 01 → 09 • HTTP PUT Route",
    summary: "Registers a compiled replacement PUT endpoint.",
  },
  Delete: {
    stage: "Stage 01 → 09 • HTTP DELETE Route",
    summary:
      "Registers a compiled DELETE endpoint. Pass `{ status: HttpStatus.NO_CONTENT }` for RFC 9110 empty-body 204 responses.",
  },
  UseGuards: {
    stage: "Stage 05 • Guards (ADR-008)",
    summary:
      "Runs authorization `CanActivate` gates BEFORE body parsing & validation so unauthorized requests pay zero JSON parsing cost.",
  },
  UseInterceptors: {
    stage: "Stage 06 & 10 • Promise Onion Interceptors (ADR-008)",
    summary:
      "Native async/await Promise onion model (zero RxJS). Wraps parameter extraction, pipes, and handler execution.",
  },
  UsePipes: {
    stage: "Stage 08 • Pipes & Validation (ADR-005 / ADR-009)",
    summary:
      "Transforms & validates route arguments before the controller handler runs.",
  },
  UseFilters: {
    stage: "Stage EX • Exception Filters (ADR-008)",
    summary:
      "Catches exceptions thrown in stages 03–11 and maps them into custom Web `Response` payloads while preserving CORS headers.",
  },
  Prop: {
    stage: "Stage 08 + OpenAPI 3.1 • Single-Decorator DTO",
    summary:
      "Unified `@bunest/validation` decorator: infers type from `design:type`, enforces constraints (`minLength`, `min`, `max`, `enum`, `optional`), and feeds `@bunest/swagger` automatically.",
  },
  Injectable: {
    stage: "Bootstrap DI • ADR-007 / ADR-012",
    summary:
      "Registers a DI provider (`Scope.SINGLETON` default, `Scope.REQUEST` with AsyncLocalStorage isolation, or `Scope.TRANSIENT`). Fail-fast scope-leak checked at bootstrap.",
  },
  Module: {
    stage: "Bootstrap Graph • ADR-007",
    summary:
      "Encapsulates `controllers`, `providers`, `imports`, and `exports`. Providers are private by default unless explicitly exported.",
  },
};

export interface BunestSnippetDef {
  readonly label: string;
  readonly detail: string;
  readonly insertText: string;
}

export const BUNEST_MONACO_SNIPPETS: readonly BunestSnippetDef[] = [
  {
    label: "bunest-ctrl",
    detail: "Bunest unified @Controller with GET/POST routes",
    insertText: [
      '@Controller("/${1:items}", { tag: "${1:items}" })',
      "export class ${2:Items}Controller {",
      '  @Get({ summary: "List all ${1:items}" })',
      "  list() {",
      "    return [];",
      "  }",
      "",
      '  @Get(":id", { summary: "Get ${1:items} by ID" })',
      '  getOne(@Param("id", ParseIntPipe) id: number) {',
      "    return { id };",
      "  }",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-dto",
    detail: "Bunest @Prop single-decorator DTO (validation + OpenAPI)",
    insertText: [
      "export class Create${1:Item}Dto {",
      '  @Prop({ minLength: 2, maxLength: 80, example: "${2:Example title}" })',
      "  title: string;",
      "",
      "  @Prop({ optional: true, min: 1, max: 5, example: 3 })",
      "  priority?: number;",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-tsx",
    detail: "Bunest TSX server-rendered HTML route component",
    insertText: [
      '@Get("/${1:page}", { summary: "Render TSX page" })',
      "${2:renderPage}() {",
      "  return (",
      '    <html lang="en">',
      "      <head><meta charSet=\"utf-8\" /><title>${3:Bunest TSX}</title></head>",
      "      <body>",
      "        <h1>${3:Bunest TSX}</h1>",
      "        <p>Rendered live from TSX inside Bunest!</p>",
      "      </body>",
      "    </html>",
      "  );",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-guard",
    detail: "Bunest CanActivate Guard (Stage 05)",
    insertText: [
      "@Injectable()",
      "export class ${1:Auth}Guard implements CanActivate {",
      "  canActivate(context: ExecutionContext): boolean {",
      "    const req = context.switchToHttp().getRequest();",
      '    return Boolean(req.headers.get("${2:x-api-key}"));',
      "  }",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-interceptor",
    detail: "Bunest zero-RxJS Promise Onion Interceptor (Stages 06 & 10)",
    insertText: [
      "@Injectable()",
      "export class ${1:Timing}Interceptor implements BunestInterceptor {",
      "  async intercept(_context: ExecutionContext, next: CallHandler) {",
      "    const start = performance.now();",
      "    const data = await next.handle();",
      "    return { elapsedMs: Number((performance.now() - start).toFixed(2)), data };",
      "  }",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-filter",
    detail: "Bunest @Catch(HttpException) Exception Filter (Stage EX)",
    insertText: [
      "@Catch(HttpException)",
      "export class ${1:CustomHttp}Filter implements ExceptionFilter {",
      "  catch(exception: HttpException, host: ArgumentsHost): Response {",
      "    const req = host.switchToHttp().getRequest();",
      "    return Response.json(",
      "      { statusCode: exception.getStatus(), path: new URL(req.url).pathname, error: exception.getResponse() },",
      "      { status: exception.getStatus() },",
      "    );",
      "  }",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-service",
    detail: "Bunest @Injectable() Service",
    insertText: [
      "@Injectable()",
      "export class ${1:Feature}Service {",
      "  findAll() {",
      "    return [];",
      "  }",
      "}",
    ].join("\n"),
  },
  {
    label: "bunest-module",
    detail: "Bunest @Module() definition",
    insertText: [
      "@Module({",
      "  controllers: [${1:AppController}],",
      "  providers: [${2:AppService}],",
      "})",
      "export class ${3:AppModule} {}",
    ].join("\n"),
  },
];
