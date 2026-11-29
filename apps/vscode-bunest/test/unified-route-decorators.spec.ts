import { afterEach, describe, expect, it } from "bun:test";
import {
  dirname,
  join,
  mkdirSyncPath,
  removePath,
  writeTextSync,
} from "@bunest/core";
import {
  MockHover,
  MockPosition,
  MockUri,
  createMockTextDocument,
  vscodeMockState,
  type MockCodeLens,
} from "./vscode-mock";

const { BunestWorkspaceIndex } = await import("../src/workspace/workspace-index");
const { BunestCodeLensProvider } = await import(
  "../src/providers/codelens.provider"
);
const { BunestHoverProvider } = await import("../src/providers/hover.provider");
const { BunestDiagnosticsProvider } = await import(
  "../src/providers/diagnostics.provider"
);
const { BunestRoutesTreeProvider } = await import("../src/views/routes.tree");
const {
  extractRouteDecoratorMeta,
  extractRouteSchema,
  parseDtoFields,
  resolveHttpStatusExpression,
} = await import("../src/webview/route-schema-extractor");

const tempDirs: string[] = [];

function createTempWorkspace(files: Record<string, string>): string {
  const tmpBase = Bun.env.TMPDIR ?? Bun.env.TEMP ?? "/tmp";
  const dir = join(
    tmpBase,
    `vscode-bunest-routes-${crypto.randomUUID().slice(0, 8)}`,
  );
  mkdirSyncPath(dir, { recursive: true });
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSyncPath(dirname(abs), { recursive: true });
    writeTextSync(abs, content);
  }
  return dir;
}

afterEach(async () => {
  vscodeMockState.workspaceFolders = [];
  vscodeMockState.configValues = {};
  vscodeMockState.openDocuments = [];
  vscodeMockState.publishedDiagnostics.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await removePath(dir, { recursive: true, force: true });
  }
});

const TODO_ENTITY_SRC = `function Entity(_t?: string): ClassDecorator { return () => {}; }
function PrimaryGeneratedColumn(): PropertyDecorator { return () => {}; }
function Column(): PropertyDecorator { return () => {}; }

@Entity("todos")
export class Todo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column()
  completed: boolean;
}
`;

const UPDATE_TODO_DTO_SRC = `function Prop(_opts?: any): PropertyDecorator { return () => {}; }

export class UpdateTodoDto {
  @Prop({ optional: true, minLength: 2, description: "Updated todo title", example: "Ship unified decorators" })
  title?: string;

  @Prop({ optional: true })
  completed?: boolean;
}
`;

const CANONICAL_TODOS_CONTROLLER = `import { Todo } from "./todo.entity";
import { UpdateTodoDto } from "./update-todo.dto";

enum HttpStatus {
  OK = 200,
  CREATED = 201,
  ACCEPTED = 202,
  NO_CONTENT = 204,
}
class ParseIntPipe {}
function Controller(_prefix?: any, _opts?: any): ClassDecorator { return () => {}; }
function Get(_pathOrOpts?: any, _opts?: any): MethodDecorator { return () => {}; }
function Post(_pathOrOpts?: any, _opts?: any): MethodDecorator { return () => {}; }
function Patch(_pathOrOpts?: any, _opts?: any): MethodDecorator { return () => {}; }
function Delete(_pathOrOpts?: any, _opts?: any): MethodDecorator { return () => {}; }
function Param(_key?: string, _pipe?: any): ParameterDecorator { return () => {}; }
function Body(): ParameterDecorator { return () => {}; }

@Controller("/todos", { tag: "todos" })
export class TodosController {
  @Get({ summary: "List all todos" })
  list(): Promise<Todo[]> {
    return Promise.resolve([]);
  }

  @Get("template", { summary: "Get default todo schema template" })
  getTemplate(): Todo {
    return {} as Todo;
  }

  @Get(":id", { summary: "Get a todo by ID" })
  getOne(@Param("id", ParseIntPipe) id: number): Promise<Todo> {
    return Promise.resolve({ id, title: "Demo", completed: false });
  }

  @Post({ summary: "Create a new todo" })
  create(@Body() dto: Todo): Promise<Todo> {
    return Promise.resolve(dto);
  }

  @Patch(":id", { summary: "Update a todo" })
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateTodoDto,
  ): Promise<Todo> {
    return Promise.resolve({ id, title: dto.title ?? "", completed: Boolean(dto.completed) });
  }

  @Delete(":id", { summary: "Delete a todo", status: HttpStatus.NO_CONTENT })
  remove(@Param("id", ParseIntPipe) id: number): Promise<void> {
    void id;
    return Promise.resolve();
  }
}
`;

describe("vscode-bunest unified @Controller and HTTP route decorator options", () => {
  it("resolves numeric and HttpStatus.* status expressions and parses @Prop(...) DTO fields", () => {
    expect(resolveHttpStatusExpression("204")).toBe(204);
    expect(resolveHttpStatusExpression("HttpStatus.NO_CONTENT")).toBe(204);
    expect(resolveHttpStatusExpression("HttpStatus.CREATED")).toBe(201);
    expect(resolveHttpStatusExpression("HttpStatus.ACCEPTED")).toBe(202);
    expect(resolveHttpStatusExpression("HttpStatus.OK")).toBe(200);
    expect(resolveHttpStatusExpression("unknownVar")).toBeUndefined();

    const dtoFields = parseDtoFields(`
      @Prop({ optional: true, minLength: 2, description: "Updated todo title", example: "Ship unified decorators" })
      title?: string;

      @Prop({ optional: true })
      completed?: boolean;

      @Prop({ email: true })
      ownerEmail: string;
    `);
    expect(dtoFields).toHaveLength(3);
    expect(dtoFields[0]).toMatchObject({
      name: "title",
      type: "string",
      required: false,
      example: "Ship unified decorators",
      description: "Updated todo title",
      constraints: ["minLength: 2"],
    });
    expect(dtoFields[1]).toMatchObject({
      name: "completed",
      type: "boolean",
      required: false,
    });
    expect(dtoFields[2]).toMatchObject({
      name: "ownerEmail",
      type: "string",
      required: true,
      example: "user@example.com",
      constraints: ["format: email"],
    });
  });

  it("resolves exact routes, paths, summaries, tags, status codes, and DTOs across Routes View, CodeLens, Hover, Diagnostics, and HTTP Studio for canonical TodosController", async () => {
    const dir = createTempWorkspace({
      "src/todo.entity.ts": TODO_ENTITY_SRC,
      "src/update-todo.dto.ts": UPDATE_TODO_DTO_SRC,
      "src/todos.controller.ts": CANONICAL_TODOS_CONTROLLER,
    });

    const ctrlPath = join(dir, "src/todos.controller.ts");
    const ctrlDoc = createMockTextDocument(ctrlPath, CANONICAL_TODOS_CONTROLLER);
    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "todos-app", index: 0 },
    ];
    vscodeMockState.openDocuments = [ctrlDoc];

    const index = new BunestWorkspaceIndex();
    const diagProvider = new BunestDiagnosticsProvider(index);
    await index.initialize();

    const snap = index.getSnapshotForFile(ctrlPath)!;
    const routes = snap.scan.routes;
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual(
      [
        "GET /todos",
        "GET /todos/template",
        "GET /todos/:id",
        "POST /todos",
        "PATCH /todos/:id",
        "DELETE /todos/:id",
      ].sort(),
    );

    // 1. Diagnostics: zero false duplicate-route (BUNEST005) errors
    const publishedDiags = vscodeMockState.publishedDiagnostics.get(ctrlPath) ?? [];
    expect(publishedDiags.filter((d) => d.code === "BUNEST005")).toHaveLength(0);

    // 2. Routes Explorer Tree: displays controller tag, route summaries, and HTTP 204 badge without sibling bleed
    const routesTree = new BunestRoutesTreeProvider(index);
    const ctrlNodes = routesTree.getChildren();
    expect(ctrlNodes).toHaveLength(1);
    expect(ctrlNodes[0]!.label).toBe("TodosController");
    expect(String(ctrlNodes[0]!.description)).toContain("6 routes");
    expect(String(ctrlNodes[0]!.description)).toContain("todos");

    const routeNodes = routesTree.getChildren(ctrlNodes[0]!);
    expect(routeNodes).toHaveLength(6);

    const listNode = routeNodes.find((n) => n.label === "GET /todos")!;
    expect(listNode.meta?.summary).toBe("List all todos");
    expect(listNode.meta?.tags).toEqual(["todos"]);
    expect(listNode.meta?.statusCode).toBeUndefined();
    expect(String(listNode.description)).toContain("List all todos");

    const deleteNode = routeNodes.find((n) => n.label === "DELETE /todos/:id")!;
    expect(deleteNode.meta?.summary).toBe("Delete a todo");
    expect(deleteNode.meta?.statusCode).toBe(204);
    expect(deleteNode.meta?.tags).toEqual(["todos"]);
    expect(String(deleteNode.description)).toContain("[204]");
    expect(String(deleteNode.description)).toContain("Delete a todo");
    expect(String(deleteNode.tooltip)).toContain("HTTP 204");
    expect(String(deleteNode.tooltip)).toContain("Tags: todos");

    // Filtering by tag or summary works in Routes Explorer
    routesTree.setFilter("Delete a todo");
    const filteredCtrl = routesTree.getChildren();
    expect(routesTree.getChildren(filteredCtrl[0]!)).toHaveLength(1);
    expect(routesTree.getChildren(filteredCtrl[0]!)[0]!.label).toBe(
      "DELETE /todos/:id",
    );

    // 3. CodeLens: `▶ Send ...` on all 6 routes with enriched summary/status/tag tooltips
    const codeLensProvider = new BunestCodeLensProvider(index);
    const lenses = codeLensProvider.provideCodeLenses(
      ctrlDoc as unknown as import("vscode").TextDocument,
    ) as unknown as MockCodeLens[];
    const sendLenses = lenses.filter(
      (l) => l.command?.command === "bunest.sendRequest",
    );
    expect(sendLenses.map((l) => l.command?.title).sort()).toEqual(
      [
        "▶ Send GET /todos",
        "▶ Send GET /todos/template",
        "▶ Send GET /todos/:id",
        "▶ Send POST /todos",
        "▶ Send PATCH /todos/:id",
        "▶ Send DELETE /todos/:id",
      ].sort(),
    );
    const deleteLens = sendLenses.find(
      (l) => l.command?.title === "▶ Send DELETE /todos/:id",
    )!;
    expect(deleteLens.command?.tooltip).toContain("Delete a todo");
    expect(deleteLens.command?.tooltip).toContain("HTTP 204");
    expect(deleteLens.command?.tooltip).toContain("todos");

    // 4. Hover: hovering on handler OR route decorator line shows summary, status, and tags
    const hoverProvider = new BunestHoverProvider(index);
    const ctrlLines = CANONICAL_TODOS_CONTROLLER.split("\n");
    const deleteDecLine = ctrlLines.findIndex((l) =>
      l.includes('@Delete(":id"'),
    );
    const deleteHover = hoverProvider.provideHover(
      ctrlDoc as unknown as import("vscode").TextDocument,
      new MockPosition(deleteDecLine, 10) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(deleteHover).toBeDefined();
    expect(deleteHover!.contents.value).toContain("DELETE /todos/:id");
    expect(deleteHover!.contents.value).toContain("**Delete a todo**");
    expect(deleteHover!.contents.value).toContain("**Status:** `204`");
    expect(deleteHover!.contents.value).toContain("**Tags:** `todos`");

    const listDecLine = ctrlLines.findIndex((l) =>
      l.includes('@Get({ summary: "List all todos" })'),
    );
    const listHover = hoverProvider.provideHover(
      ctrlDoc as unknown as import("vscode").TextDocument,
      new MockPosition(listDecLine, 10) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(listHover).toBeDefined();
    expect(listHover!.contents.value).toContain("GET /todos");
    expect(listHover!.contents.value).toContain("**List all todos**");
    expect(listHover!.contents.value).not.toContain("**Status:** `204`");

    // 5. HTTP Studio `extractRouteSchema`: resolves summary, tags, statusCode, pathParams, and @Prop DTO bodyFields
    const deleteRoute = routes.find((r) => r.method === "DELETE")!;
    const deleteSchema = extractRouteSchema(index, deleteRoute);
    expect(deleteSchema.summary).toBe("Delete a todo");
    expect(deleteSchema.statusCode).toBe(204);
    expect(deleteSchema.tags).toEqual(["todos"]);
    expect(deleteSchema.isGuarded).toBe(false);
    expect(deleteSchema.pathParams).toHaveLength(1);
    expect(deleteSchema.pathParams[0]!.name).toBe("id");
    expect(deleteSchema.pathParams[0]!.type).toBe("number");

    const patchRoute = routes.find((r) => r.method === "PATCH")!;
    const patchSchema = extractRouteSchema(index, patchRoute);
    expect(patchSchema.summary).toBe("Update a todo");
    expect(patchSchema.tags).toEqual(["todos"]);
    expect(patchSchema.bodyTypeName).toBe("UpdateTodoDto");
    expect(patchSchema.bodyFields.map((f) => f.name)).toEqual([
      "title",
      "completed",
    ]);
    expect(patchSchema.bodyFields[0]!.required).toBe(false);
    expect(patchSchema.bodyFields[0]!.constraints).toContain("minLength: 2");

    diagProvider.dispose();
    index.dispose();
  });

  it("handles inline security/guards/version/deprecated/responses isolation and stacked @ApiOperation/@HttpCode precedence", () => {
    const src = `
class AuthGuard {}

@Controller({ path: "/admin/items", tags: ["admin", "items"], bearerAuth: true, version: "2" })
export class AdminItemsController {
  @Get("search", {
    summary: "Search items",
    description: "Top-level search description",
    deprecated: true,
    tag: "search",
    responses: { 404: { description: "Nested response description must not leak" } },
  })
  search(): Promise<unknown[]> {
    return Promise.resolve([]);
  }

  @ApiOperation({ description: "Detailed override description" })
  @HttpCode(202)
  @Post("bulk", { summary: "Bulk insert", status: 201, guards: [AuthGuard] })
  bulk(): Promise<void> {
    return Promise.resolve();
  }
}

@Controller("/public", { tag: "public", bearerAuth: false, guards: [] })
export class PublicController {
  @Delete(":id", { summary: "Delete public item", httpCode: 204, bearerAuth: false, guards: [] })
  remove(): Promise<void> {
    return Promise.resolve();
  }
}
`;
    const lines = src.split("\n");
    const mkRoute = (
      controllerName: string,
      handlerName: string,
      method: string,
      path: string,
    ) => {
      const lineIdx = lines.findIndex((l) => l.includes(`${handlerName}(`));
      return {
        key: `${method} ${path}`,
        method,
        path,
        paramsTypeText: "Record<string, never>",
        queryTypeText: "Record<string, never>",
        bodyTypeText: "never",
        responseTypeText: "Promise<void>",
        controllerName,
        handlerName,
        sourceFile: "/virtual/admin.controller.ts",
        location: {
          filePath: "/virtual/admin.controller.ts",
          line: lineIdx + 1,
          column: 3,
          endLine: lineIdx + 1,
          endColumn: 20,
          start: 0,
          end: 0,
        },
        imports: [],
      };
    };

    const searchMeta = extractRouteDecoratorMeta(
      src,
      mkRoute("AdminItemsController", "search", "GET", "/admin/items/search"),
    );
    expect(searchMeta.summary).toBe("Search items");
    expect(searchMeta.description).toBe("Top-level search description");
    expect(searchMeta.deprecated).toBe(true);
    expect(searchMeta.version).toBe("2");
    expect(searchMeta.tags).toEqual(["admin", "items", "search"]);
    expect(searchMeta.isGuarded).toBe(true);

    // Stacked @ApiOperation + @HttpCode merge cleanly with inline @Post options
    const bulkMeta = extractRouteDecoratorMeta(
      src,
      mkRoute("AdminItemsController", "bulk", "POST", "/admin/items/bulk"),
    );
    expect(bulkMeta.summary).toBe("Bulk insert");
    expect(bulkMeta.description).toBe("Detailed override description");
    expect(bulkMeta.statusCode).toBe(202);
    expect(bulkMeta.isGuarded).toBe(true);
    expect(bulkMeta.tags).toEqual(["admin", "items"]);

    // Separate controller does NOT inherit guards/tags from AdminItemsController, and `bearerAuth: false` / `guards: []` stay unguarded
    const publicMeta = extractRouteDecoratorMeta(
      src,
      mkRoute("PublicController", "remove", "DELETE", "/public/:id"),
    );
    expect(publicMeta.summary).toBe("Delete public item");
    expect(publicMeta.statusCode).toBe(204);
    expect(publicMeta.tags).toEqual(["public"]);
    expect(publicMeta.isGuarded).toBe(false);
  });

  it("integrates with @bunest/cli analyzer for options-only @Controller({ path, ... }), @Get({ path, ... }), and inline guards (BUNEST_ARCH002)", async () => {
    const controllerSrc = `class AuthGuard {}
function Controller(_prefixOrOpts?: any, _opts?: any): ClassDecorator { return () => {}; }
function Get(_pathOrOpts?: any, _opts?: any): MethodDecorator { return () => {}; }
function Post(_pathOrOpts?: any, _opts?: any): MethodDecorator { return () => {}; }

@Controller({ path: "/reports", tags: ["reports"], bearerAuth: true, version: "2" })
export class ReportsController {
  @Get({ path: "summary", summary: "Get summary report", operationId: "getReportSummary" })
  getSummary(): Promise<{ ok: boolean }> {
    return Promise.resolve({ ok: true });
  }

  @Post({ path: "export", summary: "Export report", status: 202, guards: [AuthGuard] })
  exportReport(): Promise<void> {
    return Promise.resolve();
  }
}
`;
    const dir = createTempWorkspace({
      "bunest.config.ts": `export default {
  diagnostics: {
    presetRules: ["require-guard-on-mutations"],
  },
};
`,
      "src/reports.controller.ts": controllerSrc,
    });

    const ctrlPath = join(dir, "src/reports.controller.ts");
    const ctrlDoc = createMockTextDocument(ctrlPath, controllerSrc);
    vscodeMockState.workspaceFolders = [
      { uri: MockUri.file(dir), name: "reports-app", index: 0 },
    ];
    vscodeMockState.openDocuments = [ctrlDoc];

    const index = new BunestWorkspaceIndex();
    const diagProvider = new BunestDiagnosticsProvider(index);
    await index.initialize();

    const snap = index.getSnapshotForFile(ctrlPath)!;
    expect(snap.scan.routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      "GET /reports/summary",
      "POST /reports/export",
    ]);

    // Inline `guards: [AuthGuard]` + `bearerAuth: true` satisfies BUNEST_ARCH002 with 0 mutation guard warnings
    const diags = vscodeMockState.publishedDiagnostics.get(ctrlPath) ?? [];
    expect(diags.filter((d) => d.code === "BUNEST_ARCH002")).toHaveLength(0);

    const exportRoute = snap.scan.routes.find((r) => r.method === "POST")!;
    expect(exportRoute.summary).toBe("Export report");
    expect(exportRoute.statusCode).toBe(202);
    expect(exportRoute.tags).toEqual(["reports"]);
    expect(exportRoute.isGuarded).toBe(true);

    const summaryRoute = snap.scan.routes.find((r) => r.method === "GET")!;
    const summarySchema = extractRouteSchema(index, summaryRoute);
    expect(summarySchema.summary).toBe("Get summary report");
    expect(summarySchema.tags).toEqual(["reports"]);
    expect(summarySchema.version).toBe("2");
    expect(summarySchema.isGuarded).toBe(true);

    const hoverProvider = new BunestHoverProvider(index);
    const exportLine = controllerSrc
      .split("\n")
      .findIndex((l) => l.includes("exportReport("));
    const exportHover = hoverProvider.provideHover(
      ctrlDoc as unknown as import("vscode").TextDocument,
      new MockPosition(exportLine, 6) as unknown as import("vscode").Position,
    ) as unknown as MockHover | undefined;
    expect(exportHover).toBeDefined();
    expect(exportHover!.contents.value).toContain("POST /reports/export");
    expect(exportHover!.contents.value).toContain("**Export report**");
    expect(exportHover!.contents.value).toContain("**Status:** `202`");
    expect(exportHover!.contents.value).toContain("**Auth / Guards:** Protected");

    diagProvider.dispose();
    index.dispose();
  });
});
