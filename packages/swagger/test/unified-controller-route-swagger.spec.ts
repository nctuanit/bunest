import { describe, expect, test } from "bun:test";
import {
  Body,
  BunestFactory,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Redirect,
  RequestMapping,
  RequestMethod,
  Sse,
  VersioningType,
} from "@bunest/core";
import {
  ApiBearerAuth,
  ApiExcludeController,
  ApiExcludeEndpoint,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
  DocumentBuilder,
  SwaggerModule,
  ApiProperty,
  ApiPropertyOptional,
} from "../src/index";

class TodoDto {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: "Ship unified decorators" })
  title: string;

  @ApiProperty({ example: false })
  completed: boolean;
}

class UpdateTodoDto {
  @ApiPropertyOptional({ example: "Updated title" })
  title?: string;

  @ApiPropertyOptional({ example: true })
  completed?: boolean;
}

function createCanonicalConfig() {
  return new DocumentBuilder()
    .setTitle("Todos API")
    .setVersion("1.0.0")
    .addBearerAuth()
    .addApiKey({ name: "X-API-Key" }, "api-key")
    .build();
}

describe("Unified @Controller() & HTTP Route Decorators — OpenAPI Parity", () => {
  test("produces structurally identical OpenAPI 3.1 output vs stacked @ApiTags/@ApiOperation/@HttpCode/@ApiBearerAuth/@ApiResponse/@ApiExclude*", async () => {
    const buildInlineDoc = async () => {
      @Controller("/todos", { tag: "todos", bearerAuth: true })
      class TodosController {
        @Get({ summary: "List all todos" })
        list(): Promise<TodoDto[]> {
          return Promise.resolve([]);
        }

        @Get("template", { summary: "Get default todo schema template" })
        getTemplate(): TodoDto {
          return { id: 0, title: "", completed: false };
        }

        @Get(":id", {
          summary: "Get a todo by ID",
          description: "Returns a single todo record",
          responses: {
            200: { description: "Todo found", type: TodoDto },
            404: "Todo not found",
          },
        })
        getOne(@Param("id", ParseIntPipe) id: number): Promise<TodoDto> {
          return Promise.resolve({ id, title: "Demo", completed: false });
        }

        @Post({
          summary: "Create a new todo",
          headers: { "X-Resource": "todo" },
        })
        create(@Body() dto: TodoDto): Promise<TodoDto> {
          return Promise.resolve(dto);
        }

        @Patch(":id", {
          summary: "Update a todo",
          operationId: "patchTodoById",
          deprecated: true,
        })
        update(
          @Param("id", ParseIntPipe) id: number,
          @Body() dto: UpdateTodoDto,
        ): Promise<TodoDto> {
          return Promise.resolve({
            id,
            title: dto.title ?? "",
            completed: dto.completed ?? false,
          });
        }

        @Delete(":id", {
          summary: "Delete a todo",
          status: HttpStatus.NO_CONTENT,
        })
        remove(@Param("id", ParseIntPipe) _id: number): Promise<void> {
          return Promise.resolve();
        }

        @Get("legacy-redirect", {
          summary: "Redirect to todos",
          redirect: { url: "/todos", statusCode: 301 },
        })
        legacyRedirect(): void {}

        @Get("internal-secret", { apiExclude: true })
        internalSecret(): { secret: boolean } {
          return { secret: true };
        }
      }

      @Controller("/hidden", { apiExclude: true })
      class HiddenController {
        @Get()
        index(): { ok: boolean } {
          return { ok: true };
        }
      }

      @Module({ controllers: [TodosController, HiddenController] })
      class InlineAppModule {}

      const app = await BunestFactory.create(InlineAppModule, { logger: false });
      try {
        return SwaggerModule.createDocument(app, createCanonicalConfig());
      } finally {
        await app.close();
      }
    };

    const buildStackedDoc = async () => {
      @ApiTags("todos")
      @ApiBearerAuth()
      @Controller("/todos")
      class TodosController {
        @Get()
        @ApiOperation({ summary: "List all todos" })
        list(): Promise<TodoDto[]> {
          return Promise.resolve([]);
        }

        @Get("template")
        @ApiOperation({ summary: "Get default todo schema template" })
        getTemplate(): TodoDto {
          return { id: 0, title: "", completed: false };
        }

        @Get(":id")
        @ApiOperation({
          summary: "Get a todo by ID",
          description: "Returns a single todo record",
        })
        @ApiOkResponse({ description: "Todo found", type: TodoDto })
        @ApiNotFoundResponse({ description: "Todo not found" })
        getOne(@Param("id", ParseIntPipe) id: number): Promise<TodoDto> {
          return Promise.resolve({ id, title: "Demo", completed: false });
        }

        @Post()
        @ApiOperation({ summary: "Create a new todo" })
        @Header("X-Resource", "todo")
        create(@Body() dto: TodoDto): Promise<TodoDto> {
          return Promise.resolve(dto);
        }

        @Patch(":id")
        @ApiOperation({
          summary: "Update a todo",
          operationId: "patchTodoById",
          deprecated: true,
        })
        update(
          @Param("id", ParseIntPipe) id: number,
          @Body() dto: UpdateTodoDto,
        ): Promise<TodoDto> {
          return Promise.resolve({
            id,
            title: dto.title ?? "",
            completed: dto.completed ?? false,
          });
        }

        @Delete(":id")
        @HttpCode(HttpStatus.NO_CONTENT)
        @ApiOperation({ summary: "Delete a todo" })
        remove(@Param("id", ParseIntPipe) _id: number): Promise<void> {
          return Promise.resolve();
        }

        @Get("legacy-redirect")
        @ApiOperation({ summary: "Redirect to todos" })
        @Redirect("/todos", 301)
        legacyRedirect(): void {}

        @Get("internal-secret")
        @ApiExcludeEndpoint()
        internalSecret(): { secret: boolean } {
          return { secret: true };
        }
      }

      @ApiExcludeController()
      @Controller("/hidden")
      class HiddenController {
        @Get()
        index(): { ok: boolean } {
          return { ok: true };
        }
      }

      @Module({ controllers: [TodosController, HiddenController] })
      class StackedAppModule {}

      const app = await BunestFactory.create(StackedAppModule, {
        logger: false,
      });
      try {
        return SwaggerModule.createDocument(app, createCanonicalConfig());
      } finally {
        await app.close();
      }
    };

    const [inlineDoc, stackedDoc] = await Promise.all([
      buildInlineDoc(),
      buildStackedDoc(),
    ]);

    expect(inlineDoc).toEqual(stackedDoc);
    expect(inlineDoc.paths["/hidden"]).toBeUndefined();
    expect(inlineDoc.paths["/todos/internal-secret"]).toBeUndefined();
    expect(inlineDoc.paths["/todos"]?.get?.tags).toEqual(["todos"]);
    expect(inlineDoc.paths["/todos"]?.get?.summary).toBe("List all todos");
    expect(inlineDoc.paths["/todos"]?.get?.security).toEqual([{ bearer: [] }]);
    expect(inlineDoc.paths["/todos/{id}"]?.delete?.responses["204"]).toEqual({
      description: "No Content",
    });
    expect(inlineDoc.paths["/todos/{id}"]?.get?.responses["404"]).toEqual({
      description: "Todo not found",
    });
    expect(
      inlineDoc.paths["/todos/{id}"]?.get?.responses["200"]?.content?.[
        "application/json"
      ]?.schema,
    ).toEqual({ $ref: "#/components/schemas/TodoDto" });
  });

  test("handles rich security, tags, responses, versioning, @Sse, and @RequestMapping inline options", async () => {
    @Controller("/items", {
      tag: "items",
      tags: ["items", "catalog"],
      security: ["api-key", { oauth2: ["items:read"] }],
    })
    class RichItemsController {
      @Get({
        summary: "List items",
        tag: "listing",
        bearerAuth: "custom-jwt",
        responses: {
          200: { description: "Item list", type: TodoDto, isArray: true },
          default: "Unexpected error",
        },
      })
      list() {
        return [];
      }

      @Get("v2-only", {
        summary: "V2 endpoint",
        version: "2",
        bearerAuth: false,
      })
      v2Only() {
        return { v: 2 };
      }

      @Sse("stream", {
        summary: "Stream item updates",
        tag: "realtime",
      })
      stream() {
        return (async function* () {
          yield { data: "ping" };
        })();
      }

      @RequestMapping("custom", {
        method: RequestMethod.POST,
        summary: "Custom request mapping",
        status: HttpStatus.ACCEPTED,
      })
      customMapping() {
        return { accepted: true };
      }
    }

    @Module({ controllers: [RichItemsController] })
    class RichAppModule {}

    const app = await BunestFactory.create(RichAppModule, { logger: false });
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: "1",
    });
    try {
      expect(SwaggerModule.discoverApiVersions(app)).toEqual(["1", "2"]);

      const doc = SwaggerModule.createDocument(app, createCanonicalConfig());

      const listOp = doc.paths["/v1/items"]?.get;
      expect(listOp?.tags).toEqual(["items", "catalog", "listing"]);
      expect(listOp?.security).toEqual([
        { "api-key": [] },
        { oauth2: ["items:read"] },
        { "custom-jwt": [] },
      ]);
      expect(
        listOp?.responses["200"]?.content?.["application/json"]?.schema,
      ).toEqual({
        type: "array",
        items: { $ref: "#/components/schemas/TodoDto" },
      });
      expect(listOp?.responses["default"]).toEqual({
        description: "Unexpected error",
      });

      const v2Op = doc.paths["/v2/items/v2-only"]?.get;
      expect(v2Op?.summary).toBe("V2 endpoint");
      expect(v2Op?.security).toEqual([
        { "api-key": [] },
        { oauth2: ["items:read"] },
      ]);

      const sseOp = doc.paths["/v1/items/stream"]?.get;
      expect(sseOp?.summary).toBe("Stream item updates");
      expect(sseOp?.tags).toEqual(["items", "catalog", "realtime"]);
      expect(sseOp?.responses["200"]?.content?.["text/event-stream"]).toBeDefined();

      const customOp = doc.paths["/v1/items/custom"]?.post;
      expect(customOp?.summary).toBe("Custom request mapping");
      expect(customOp?.responses["202"]).toEqual({ description: "Accepted" });
    } finally {
      await app.close();
    }
  });

  test("handles decorator stacking order edge cases cleanly across @ApiOperation, @HttpCode, @ApiTags, @ApiResponse, @ApiSecurity, @ApiExclude*, and stacked routes", async () => {
    @ApiExcludeController(false)
    @Controller("/re-included-above", { apiExclude: true, tag: "ctrl-above" })
    class ReIncludedAboveController {
      @Get({ summary: "Included above" })
      ok() {
        return { ok: true };
      }
    }

    @Controller("/re-included-below", { apiExclude: true, tag: "ctrl-below" })
    @ApiExcludeController(false)
    class ReIncludedBelowController {
      @Get({ summary: "Included below" })
      ok() {
        return { ok: true };
      }
    }

    @ApiTags("explicit-top")
    @ApiSecurity("api-key")
    @Controller("/edge", { tag: "inline-tag", bearerAuth: true })
    class EdgeStackingController {
      // @ApiOperation({ description }) ABOVE @Get({ summary }) -> BOTH preserved
      @ApiOperation({ description: "detailed" })
      @Get("merge-above", { summary: "short" })
      mergeAbove() {
        return {};
      }

      // @Get({ summary }) ABOVE @ApiOperation({ description }) -> BOTH preserved
      @Get("merge-below", { summary: "short" })
      @ApiOperation({ description: "detailed" })
      mergeBelow() {
        return {};
      }

      // @Get({ summary, description }) ABOVE @ApiOperation({ summary }) -> explicit @ApiOperation wins without losing description
      @Get("override-below", {
        summary: "from Get",
        description: "from Get desc",
      })
      @ApiOperation({ summary: "from ApiOp" })
      overrideBelow() {
        return {};
      }

      // @ApiOperation({ summary }) ABOVE @Get({ summary, description }) -> explicit @ApiOperation wins without losing description
      @ApiOperation({ summary: "from ApiOp" })
      @Get("override-above", {
        summary: "from Get",
        description: "from Get desc",
      })
      overrideAbove() {
        return {};
      }

      // @HttpCode(202) stacked ABOVE @Post({ status: 201 }) -> 202
      @HttpCode(202)
      @Post("code-above", { status: 201, summary: "Code above" })
      codeAbove() {
        return {};
      }

      // @Post({ status: 201 }) stacked ABOVE @HttpCode(202) -> 202
      @Post("code-below", { status: 201, summary: "Code below" })
      @HttpCode(202)
      codeBelow() {
        return {};
      }

      // @ApiExcludeEndpoint(false) overrides inline apiExclude: true in both orders
      @ApiExcludeEndpoint(false)
      @Get("shown-above", { apiExclude: true, summary: "Shown above" })
      shownAbove() {
        return {};
      }

      @Get("shown-below", { apiExclude: true, summary: "Shown below" })
      @ApiExcludeEndpoint(false)
      shownBelow() {
        return {};
      }

      // Stacked @ApiResponse + inline responses in both orders
      @ApiResponse({ status: 400, description: "Bad input" })
      @Get("resp-above", { responses: { 404: "Not found" } })
      respAbove() {
        return {};
      }

      @Get("resp-below", { responses: { 404: "Not found" } })
      @ApiResponse({ status: 400, description: "Bad input" })
      respBelow() {
        return {};
      }

      // Multiple stacked route decorators on one method
      @Get("v1", { summary: "Dual route" })
      @Get("v2", { description: "Dual route desc" })
      dualRoute() {
        return {};
      }
    }

    @Module({
      controllers: [
        ReIncludedAboveController,
        ReIncludedBelowController,
        EdgeStackingController,
      ],
    })
    class EdgeAppModule {}

    const app = await BunestFactory.create(EdgeAppModule, { logger: false });
    try {
      const doc = SwaggerModule.createDocument(app, createCanonicalConfig());

      expect(doc.paths["/re-included-above"]?.get?.summary).toBe(
        "Included above",
      );
      expect(doc.paths["/re-included-below"]?.get?.summary).toBe(
        "Included below",
      );

      // Tags & security merged from controller stacked + inline
      expect(doc.paths["/edge/merge-above"]?.get?.tags).toEqual([
        "explicit-top",
        "inline-tag",
      ]);
      expect(doc.paths["/edge/merge-above"]?.get?.security).toEqual([
        { bearer: [] },
        { "api-key": [] },
      ]);

      // @ApiOperation + @Get merge in both orders
      expect(doc.paths["/edge/merge-above"]?.get?.summary).toBe("short");
      expect(doc.paths["/edge/merge-above"]?.get?.description).toBe("detailed");

      expect(doc.paths["/edge/merge-below"]?.get?.summary).toBe("short");
      expect(doc.paths["/edge/merge-below"]?.get?.description).toBe("detailed");

      // Explicit @ApiOperation overrides overlapping field without losing non-overlapping fields
      expect(doc.paths["/edge/override-below"]?.get?.summary).toBe("from ApiOp");
      expect(doc.paths["/edge/override-below"]?.get?.description).toBe(
        "from Get desc",
      );

      expect(doc.paths["/edge/override-above"]?.get?.summary).toBe("from ApiOp");
      expect(doc.paths["/edge/override-above"]?.get?.description).toBe(
        "from Get desc",
      );

      // @HttpCode wins over inline status in both orders
      expect(doc.paths["/edge/code-above"]?.post?.responses["202"]).toEqual({
        description: "Accepted",
      });
      expect(doc.paths["/edge/code-below"]?.post?.responses["202"]).toEqual({
        description: "Accepted",
      });

      // @ApiExcludeEndpoint(false) wins over inline apiExclude: true in both orders
      expect(doc.paths["/edge/shown-above"]?.get?.summary).toBe("Shown above");
      expect(doc.paths["/edge/shown-below"]?.get?.summary).toBe("Shown below");

      // @ApiResponse + inline responses merged in both orders
      expect(doc.paths["/edge/resp-above"]?.get?.responses["400"]).toEqual({
        description: "Bad input",
      });
      expect(doc.paths["/edge/resp-above"]?.get?.responses["404"]).toEqual({
        description: "Not found",
      });
      expect(doc.paths["/edge/resp-below"]?.get?.responses["400"]).toEqual({
        description: "Bad input",
      });
      expect(doc.paths["/edge/resp-below"]?.get?.responses["404"]).toEqual({
        description: "Not found",
      });

      // Multiple stacked route decorators on one method
      expect(doc.paths["/edge/v1"]?.get?.summary).toBe("Dual route");
      expect(doc.paths["/edge/v1"]?.get?.description).toBe("Dual route desc");
      expect(doc.paths["/edge/v2"]?.get?.summary).toBe("Dual route");
      expect(doc.paths["/edge/v2"]?.get?.description).toBe("Dual route desc");
    } finally {
      await app.close();
    }
  });
});
