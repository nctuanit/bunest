import { describe, expect, it } from "bun:test";
import {
  All,
  Body,
  BunestFactory,
  Catch,
  Controller,
  Copy,
  Delete,
  ForbiddenException,
  Get,
  Head,
  Header,
  HttpCode,
  HttpStatus,
  Lock,
  METADATA_KEYS,
  MetadataRegistry,
  Mkcol,
  Module,
  Move,
  Options,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Propfind,
  Proppatch,
  Put,
  QueryMethod,
  Redirect,
  Render,
  RequestMapping,
  RequestMethod,
  Scope,
  Search,
  Sse,
  Unlock,
  UseFilters,
  UseGuards,
  UseInterceptors,
  UsePipes,
  Version,
  VersioningType,
  type ArgumentsHost,
  type BunestInterceptor,
  type CallHandler,
  type CanActivate,
  type ControllerOptions,
  type ExceptionFilter,
  type ExecutionContext,
  type PipeTransform,
  type RouteDecoratorOptions,
  type SseRouteOptions,
} from "../../src";

const SWAGGER_API_TAGS_KEY = Symbol.for("bunest:swagger:api_tags");
const SWAGGER_API_OPERATION_KEY = Symbol.for("bunest:swagger:api_operation");
const SWAGGER_API_RESPONSES_KEY = Symbol.for("bunest:swagger:api_responses");
const SWAGGER_API_SECURITY_KEY = Symbol.for("bunest:swagger:api_security");
const SWAGGER_API_EXCLUDE_CONTROLLER_KEY = Symbol.for(
  "bunest:swagger:api_exclude_controller",
);
const SWAGGER_API_EXCLUDE_ENDPOINT_KEY = Symbol.for(
  "bunest:swagger:api_exclude_endpoint",
);

class AllowGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

class SecondaryGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

class HeaderAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    return req.headers.get("x-auth") === "secret";
  }
}

class TrimUpperPipe implements PipeTransform<unknown, unknown> {
  transform(value: unknown): unknown {
    if (typeof value === "string") {
      return value.trim().toUpperCase();
    }
    if (value && typeof value === "object" && "title" in value) {
      const rec = value as Record<string, unknown>;
      return {
        ...rec,
        title:
          typeof rec.title === "string"
            ? rec.title.trim().toUpperCase()
            : rec.title,
      };
    }
    return value;
  }
}

class PassThroughPipe implements PipeTransform {
  transform(value: unknown): unknown {
    return value;
  }
}

class WrapEnvelopeInterceptor implements BunestInterceptor {
  async intercept(_ctx: ExecutionContext, next: CallHandler): Promise<unknown> {
    const data = await next.handle();
    return { wrapped: true, data };
  }
}

class NoopInterceptor implements BunestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Promise<unknown> {
    return next.handle();
  }
}

class CustomDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomDomainError";
  }
}

@Catch(CustomDomainError)
class CustomDomainFilter implements ExceptionFilter<CustomDomainError> {
  catch(exception: CustomDomainError, host: ArgumentsHost): unknown {
    const res = host.switchToHttp().getResponse();
    res.status(HttpStatus.UNPROCESSABLE_ENTITY);
    return { handledBy: "CustomDomainFilter", reason: exception.message };
  }
}

@Catch(ForbiddenException)
class ForbiddenJsonFilter implements ExceptionFilter<ForbiddenException> {
  catch(_exception: ForbiddenException, host: ArgumentsHost): unknown {
    const res = host.switchToHttp().getResponse();
    res.status(HttpStatus.FORBIDDEN);
    return { handledBy: "ForbiddenJsonFilter" };
  }
}

describe("Unified @Controller() & HTTP Route Decorator Options", () => {
  it("supports all @Controller() overloads and populates precompiled descriptors immediately", () => {
    @Controller()
    class DefaultCtrl {}

    @Controller("/single")
    class SinglePrefixCtrl {}

    @Controller(["/v1/multi", "/v2/multi"])
    class MultiPrefixCtrl {}

    const fullOpts: ControllerOptions = {
      path: "/full",
      host: "api.example.com",
      scope: Scope.REQUEST,
      version: ["1", "1", "2"],
      durable: true,
      tag: "full",
      tags: ["full", "extra"],
      apiExclude: true,
      bearerAuth: true,
      security: ["api-key", { oauth2: ["read:items"] }],
      guards: [AllowGuard],
      pipes: [PassThroughPipe],
      interceptors: [NoopInterceptor],
      filters: [CustomDomainFilter],
    };

    @Controller(fullOpts)
    class OptionsOnlyCtrl {}

    @Controller("/inline", {
      tag: "todos",
      tags: ["todos", "tasks"],
      bearerAuth: "jwt",
      guards: [AllowGuard, SecondaryGuard],
      pipes: [TrimUpperPipe],
      interceptors: [WrapEnvelopeInterceptor],
      filters: [CustomDomainFilter],
      version: "2",
    })
    class PrefixAndOptionsCtrl {}

    @Controller(["/a", "/b"], { tag: "multi-opt", apiExclude: false })
    class MultiPrefixWithOptionsCtrl {}

    expect(MetadataRegistry.get(METADATA_KEYS.CONTROLLER, DefaultCtrl)).toEqual(
      { path: "/" },
    );
    expect(
      MetadataRegistry.get(METADATA_KEYS.CONTROLLER, SinglePrefixCtrl),
    ).toEqual({ path: "/single" });
    expect(
      MetadataRegistry.get(METADATA_KEYS.CONTROLLER, MultiPrefixCtrl),
    ).toEqual({ path: ["/v1/multi", "/v2/multi"] });
    expect(
      MetadataRegistry.get(METADATA_KEYS.CONTROLLER, MultiPrefixWithOptionsCtrl),
    ).toEqual({ path: ["/a", "/b"] });

    // Full options metadata
    expect(
      MetadataRegistry.get(METADATA_KEYS.CONTROLLER, OptionsOnlyCtrl),
    ).toEqual({
      path: "/full",
      host: "api.example.com",
      scope: Scope.REQUEST,
      version: ["1", "2"],
      durable: true,
    });
    expect(
      MetadataRegistry.getOwn(SWAGGER_API_TAGS_KEY, OptionsOnlyCtrl),
    ).toEqual(["full", "extra"]);
    expect(
      MetadataRegistry.getOwn(
        SWAGGER_API_EXCLUDE_CONTROLLER_KEY,
        OptionsOnlyCtrl,
      ),
    ).toBe(true);
    expect(
      MetadataRegistry.getOwn(SWAGGER_API_SECURITY_KEY, OptionsOnlyCtrl),
    ).toEqual([{ bearer: [] }, { "api-key": [] }, { oauth2: ["read:items"] }]);

    // Precompiled controller descriptor MUST already capture inline enhancers & version
    const precompiled =
      MetadataRegistry.getPrecompiledController(PrefixAndOptionsCtrl);
    expect(precompiled).toBeDefined();
    expect(precompiled?.paths).toEqual(["/inline"]);
    expect(precompiled?.controllerVersion).toBe("2");
    expect(precompiled?.controllerGuards).toEqual([AllowGuard, SecondaryGuard]);
    expect(precompiled?.controllerPipes).toEqual([TrimUpperPipe]);
    expect(precompiled?.controllerInterceptors).toEqual([
      WrapEnvelopeInterceptor,
    ]);
    expect(precompiled?.controllerFilters).toEqual([CustomDomainFilter]);
    expect(
      MetadataRegistry.getOwn(SWAGGER_API_TAGS_KEY, PrefixAndOptionsCtrl),
    ).toEqual(["todos", "tasks"]);
    expect(
      MetadataRegistry.getOwn(SWAGGER_API_SECURITY_KEY, PrefixAndOptionsCtrl),
    ).toEqual([{ jwt: [] }]);
    expect(
      MetadataRegistry.getOwn(
        SWAGGER_API_EXCLUDE_CONTROLLER_KEY,
        MultiPrefixWithOptionsCtrl,
      ),
    ).toBe(false);
  });

  it("validates inline enhancer items eagerly with actionable error messages", () => {
    expect(() =>
      Controller("/bad", { guards: [{} as unknown as CanActivate] }),
    ).toThrow(/Invalid item passed to @Controller\(\{ guards \}\)/);

    expect(() =>
      Get("bad", { pipes: ["not-a-pipe" as unknown as PipeTransform] }),
    ).toThrow(/Invalid item passed to @Get\(\{ pipes \}\)/);

    expect(() =>
      Post({ interceptors: [123 as unknown as BunestInterceptor] }),
    ).toThrow(/Invalid item passed to @Post\(\{ interceptors \}\)/);

    expect(() =>
      Delete(":id", { filters: [{} as unknown as ExceptionFilter] }),
    ).toThrow(/Invalid item passed to @Delete\(\{ filters \}\)/);

    expect(() =>
      Sse("events", { guards: [null as unknown as CanActivate] }),
    ).toThrow(/Invalid item passed to @Sse\(\{ guards \}\)/);

    expect(() =>
      RequestMapping("rm", { pipes: [{} as unknown as PipeTransform] }),
    ).toThrow(/Invalid item passed to @RequestMapping\(\{ pipes \}\)/);
  });

  it("supports all 4 overloads across every HTTP verb decorator, @Sse, and @RequestMapping", () => {
    const sharedRouteOpts: RouteDecoratorOptions = {
      path: "opts-path",
      summary: "Options-only summary",
      status: HttpStatus.ACCEPTED,
    };
    const sseOpts: SseRouteOptions = {
      path: "sse-opts",
      summary: "SSE options-only",
      idleTimeoutSeconds: 45,
      guards: [AllowGuard],
    };

    @Controller("/verbs")
    class AllVerbsController {
      @Get({ summary: "List all" })
      getDefault() {}

      @Get("by-path", { summary: "Get by path", description: "Detailed" })
      getPathOpts() {}

      @Get(["a", "b"], { tag: "multi" })
      getMultiPath() {}

      @Post(sharedRouteOpts)
      postOptsOnly() {}

      @Put(":id", { summary: "Replace", status: 200 })
      putOne() {}

      @Patch(":id", { summary: "Patch", deprecated: true })
      patchOne() {}

      @Delete(":id", { summary: "Remove", status: HttpStatus.NO_CONTENT })
      deleteOne() {}

      @Options({ summary: "Options" })
      optionsRoute() {}

      @Head("ping", { summary: "Head ping" })
      headRoute() {}

      @All("any", { summary: "Catch all" })
      allRoute() {}

      @Search("query", { summary: "Search" })
      searchRoute() {}

      @Propfind("dav", { summary: "Propfind" })
      propfindRoute() {}

      @Proppatch("dav", { summary: "Proppatch" })
      proppatchRoute() {}

      @Mkcol("dav", { summary: "Mkcol" })
      mkcolRoute() {}

      @Copy("dav", { summary: "Copy" })
      copyRoute() {}

      @Move("dav", { summary: "Move" })
      moveRoute() {}

      @Lock("dav", { summary: "Lock" })
      lockRoute() {}

      @Unlock("dav", { summary: "Unlock" })
      unlockRoute() {}

      @QueryMethod("q", { summary: "HTTP QUERY" })
      queryMethodRoute() {}

      @Sse(sseOpts)
      sseOptionsOnly() {}

      @Sse("events", {
        method: RequestMethod.POST,
        maxPendingDataLength: 2048,
        summary: "POST SSE stream",
        headers: { "X-Sse": "yes" },
      })
      ssePathAndOptions() {}

      @RequestMapping()
      rmDefault() {}

      @RequestMapping("rm-path")
      rmPathOnly() {}

      @RequestMapping({
        path: "rm-opts",
        method: RequestMethod.PUT,
        summary: "RM opts",
        status: 202,
      })
      rmOptsOnly() {}

      @RequestMapping("rm-both", {
        method: RequestMethod.PATCH,
        summary: "RM both",
        headers: { "X-Rm": "1" },
      })
      rmPathAndOpts() {}
    }

    const routes = MetadataRegistry.getControllerRoutes(AllVerbsController);
    const byKey = new Map(routes.map((r) => [String(r.handlerKey), r]));

    expect(byKey.get("getDefault")).toEqual({
      method: "GET",
      path: "",
      handlerKey: "getDefault",
    });
    expect(byKey.get("getPathOpts")).toEqual({
      method: "GET",
      path: "by-path",
      handlerKey: "getPathOpts",
    });
    expect(byKey.get("getMultiPath")).toEqual({
      method: "GET",
      path: ["a", "b"],
      handlerKey: "getMultiPath",
    });
    expect(byKey.get("postOptsOnly")).toEqual({
      method: "POST",
      path: "opts-path",
      handlerKey: "postOptsOnly",
    });
    expect(byKey.get("putOne")?.method).toBe("PUT");
    expect(byKey.get("patchOne")?.method).toBe("PATCH");
    expect(byKey.get("deleteOne")?.method).toBe("DELETE");
    expect(byKey.get("optionsRoute")?.method).toBe("OPTIONS");
    expect(byKey.get("headRoute")?.method).toBe("HEAD");
    expect(byKey.get("allRoute")?.method).toBe("ALL");
    expect(byKey.get("searchRoute")?.method).toBe("SEARCH");
    expect(byKey.get("propfindRoute")?.method).toBe("PROPFIND");
    expect(byKey.get("proppatchRoute")?.method).toBe("PROPPATCH");
    expect(byKey.get("mkcolRoute")?.method).toBe("MKCOL");
    expect(byKey.get("copyRoute")?.method).toBe("COPY");
    expect(byKey.get("moveRoute")?.method).toBe("MOVE");
    expect(byKey.get("lockRoute")?.method).toBe("LOCK");
    expect(byKey.get("unlockRoute")?.method).toBe("UNLOCK");
    expect(byKey.get("queryMethodRoute")?.method).toBe("QUERY");

    // SSE keeps sseOptions clean (transport fields only) while applying route options
    expect(byKey.get("sseOptionsOnly")).toEqual({
      method: "GET",
      path: "sse-opts",
      handlerKey: "sseOptionsOnly",
      isSse: true,
      sseOptions: { idleTimeoutSeconds: 45 },
    });
    expect(
      MetadataRegistry.getOwn(
        METADATA_KEYS.SSE_OPTIONS,
        AllVerbsController.prototype.sseOptionsOnly,
      ),
    ).toEqual({ idleTimeoutSeconds: 45 });
    expect(
      MetadataRegistry.getOwn(
        METADATA_KEYS.GUARDS,
        AllVerbsController.prototype.sseOptionsOnly,
      ),
    ).toEqual([AllowGuard]);
    expect(
      MetadataRegistry.getOwn(
        SWAGGER_API_OPERATION_KEY,
        AllVerbsController.prototype.sseOptionsOnly,
      ),
    ).toEqual({ summary: "SSE options-only" });

    expect(byKey.get("ssePathAndOptions")).toEqual({
      method: "POST",
      path: "events",
      handlerKey: "ssePathAndOptions",
      isSse: true,
      sseOptions: { method: RequestMethod.POST, maxPendingDataLength: 2048 },
    });
    expect(
      MetadataRegistry.getHeaders(AllVerbsController.prototype.ssePathAndOptions),
    ).toEqual([{ name: "X-Sse", value: "yes" }]);

    // RequestMapping overloads
    expect(byKey.get("rmDefault")).toEqual({
      method: "GET",
      path: "/",
      handlerKey: "rmDefault",
    });
    expect(byKey.get("rmPathOnly")).toEqual({
      method: "GET",
      path: "rm-path",
      handlerKey: "rmPathOnly",
    });
    expect(byKey.get("rmOptsOnly")).toEqual({
      method: "PUT",
      path: "rm-opts",
      handlerKey: "rmOptsOnly",
    });
    expect(
      MetadataRegistry.getOwn(
        METADATA_KEYS.HTTP_CODE,
        AllVerbsController.prototype.rmOptsOnly,
      ),
    ).toBe(202);
    expect(byKey.get("rmPathAndOpts")).toEqual({
      method: "PATCH",
      path: "rm-both",
      handlerKey: "rmPathAndOpts",
    });
    expect(
      MetadataRegistry.getHeaders(AllVerbsController.prototype.rmPathAndOpts),
    ).toEqual([{ name: "X-Rm", value: "1" }]);
  });

  it("handles precedence, stacking order, and multiple route decorators predictably", () => {
    @UseGuards(AllowGuard)
    @Controller("/stack-a", { guards: [SecondaryGuard], version: "1" })
    class StackedAboveController {}

    @Controller("/stack-b", { guards: [AllowGuard], version: "1" })
    @UseGuards(SecondaryGuard)
    @Version("2")
    class StackedBelowController {}

    @Version("3")
    @Controller("/stack-c", { version: "1" })
    class VersionAboveController {}

    expect(
      MetadataRegistry.getPrecompiledController(StackedAboveController)
        ?.controllerGuards,
    ).toEqual([AllowGuard, SecondaryGuard]);
    expect(
      MetadataRegistry.getPrecompiledController(StackedBelowController)
        ?.controllerGuards,
    ).toEqual([AllowGuard, SecondaryGuard]);
    expect(
      MetadataRegistry.getPrecompiledController(StackedBelowController)
        ?.controllerVersion,
    ).toBe("2");
    expect(
      MetadataRegistry.getPrecompiledController(VersionAboveController)
        ?.controllerVersion,
    ).toBe("3");

    @Controller("/precedence")
    class PrecedenceController {
      @HttpCode(202)
      @Post("code-above", { status: 201 })
      codeAbove() {}

      @Post("code-below", { status: 201 })
      @HttpCode(202)
      codeBelow() {}

      @Post("both-inline", { status: 201, httpCode: 202 })
      bothInline() {}

      @Redirect("/explicit", 301)
      @Get("redir-above", { redirect: "/inline" })
      redirAbove() {}

      @Get("redir-below", { redirect: "/inline" })
      @Redirect("/explicit", 301)
      redirBelow() {}

      @Render("explicit-tpl")
      @Get("render-above", { render: "inline-tpl" })
      renderAbove() {}

      @Get("render-below", { render: "inline-tpl" })
      @Render("explicit-tpl")
      renderBelow() {}

      @Version("2")
      @Get("ver-above", { version: "1" })
      verAbove() {}

      @Get("ver-below", { version: "1" })
      @Version("2")
      verBelow() {}

      @Header("X-First", "1")
      @Get("headers-above", { headers: { "X-Second": "2", "X-Third": "3" } })
      headersAbove() {}

      @Get("headers-below", { headers: { "X-First": "1", "X-Second": "2" } })
      @Header("X-Third", "3")
      headersBelow() {}

      @UseGuards(AllowGuard)
      @Get("guards-above", { guards: [SecondaryGuard] })
      guardsAbove() {}

      @Get("guards-below", { guards: [AllowGuard] })
      @UseGuards(SecondaryGuard)
      guardsBelow() {}

      @Get("v1", { summary: "V1 summary" })
      @Get("v2", { description: "V2 desc", responses: { 404: "Missing" } })
      stackedMultiRoute() {}
    }

    const proto = PrecedenceController.prototype;
    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.HTTP_CODE, proto.codeAbove),
    ).toBe(202);
    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.HTTP_CODE, proto.codeBelow),
    ).toBe(202);
    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.HTTP_CODE, proto.bothInline),
    ).toBe(202);

    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.REDIRECT, proto.redirAbove),
    ).toEqual({ url: "/explicit", statusCode: 301 });
    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.REDIRECT, proto.redirBelow),
    ).toEqual({ url: "/explicit", statusCode: 301 });

    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.RENDER, proto.renderAbove),
    ).toBe("explicit-tpl");
    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.RENDER, proto.renderBelow),
    ).toBe("explicit-tpl");

    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.VERSION, proto.verAbove),
    ).toBe("2");
    expect(
      MetadataRegistry.getOwn(METADATA_KEYS.VERSION, proto.verBelow),
    ).toBe("2");

    expect(MetadataRegistry.getHeaders(proto.headersAbove)).toEqual([
      { name: "X-First", value: "1" },
      { name: "X-Second", value: "2" },
      { name: "X-Third", value: "3" },
    ]);
    expect(MetadataRegistry.getHeaders(proto.headersBelow)).toEqual([
      { name: "X-First", value: "1" },
      { name: "X-Second", value: "2" },
      { name: "X-Third", value: "3" },
    ]);

    expect(MetadataRegistry.getOwn(METADATA_KEYS.GUARDS, proto.guardsAbove)).toEqual(
      [AllowGuard, SecondaryGuard],
    );
    expect(MetadataRegistry.getOwn(METADATA_KEYS.GUARDS, proto.guardsBelow)).toEqual(
      [AllowGuard, SecondaryGuard],
    );

    const multiRoutes = MetadataRegistry.getControllerRoutes(
      PrecedenceController,
    ).filter((r) => r.handlerKey === "stackedMultiRoute");
    expect(multiRoutes.map((r) => r.path)).toEqual(["v1", "v2"]);
    expect(
      MetadataRegistry.getOwn(SWAGGER_API_OPERATION_KEY, proto.stackedMultiRoute),
    ).toEqual({ summary: "V1 summary", description: "V2 desc" });
    expect(
      MetadataRegistry.getOwn(SWAGGER_API_RESPONSES_KEY, proto.stackedMultiRoute),
    ).toEqual([{ status: 404, description: "Missing" }]);
    expect(
      MetadataRegistry.getOwn(
        SWAGGER_API_EXCLUDE_ENDPOINT_KEY,
        proto.stackedMultiRoute,
      ),
    ).toBeUndefined();
  });

  it("preserves inheritance safety (copy-on-write) across controller subclasses", () => {
    @Controller("/base", {
      tag: "base",
      guards: [AllowGuard],
      pipes: [PassThroughPipe],
    })
    class BaseController {
      @Get("shared", {
        summary: "Shared base",
        headers: { "X-Base": "1" },
        guards: [AllowGuard],
      })
      shared() {
        return { from: "base" };
      }

      @Get("override-me", { summary: "Base version", status: 200 })
      overridable() {
        return { from: "base" };
      }
    }

    @Controller("/child", {
      tag: "child",
      guards: [SecondaryGuard],
    })
    class ChildController extends BaseController {
      @Get("override-me", { summary: "Child version", status: 202 })
      override overridable() {
        return { from: "child" };
      }
    }

    const baseDesc = MetadataRegistry.getPrecompiledController(BaseController)!;
    const childDesc = MetadataRegistry.getPrecompiledController(ChildController)!;

    expect(baseDesc.controllerGuards).toEqual([AllowGuard]);
    expect(childDesc.controllerGuards).toEqual([AllowGuard, SecondaryGuard]);
    expect(childDesc.controllerPipes).toEqual([PassThroughPipe]);

    expect(
      MetadataRegistry.getMergedClassArray(SWAGGER_API_TAGS_KEY, BaseController),
    ).toEqual(["base"]);
    expect(
      MetadataRegistry.getMergedClassArray(
        SWAGGER_API_TAGS_KEY,
        ChildController,
      ),
    ).toEqual(["base", "child"]);

    expect(
      MetadataRegistry.getOwn(
        SWAGGER_API_OPERATION_KEY,
        BaseController.prototype.overridable,
      ),
    ).toEqual({ summary: "Base version" });
    expect(
      MetadataRegistry.getOwn(
        SWAGGER_API_OPERATION_KEY,
        ChildController.prototype.overridable,
      ),
    ).toEqual({ summary: "Child version" });
    expect(
      MetadataRegistry.getOwn(
        METADATA_KEYS.HTTP_CODE,
        BaseController.prototype.overridable,
      ),
    ).toBe(200);
    expect(
      MetadataRegistry.getOwn(
        METADATA_KEYS.HTTP_CODE,
        ChildController.prototype.overridable,
      ),
    ).toBe(202);
  });

  it("executes inline status, headers, redirect, render, version, guards, pipes, interceptors, and filters at runtime", async () => {
    @Controller("/todos", {
      tag: "todos",
      filters: [ForbiddenJsonFilter],
    })
    class TodosRuntimeController {
      @Get({
        summary: "List todos",
        headers: { "X-Controller": "todos", "Cache-Control": "no-store" },
        interceptors: [WrapEnvelopeInterceptor],
      })
      list() {
        return [{ id: 1, title: "Write tests" }];
      }

      @Post({
        summary: "Create todo",
        status: HttpStatus.CREATED,
        pipes: [TrimUpperPipe],
      })
      create(@Body() body: { title: string }) {
        return { created: true, title: body.title };
      }

      @Delete(":id", {
        summary: "Delete todo",
        status: HttpStatus.NO_CONTENT,
      })
      remove(@Param("id", ParseIntPipe) _id: number): void {}

      @Get("protected", {
        guards: [HeaderAuthGuard],
      })
      protectedRoute() {
        return { secret: "ok" };
      }

      @Get("fail", {
        filters: [CustomDomainFilter],
      })
      failingRoute() {
        throw new CustomDomainError("bad state");
      }

      @Get("go-string", {
        redirect: "/todos",
      })
      redirectString() {}

      @Get("go-permanent", {
        redirect: { url: "/todos/v2", statusCode: 301 },
      })
      redirectObject() {}

      @Get("page", {
        render: "todos-index",
      })
      renderPage() {
        return { count: 3 };
      }

      @Get("meta/versioned", {
        version: "2",
      })
      versionedV2() {
        return { apiVersion: 2 };
      }

      @Post("accepted", {
        httpCode: HttpStatus.ACCEPTED,
      })
      accepted() {
        return { queued: true };
      }
    }

    @Module({ controllers: [TodosRuntimeController] })
    class RuntimeTestModule {}

    const app = await BunestFactory.create(RuntimeTestModule, { logger: false });
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: "1",
    });
    app.setViewEngine(
      (template: string, data: unknown) =>
        `<h1>${template}:${JSON.stringify(data)}</h1>`,
    );

    try {
      // Inline headers + interceptor
      const listRes = await app.inject({ method: "GET", url: "/v1/todos" });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.headers["x-controller"]).toBe("todos");
      expect(listRes.headers["cache-control"]).toBe("no-store");
      expect(listRes.json()).toEqual({
        wrapped: true,
        data: [{ id: 1, title: "Write tests" }],
      });

      // Inline pipes + status 201
      const createRes = await app.inject({
        method: "POST",
        url: "/v1/todos",
        payload: { title: "  ship it  " },
      });
      expect(createRes.statusCode).toBe(201);
      expect(createRes.json()).toEqual({ created: true, title: "SHIP IT" });

      // Inline status 204
      const delRes = await app.inject({
        method: "DELETE",
        url: "/v1/todos/42",
      });
      expect(delRes.statusCode).toBe(204);

      // Inline httpCode 202
      const accRes = await app.inject({
        method: "POST",
        url: "/v1/todos/accepted",
      });
      expect(accRes.statusCode).toBe(202);
      expect(accRes.json()).toEqual({ queued: true });

      // Inline guard denied -> caught by controller-level inline filter
      const deniedRes = await app.inject({
        method: "GET",
        url: "/v1/todos/protected",
      });
      expect(deniedRes.statusCode).toBe(403);
      expect(deniedRes.json()).toEqual({ handledBy: "ForbiddenJsonFilter" });

      // Inline guard allowed
      const allowedRes = await app.inject({
        method: "GET",
        url: "/v1/todos/protected",
        headers: { "x-auth": "secret" },
      });
      expect(allowedRes.statusCode).toBe(200);
      expect(allowedRes.json()).toEqual({ secret: "ok" });

      // Inline method-level exception filter
      const failRes = await app.inject({
        method: "GET",
        url: "/v1/todos/fail",
      });
      expect(failRes.statusCode).toBe(422);
      expect(failRes.json()).toEqual({
        handledBy: "CustomDomainFilter",
        reason: "bad state",
      });

      // Inline redirect (string & object)
      const redir1 = await app.inject({
        method: "GET",
        url: "/v1/todos/go-string",
      });
      expect(redir1.statusCode).toBe(302);
      expect(redir1.headers["location"]).toBe("/todos");

      const redir2 = await app.inject({
        method: "GET",
        url: "/v1/todos/go-permanent",
      });
      expect(redir2.statusCode).toBe(301);
      expect(redir2.headers["location"]).toBe("/todos/v2");

      // Inline render
      const pageRes = await app.inject({
        method: "GET",
        url: "/v1/todos/page",
      });
      expect(pageRes.statusCode).toBe(200);
      expect(pageRes.body).toBe('<h1>todos-index:{"count":3}</h1>');

      // Inline version
      const v2Res = await app.inject({
        method: "GET",
        url: "/v2/todos/meta/versioned",
      });
      expect(v2Res.statusCode).toBe(200);
      expect(v2Res.json()).toEqual({ apiVersion: 2 });

      const v1Missing = await app.inject({
        method: "GET",
        url: "/v1/todos/meta/versioned",
      });
      expect(v1Missing.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
