import { afterEach, describe, expect, test } from "bun:test";
import {
  dirname,
  ensureDir,
  join,
  removePath,
  writeTextSync,
} from "@bunest/core";
import {
  analyzeProjectDiagnostics,
  buildStaticModuleGraph,
  explainRoute,
  requireGuardOnMutationsRule,
  runCustomDiagnosticRules,
  scanRouteBodyContracts,
} from "../src/analyzer";
import { scanProjectRoutes } from "../src/commands/routes-diff";
import { transformControllerMetadataSource } from "../src/plugins/metadata.plugin";
import { BunestTypegenScanner } from "../src/typegen/scanner";

const TMP_DIR = Bun.env.TMPDIR ?? Bun.env.TEMP ?? "/tmp";
const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await removePath(dir, { recursive: true, force: true });
  }
});

async function makeTempProject(
  files: Record<string, string>,
): Promise<string> {
  const dir = join(
    TMP_DIR,
    `bunest-cli-http-ast-${crypto.randomUUID().slice(0, 8)}`,
  );
  await ensureDir(join(dir, "src"));
  tempDirs.push(dir);
  writeTextSync(
    join(dir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "bundler",
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          strict: true,
          strictPropertyInitialization: false,
        },
        include: ["src/**/*.ts"],
      },
      null,
      2,
    ),
  );
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    await ensureDir(dirname(full));
    writeTextSync(full, content);
  }
  return dir;
}

describe("Unified @Controller & HTTP route decorator AST support", () => {
  test("typegen scanner extracts routes & metadata from unified controller/route options", async () => {
    const dir = await makeTempProject({
      "src/todos.controller.ts": `
        enum HttpStatus { OK = 200, CREATED = 201, NO_CONTENT = 204 }
        function Controller(..._args: unknown[]): ClassDecorator { return () => {}; }
        function Get(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Post(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Delete(..._args: unknown[]): MethodDecorator { return () => {}; }
        class AuthGuard {}

        @Controller("/todos", { tag: "todos", version: "1", guards: [AuthGuard] })
        export class TodosController {
          @Get({ summary: "List all todos", description: "Returns todos." })
          findAll(): string[] {
            return [];
          }

          @Get({ path: "archived", summary: "List archived", deprecated: true })
          findArchived(): string[] {
            return [];
          }

          @Post({ summary: "Create todo", status: HttpStatus.CREATED, tags: ["writes"] })
          create(): string {
            return "ok";
          }

          @Delete(":id", { summary: "Delete todo", status: HttpStatus.NO_CONTENT, public: true })
          remove(): void {}
        }
      `,
    });

    const scanner = new BunestTypegenScanner({
      cwd: dir,
      sourceRoot: "src",
    });
    const result = scanner.scan();
    const byKey = new Map(result.routes.map((r) => [r.key, r]));

    const listRoute = byKey.get("GET /todos");
    expect(listRoute).toBeDefined();
    expect(listRoute?.summary).toBe("List all todos");
    expect(listRoute?.description).toBe("Returns todos.");
    expect(listRoute?.tags).toEqual(["todos"]);
    expect(listRoute?.version).toBe("1");
    expect(listRoute?.isGuarded).toBe(true);

    const archivedRoute = byKey.get("GET /todos/archived");
    expect(archivedRoute).toBeDefined();
    expect(archivedRoute?.summary).toBe("List archived");
    expect(archivedRoute?.deprecated).toBe(true);
    expect(archivedRoute?.tags).toEqual(["todos"]);

    const createRoute = byKey.get("POST /todos");
    expect(createRoute).toBeDefined();
    expect(createRoute?.statusCode).toBe(201);
    expect(createRoute?.tags).toEqual(["todos", "writes"]);

    const deleteRoute = byKey.get("DELETE /todos/:id");
    expect(deleteRoute).toBeDefined();
    expect(deleteRoute?.summary).toBe("Delete todo");
    expect(deleteRoute?.statusCode).toBe(204);
    expect(deleteRoute?.isGuarded).toBeUndefined();
  });

  test("route-explain and routes-diff do not report false computed-route on @Get({ summary }) and read inline pipeline & version", async () => {
    const dir = await makeTempProject({
      "src/items.controller.ts": `
        function Controller(..._args: unknown[]): ClassDecorator { return () => {}; }
        function Get(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Post(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Module(..._args: unknown[]): ClassDecorator { return () => {}; }
        class JwtGuard {}
        class TimingInterceptor {}
        class ValidationPipe {}

        @Controller("/items", { version: "2", guards: [JwtGuard] })
        export class ItemsController {
          @Get({ summary: "List items", interceptors: [TimingInterceptor] })
          list(): string[] {
            return [];
          }

          @Post({ path: "bulk", pipes: [ValidationPipe], version: "3" })
          bulkCreate(): string {
            return "ok";
          }
        }

        @Module({ controllers: [ItemsController] })
        export class AppModule {}
      `,
    });

    const scanner = new BunestTypegenScanner({ cwd: dir, sourceRoot: "src" });
    scanner.scan();
    const sourceFiles = scanner.getProject().getSourceFiles();
    const moduleGraph = buildStaticModuleGraph(sourceFiles);

    const explainList = await explainRoute({
      query: "GET /items",
      sourceFiles,
      moduleGraph,
    });
    expect(
      explainList.unknowns.filter((u) => u.kind === "computed-route"),
    ).toHaveLength(0);
    expect(explainList.matches).toHaveLength(1);
    const listMatch = explainList.matches[0]!;
    expect(listMatch.version).toBe("2");
    expect(
      listMatch.pipeline.some(
        (p) =>
          p.stage === "guard" &&
          p.name === "JwtGuard" &&
          p.scope === "controller",
      ),
    ).toBe(true);
    expect(
      listMatch.pipeline.some(
        (p) =>
          p.stage === "interceptor" &&
          p.name === "TimingInterceptor" &&
          p.scope === "handler",
      ),
    ).toBe(true);

    const explainBulk = await explainRoute({
      query: "POST /items/bulk",
      sourceFiles,
      moduleGraph,
    });
    expect(explainBulk.matches).toHaveLength(1);
    expect(explainBulk.matches[0]?.version).toBe("3");
    expect(
      explainBulk.matches[0]?.pipeline.some(
        (p) =>
          p.stage === "pipe" &&
          p.name === "ValidationPipe" &&
          p.scope === "handler",
      ),
    ).toBe(true);

    const scanned = await scanProjectRoutes({ cwd: dir, sourceRoot: "src" });
    expect(
      scanned.unknowns.filter((u) => u.kind === "computed-route"),
    ).toHaveLength(0);
    const bulkEntry = scanned.routes.find(
      (r) => r.method === "POST" && r.path === "/items/bulk",
    );
    expect(bulkEntry?.version).toBe("3");
    const listEntry = scanned.routes.find(
      (r) => r.method === "GET" && r.path === "/items",
    );
    expect(listEntry?.version).toBe("2");
  });

  test("diagnostics BUNEST005, BUNEST_DEC009, BUNEST_ARCH002, and module-graph scope handle unified options", async () => {
    const dir = await makeTempProject({
      "src/app.controller.ts": `
        enum Scope { DEFAULT = 0, REQUEST = 1, TRANSIENT = 2 }
        function Controller(..._args: unknown[]): ClassDecorator { return () => {}; }
        function Get(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Post(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Delete(..._args: unknown[]): MethodDecorator { return () => {}; }
        function CurrentUser(): ParameterDecorator { return () => {}; }
        function Module(..._args: unknown[]): ClassDecorator { return () => {}; }
        class AuthGuard {}

        @Controller("/orders", { scope: Scope.REQUEST, guards: [AuthGuard] })
        export class OrdersController {
          @Get({ path: "summary", summary: "Summary A" })
          summaryA(@CurrentUser() user: { id: string }): string {
            return user.id;
          }

          @Get({ path: "summary", summary: "Summary B" })
          summaryB(): string {
            return "dup";
          }

          @Post({ summary: "Create order" })
          create(): string {
            return "created";
          }
        }

        @Controller({ path: "/invoices" })
        export class InvoicesController {
          @Delete(":id", { guards: [AuthGuard] })
          remove(@CurrentUser() user: { id: string }): string {
            return user.id;
          }

          @Post({ summary: "Unguarded mutation" })
          unguarded(): string {
            return "nope";
          }
        }

        @Module({ controllers: [OrdersController, InvoicesController] })
        export class AppModule {}
      `,
    });

    const scanner = new BunestTypegenScanner({ cwd: dir, sourceRoot: "src" });
    const scan = scanner.scan();
    const sourceFiles = scanner.getProject().getSourceFiles();
    const graph = buildStaticModuleGraph(sourceFiles);
    expect(graph.providerByName.get("OrdersController")?.scope).toBe("REQUEST");

    const diags = analyzeProjectDiagnostics({
      sourceFiles,
      scan,
      moduleGraph: graph,
      repositoryDiagnostics: [],
    });
    const dupErrors = diags.filter((d) => d.code === "BUNEST005");
    expect(dupErrors).toHaveLength(1);
    expect(dupErrors[0]?.message).toContain("GET /orders/summary");

    const dec009 = diags.filter((d) => d.code === "BUNEST_DEC009");
    expect(dec009).toHaveLength(0);

    const archDiags = runCustomDiagnosticRules([requireGuardOnMutationsRule], {
      sourceFiles,
      scan,
      moduleGraph: graph,
      entities: [],
      repositories: [],
    });
    expect(archDiags).toHaveLength(1);
    expect(archDiags[0]?.message).toContain("InvoicesController.unguarded");
  });

  test("body-dto-scanner extracts paths, version, and inline pipes from unified route decorators", async () => {
    const dir = await makeTempProject({
      "src/create-item.dto.ts": `
        export class CreateItemDto {
          title: string;
        }
      `,
      "src/items.controller.ts": `
        import { CreateItemDto } from "./create-item.dto";
        function Controller(..._args: unknown[]): ClassDecorator { return () => {}; }
        function Post(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Body(): ParameterDecorator { return () => {}; }
        class CustomPipe {}

        @Controller("/items", { version: "1" })
        export class ItemsController {
          @Post({ path: "create", summary: "Create", pipes: [CustomPipe] })
          create(@Body() dto: CreateItemDto): CreateItemDto {
            return dto;
          }
        }
      `,
    });

    const scan = await scanRouteBodyContracts(dir, { sourceRoot: "src" });
    expect(scan.routes).toHaveLength(1);
    const route = scan.routes[0]!;
    expect(route.key).toBe("POST /items/create");
    expect(route.version).toBe("1");
    expect(
      route.unsupportedReasons.some((r) => r.kind === "dynamic-pipe"),
    ).toBe(true);
  });

  test("metadata.plugin parses inline status/httpCode and @HttpCode(HttpStatus.NO_CONTENT)", () => {
    const source = `
      import { Controller, Delete, Post, HttpCode, HttpStatus } from "@bunest/core";

      @Controller("/todos", { tag: "todos" })
      export class TodosController {
        @Delete(":id", { summary: "Delete todo", status: HttpStatus.NO_CONTENT })
        remove(): void {}

        @Post({ summary: "Reset", httpCode: 202, responses: { 200: "ignored nested" } })
        reset(): void {}

        @Delete("legacy/:id")
        @HttpCode(HttpStatus.NO_CONTENT)
        removeLegacy(): void {}
      }
    `;

    const res = transformControllerMetadataSource(source, "todos.controller.ts");
    expect(res.modified).toBe(true);
    const ctrl = res.controllers[0]!;
    expect(ctrl.methods.find((m) => m.name === "remove")?.status).toBe(204);
    expect(ctrl.methods.find((m) => m.name === "reset")?.status).toBe(202);
    expect(ctrl.methods.find((m) => m.name === "removeLegacy")?.status).toBe(
      204,
    );
  });

  test("explicit @Version, @ApiOperation, and @HttpCode take precedence over inline options", async () => {
    const dir = await makeTempProject({
      "src/override.controller.ts": `
        function Controller(..._args: unknown[]): ClassDecorator { return () => {}; }
        function Get(..._args: unknown[]): MethodDecorator { return () => {}; }
        function ApiOperation(..._args: unknown[]): MethodDecorator { return () => {}; }
        function HttpCode(..._args: unknown[]): MethodDecorator { return () => {}; }
        function Version(..._args: unknown[]): MethodDecorator { return () => {}; }

        @Controller("/override", { version: "1" })
        export class OverrideController {
          @ApiOperation({ summary: "Explicit summary" })
          @HttpCode(202)
          @Version("2")
          @Get({ summary: "Inline summary", status: 201, version: "1" })
          check(): string {
            return "ok";
          }
        }
      `,
    });

    const scanner = new BunestTypegenScanner({ cwd: dir, sourceRoot: "src" });
    const res = scanner.scan();
    const route = res.routes.find((r) => r.key === "GET /override");
    expect(route?.summary).toBe("Explicit summary");
    expect(route?.statusCode).toBe(202);
    expect(route?.version).toBe("2");
  });
});
