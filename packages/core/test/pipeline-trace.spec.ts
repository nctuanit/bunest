import { describe, expect, test } from "bun:test";
import {
  BadRequestException,
  Body,
  BunestFactory,
  Catch,
  Controller,
  Get,
  HttpException,
  Injectable,
  Module,
  Param,
  ParseIntPipe,
  Post,
  UseFilters,
  UseGuards,
  UseInterceptors,
  type ArgumentsHost,
  type BunestInterceptor,
  type CallHandler,
  type CanActivate,
  type DynamicModule,
  type ExceptionFilter,
  type ExecutionContext,
  type PipelineStageEvent,
} from "../src/index";

@Injectable()
class ApiKeyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    return ctx.switchToHttp().getRequest().headers.get("x-api-key") === "secret";
  }
}

@Injectable()
class WrapInterceptor implements BunestInterceptor {
  async intercept(
    _ctx: ExecutionContext,
    next: CallHandler,
  ): Promise<{ wrapped: boolean; data: unknown }> {
    const data = await next.handle();
    return { wrapped: true, data };
  }
}

@Catch(HttpException)
class CustomHttpFilter implements ExceptionFilter {
  catch(exception: HttpException, _host: ArgumentsHost): Response {
    return Response.json(
      {
        caughtBy: "CustomHttpFilter",
        statusCode: exception.getStatus(),
        message: exception.message,
      },
      { status: exception.getStatus() },
    );
  }
}

@Controller("/items")
class ItemsController {
  @Get(":id")
  @UseInterceptors(WrapInterceptor)
  getOne(@Param("id", ParseIntPipe) id: number) {
    return { id, doubled: id * 2 };
  }

  @Post()
  @UseGuards(ApiKeyGuard)
  @UseFilters(CustomHttpFilter)
  create(@Body() body: { name?: string }) {
    if (!body?.name) {
      throw new BadRequestException("name is required");
    }
    return { created: body.name };
  }

  @Get("v2/optional/:tag?")
  getOptional(@Param("tag") tag?: string) {
    return { tag: tag ?? "default" };
  }
}

class DynamicFeatureModule {
  static register(label: string): DynamicModule {
    return {
      module: DynamicFeatureModule,
      providers: [{ provide: "FEATURE_LABEL", useValue: label }],
      exports: ["FEATURE_LABEL"],
    };
  }
}

@Module({
  imports: [DynamicFeatureModule.register("trace-test")],
  controllers: [ItemsController],
  providers: [ApiKeyGuard, WrapInterceptor, CustomHttpFilter],
})
class TraceTestModule {}

describe("Opt-in 11-stage Pipeline Trace & Route Diagnostics", () => {
  test("captures full 11-stage trace on successful request with pipe transform & onion interceptor", async () => {
    const app = await BunestFactory.create(TraceTestModule, { logger: false });
    const events: PipelineStageEvent[] = [];
    app.getHttpAdapter().setPipelineTraceHook((ev) => {
      events.push(ev);
    });
    await app.init();

    const res = await app.fetch(new Request("http://localhost/items/21"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      wrapped: true,
      data: { id: 21, doubled: 42 },
    });

    const byNum = new Map(events.map((e) => [e.num, e]));
    expect(byNum.get("01")?.status).toBe("passed");
    expect(byNum.get("01")?.detail?.lane).toBe("native-zig");
    expect(byNum.get("02")?.status).toBe("passed");
    expect(byNum.get("05")?.status).toBe("skipped");
    expect(byNum.get("06")?.status).toBe("passed");
    expect(byNum.get("06")?.detail?.order).toEqual(["WrapInterceptor"]);
    expect(byNum.get("07")?.status).toBe("passed");
    expect(byNum.get("08")?.status).toBe("passed");
    expect(byNum.get("08")?.detail?.steps).toEqual([
      expect.objectContaining({
        pipe: "ParseIntPipe",
        before: "21",
        after: 21,
      }),
    ]);
    expect(byNum.get("09")?.status).toBe("passed");
    expect(byNum.get("10")?.status).toBe("passed");
    expect(byNum.get("10")?.detail?.order).toEqual(["WrapInterceptor"]);
    expect(byNum.get("11")?.status).toBe("passed");
    expect(byNum.has("EX")).toBe(false);

    await app.close();
  });

  test("captures Guard failure at Stage 05 and CustomHttpFilter at Stage EX", async () => {
    const app = await BunestFactory.create(TraceTestModule, { logger: false });
    const events: PipelineStageEvent[] = [];
    app.getHttpAdapter().setPipelineTraceHook((ev) => {
      events.push(ev);
    });
    await app.init();

    const res = await app.fetch(
      new Request("http://localhost/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "bun" }),
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { caughtBy: string; statusCode: number };
    expect(body.caughtBy).toBe("CustomHttpFilter");

    const byNum = new Map(events.map((e) => [e.num, e]));
    expect(byNum.get("05")?.status).toBe("failed");
    expect(byNum.get("05")?.detail?.blockedBy).toBe("ApiKeyGuard");
    expect(byNum.has("09")).toBe(false);
    expect(byNum.get("EX")?.status).toBe("passed");
    expect(byNum.get("EX")?.detail?.filter).toBe("CustomHttpFilter");

    await app.close();
  });

  test("reports Hybrid Router native-zig vs fallback-radix lanes in getCompiledRouteDiagnostics()", async () => {
    const app = await BunestFactory.create(TraceTestModule, { logger: false });
    await app.init();

    const diagnostics = app.getHttpAdapter().getCompiledRouteDiagnostics();
    const getOne = diagnostics.find((d) => d.fullPath === "/items/:id");
    const getOpt = diagnostics.find(
      (d) => d.fullPath === "/items/v2/optional/:tag?",
    );

    expect(getOne?.lane).toBe("native-zig");
    expect(getOne?.interceptors).toEqual(["WrapInterceptor"]);
    expect(getOne?.pipes).toContain("ParseIntPipe");

    expect(getOpt?.lane).toBe("fallback-radix");
    expect(getOpt?.fallbackReason).toContain("Optional or regex");

    await app.close();
  });

  test("captures 404 Route Match failure + DefaultExceptionFilter at EX", async () => {
    const app = await BunestFactory.create(TraceTestModule, { logger: false });
    const events: PipelineStageEvent[] = [];
    app.getHttpAdapter().setPipelineTraceHook((ev) => {
      events.push(ev);
    });
    await app.init();

    const res = await app.fetch(new Request("http://localhost/does-not-exist"));
    expect(res.status).toBe(404);

    const byNum = new Map(events.map((e) => [e.num, e]));
    expect(byNum.get("01")?.status).toBe("failed");
    expect(byNum.get("EX")?.status).toBe("passed");
    expect(byNum.get("EX")?.detail?.filter).toBe("DefaultExceptionFilter");

    await app.close();
  });
});
