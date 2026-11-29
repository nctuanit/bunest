import { describe, expect, it } from "bun:test";
import {
  Body,
  Controller,
  defineRoutes,
  Get,
  getCurrentRequestContext,
  Injectable,
  Module,
  Post,
  Res,
  type ResponseContext,
} from "../../src/index";
import {
  createCloudflareHandler,
  createEdgeHandler,
  createLambdaHandler,
  createLambdaStreamingHandler,
  createVercelHandler,
  ExecutionCtx,
  getServerlessContext,
  getServerlessEnv,
  RawEvent,
  registerServerlessFlushHook,
  resolveServerlessBinding,
  ServerlessContextService,
  ServerlessEnv,
  startLambdaRuntime,
  startServerlessContainer,
  waitUntil,
  type ApiGatewayV1Event,
  type ApiGatewayV2Event,
  type AlbEvent,
  type EventBridgeEvent,
  type OnInvocationEnd,
  type ServerlessExecutionContext,
  type SqsEvent,
} from "../../src/serverless/index";

describe("Phase 2: @bunest/core/serverless Platform Adapters & Lifecycle", () => {
  it("Cloudflare Workers adapter propagates per-request env, @ExecutionCtx, @ServerlessEnv, ctx.waitUntil, OnInvocationEnd flush, scheduled(), and queue()", async () => {
    const flushed: string[] = [];
    const bgDone: string[] = [];
    const cronCalls: string[] = [];

    @Injectable()
    class TelemetryFlushProvider implements OnInvocationEnd {
      async onInvocationEnd(ctx: ServerlessExecutionContext): Promise<void> {
        flushed.push(`${ctx.platform}:${ctx.invocationId}`);
      }
    }

    @Injectable()
    class FakeSchedulerRegistry {
      async runCronJob(nameOrPattern: string): Promise<boolean> {
        cronCalls.push(nameOrPattern);
        return nameOrPattern === "0 * * * *" || nameOrPattern === "hourly-sync";
      }
    }

    @Injectable()
    class FakeQueueRegistry {
      async dispatchServerlessBatch(
        _queueName: string,
        messages: readonly { id: string; body: unknown }[],
      ) {
        const succeededIds: string[] = [];
        const failedItems: Array<{ id: string; error: Error }> = [];
        for (const m of messages) {
          if ((m.body as { fail?: boolean })?.fail) {
            failedItems.push({ id: m.id, error: new Error("boom") });
          } else {
            succeededIds.push(m.id);
          }
        }
        return { succeededIds, failedItems };
      }
    }

    @Controller("/edge")
    class EdgeController {
      constructor(private readonly sls: ServerlessContextService<{ DB_NAME: string }>) {}

      @Get("/info")
      info(
        @ExecutionCtx() execCtx: ServerlessExecutionContext,
        @ServerlessEnv("DB_NAME") dbName: string,
      ) {
        waitUntil(
          Promise.resolve().then(() => {
            bgDone.push(dbName);
          }),
        );
        return {
          platform: execCtx.platform,
          dbName,
          serviceDb: this.sls.env.DB_NAME,
          boundDb: resolveServerlessBinding<string>("DB_NAME"),
          fromReqCtx: getCurrentRequestContext()?.serverlessContext?.platform,
        };
      }
    }

    @Module({
      controllers: [EdgeController],
      providers: [
        ServerlessContextService,
        TelemetryFlushProvider,
        { provide: "SchedulerRegistry", useClass: FakeSchedulerRegistry },
        { provide: "QueueRegistry", useClass: FakeQueueRegistry },
      ],
    })
    class CfAppModule {}

    await using worker = createCloudflareHandler<{ DB_NAME: string }>(
      CfAppModule,
      { logger: false, basePath: "/api" },
    );

    const waitUntilPromises: Promise<unknown>[] = [];
    const cfCtx = {
      waitUntil(p: Promise<unknown>) {
        waitUntilPromises.push(p);
      },
    };

    const res = await worker.fetch(
      new Request("https://worker.dev/api/edge/info", {
        headers: { "cf-ray": "ray-123" },
      }),
      { DB_NAME: "prod-d1" },
      cfCtx,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      platform: "cloudflare",
      dbName: "prod-d1",
      serviceDb: "prod-d1",
      boundDb: "prod-d1",
      fromReqCtx: "cloudflare",
    });

    await Promise.all(waitUntilPromises);
    expect(bgDone).toEqual(["prod-d1"]);
    expect(flushed).toContain("cloudflare:ray-123");

    // scheduled() trigger
    await worker.scheduled(
      { cron: "0 * * * *", scheduledTime: Date.now() },
      { DB_NAME: "prod-d1" },
      cfCtx,
    );
    expect(cronCalls).toEqual(["0 * * * *"]);

    // queue() trigger with partial ack/retry
    const acked: string[] = [];
    const retried: string[] = [];
    await worker.queue(
      {
        queue: "emails",
        messages: [
          {
            id: "m1",
            timestamp: new Date(),
            body: { to: "a@b.com" },
            ack: () => acked.push("m1"),
            retry: () => retried.push("m1"),
          },
          {
            id: "m2",
            timestamp: new Date(),
            body: { fail: true },
            ack: () => acked.push("m2"),
            retry: () => retried.push("m2"),
          },
        ],
        ackAll: () => {},
        retryAll: () => {},
      },
      { DB_NAME: "prod-d1" },
      cfCtx,
    );
    expect(acked).toEqual(["m1"]);
    expect(retried).toEqual(["m2"]);
  });

  it("AWS Lambda adapter handles APIGW v2, APIGW v1, ALB, binary base64, Set-Cookie, SQS partial batch, EventBridge, and drains waitUntil before return", async () => {
    let flushedCount = 0;
    const unregister = registerServerlessFlushHook(async () => {
      flushedCount += 1;
    });

    try {
      const scheduledEvents: string[] = [];

      @Controller("/items")
      class ItemsController {
        @Get("/hello")
        hello(
          @Res() res: ResponseContext,
          @RawEvent() raw: unknown,
        ) {
          res.cookie("a", "1", { path: "/" });
          res.cookie("b", "2", { path: "/" });
          return {
            ok: true,
            hasRaw: raw !== undefined,
            platform: getServerlessContext()?.platform,
          };
        }

        @Post("/echo")
        echo(@Body() body: { name: string }) {
          return { echoed: body.name };
        }

        @Get("/bin")
        binary() {
          return new Response(new Uint8Array([0, 1, 2, 255]), {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          });
        }
      }

      @Injectable()
      class SqsQueueRegistry {
        async dispatchServerlessBatch(
          _queue: string,
          messages: readonly { id: string; body: unknown }[],
        ) {
          const ok: string[] = [];
          const fail: Array<{ id: string; error: Error }> = [];
          for (const m of messages) {
            if ((m.body as { bad?: boolean })?.bad) {
              fail.push({ id: m.id, error: new Error("bad record") });
            } else {
              ok.push(m.id);
            }
          }
          return { succeededIds: ok, failedItems: fail };
        }
      }

      @Module({
        controllers: [ItemsController],
        providers: [{ provide: "QueueRegistry", useClass: SqsQueueRegistry }],
      })
      class LambdaAppModule {}

      await using handler = createLambdaHandler(LambdaAppModule, {
        logger: false,
        basePath: "/prod",
        scheduled: {
          "nightly-cleanup": (ev) => {
            scheduledEvents.push(ev["detail-type"]);
          },
        },
      });

      // 1. APIGW v2 GET with cookies
      const v2Event: ApiGatewayV2Event = {
        version: "2.0",
        rawPath: "/prod/items/hello",
        rawQueryString: "foo=bar",
        headers: { host: "api.example.com" },
        requestContext: {
          http: { method: "GET", path: "/prod/items/hello", sourceIp: "1.2.3.4" },
        },
      };
      const v2Res = (await handler(v2Event, {
        awsRequestId: "req-v2",
        getRemainingTimeInMillis: () => 10_000,
      })) as any;
      expect(v2Res.statusCode).toBe(200);
      expect(v2Res.isBase64Encoded).toBe(false);
      expect(JSON.parse(v2Res.body)).toEqual({
        ok: true,
        hasRaw: true,
        platform: "aws-lambda",
      });
      expect(v2Res.cookies.length).toBe(2);
      expect(flushedCount).toBeGreaterThanOrEqual(1);

      // 2. APIGW v2 POST with base64 body
      const v2Post: ApiGatewayV2Event = {
        version: "2.0",
        rawPath: "/items/echo",
        headers: { "content-type": "application/json" },
        body: Buffer.from(JSON.stringify({ name: "bunest" })).toString("base64"),
        isBase64Encoded: true,
        requestContext: { http: { method: "POST", path: "/items/echo" } },
      };
      const postRes = (await handler(v2Post, { awsRequestId: "req-post" })) as any;
      expect(postRes.statusCode).toBe(201);
      expect(JSON.parse(postRes.body)).toEqual({ echoed: "bunest" });

      // 3. Binary response -> base64
      const binRes = (await handler(
        {
          version: "2.0",
          rawPath: "/items/bin",
          requestContext: { http: { method: "GET", path: "/items/bin" } },
        },
        { awsRequestId: "req-bin" },
      )) as any;
      expect(binRes.isBase64Encoded).toBe(true);
      expect(Array.from(Buffer.from(binRes.body, "base64"))).toEqual([0, 1, 2, 255]);

      // 4. APIGW v1 + ALB
      const v1Event: ApiGatewayV1Event = {
        httpMethod: "GET",
        path: "/items/hello",
        headers: { Host: "rest.example.com" },
      };
      const v1Res = (await handler(v1Event, { awsRequestId: "req-v1" })) as any;
      expect(v1Res.statusCode).toBe(200);
      expect(v1Res.multiValueHeaders["set-cookie"].length).toBe(2);

      const albEvent: AlbEvent = {
        requestContext: { elb: { targetGroupArn: "arn:aws:elb" } },
        httpMethod: "GET",
        path: "/items/hello",
      };
      const albRes = (await handler(albEvent, { awsRequestId: "req-alb" })) as any;
      expect(albRes.statusCode).toBe(200);
      expect(albRes.statusDescription).toContain("200");

      // 5. SQS partial batch failures
      const sqsEvent: SqsEvent = {
        Records: [
          {
            messageId: "msg-ok",
            body: JSON.stringify({ ok: true }),
            eventSource: "aws:sqs",
            eventSourceARN: "arn:aws:sqs:us-east-1:123:orders",
          },
          {
            messageId: "msg-bad",
            body: JSON.stringify({ bad: true }),
            eventSource: "aws:sqs",
            eventSourceARN: "arn:aws:sqs:us-east-1:123:orders",
          },
        ],
      };
      const sqsRes = (await handler(sqsEvent, { awsRequestId: "req-sqs" })) as any;
      expect(sqsRes).toEqual({
        batchItemFailures: [{ itemIdentifier: "msg-bad" }],
      });

      // 6. EventBridge scheduled event
      const ebEvent: EventBridgeEvent = {
        source: "aws.events",
        "detail-type": "Scheduled Event",
        resources: ["arn:aws:events:us-east-1:123:rule/nightly-cleanup"],
        detail: {},
      };
      await handler(ebEvent, { awsRequestId: "req-eb" });
      expect(scheduledEvents).toEqual(["Scheduled Event"]);
    } finally {
      unregister();
    }
  });

  it("AWS Lambda streaming handler & native startLambdaRuntime loop work end-to-end with defineRoutes()", async () => {
    const routes = defineRoutes({ prefix: "/stream" }, (r) => {
      r.get("/hello", () => ({ streamed: true }));
    });

    await using streamingHandler = createLambdaStreamingHandler(routes, {
      logger: false,
    });

    const written: Uint8Array[] = [];
    let ended = false;
    let contentType = "";
    await streamingHandler(
      {
        version: "2.0",
        rawPath: "/stream/hello",
        requestContext: { http: { method: "GET", path: "/stream/hello" } },
      },
      {
        setContentType: (ct) => {
          contentType = ct;
        },
        write: (chunk) => {
          written.push(
            typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk,
          );
        },
        end: () => {
          ended = true;
        },
      },
      { awsRequestId: "stream-1" },
    );
    expect(ended).toBe(true);
    expect(contentType).toBe("application/vnd.awslambda.http-integration-response");
    const raw = Buffer.concat(written);
    const sepIdx = raw.indexOf(Buffer.alloc(8));
    expect(sepIdx).toBeGreaterThan(0);
    const meta = JSON.parse(raw.subarray(0, sepIdx).toString("utf8"));
    const body = JSON.parse(raw.subarray(sepIdx + 8).toString("utf8"));
    expect(meta.statusCode).toBe(200);
    expect(body).toEqual({ streamed: true });

    // Native Custom Runtime API loop against mock Runtime API fetch
    await using regularHandler = createLambdaHandler(routes, { logger: false });
    const posted: Array<{ url: string; body: string }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/runtime/invocation/next")) {
        return new Response(
          JSON.stringify({
            version: "2.0",
            rawPath: "/stream/hello",
            requestContext: { http: { method: "GET", path: "/stream/hello" } },
          }),
          {
            status: 200,
            headers: {
              "lambda-runtime-aws-request-id": "inv-42",
              "lambda-runtime-deadline-ms": String(Date.now() + 5000),
            },
          },
        );
      }
      posted.push({ url: u, body: String(init?.body ?? "") });
      return new Response(null, { status: 202 });
    }) as typeof fetch;

    await startLambdaRuntime(regularHandler, {
      runtimeApi: "127.0.0.1:9001",
      fetchImpl: mockFetch,
      maxInvocations: 1,
    });

    expect(posted.length).toBe(1);
    expect(posted[0]!.url).toContain("/invocation/inv-42/response");
    const respPayload = JSON.parse(posted[0]!.body);
    expect(respPayload.statusCode).toBe(200);
    expect(JSON.parse(respPayload.body)).toEqual({ streamed: true });
  });

  it("Vercel, Edge/Deno, and Scale-to-Zero Container adapters work cleanly with defineRoutes()", async () => {
    const cronExecuted: string[] = [];

    @Injectable()
    class VercelCronRegistry {
      async runCronJob(name: string): Promise<boolean> {
        cronExecuted.push(name);
        return true;
      }
    }

    const routes = defineRoutes({ prefix: "/v1" }, (r) => {
      r.get("/ping", () => ({
        pong: true,
        envHasPlatform: Boolean(getServerlessEnv()),
      }));
    });

    // 1. Vercel handler + Cron secret auth
    await using vercel = createVercelHandler(routes, {
      logger: false,
      routesOptions: {
        providers: [{ provide: "SchedulerRegistry", useClass: VercelCronRegistry }],
      },
      cron: { pathPrefix: "/api/cron", secret: "top-secret" },
    });

    const vRes = await vercel.GET(new Request("https://app.vercel.app/v1/ping"));
    expect(vRes.status).toBe(200);
    expect(await vRes.json()).toEqual({ pong: true, envHasPlatform: true });

    const unauthCron = await vercel.fetch(
      new Request("https://app.vercel.app/api/cron/cleanup"),
    );
    expect(unauthCron.status).toBe(401);

    const okCron = await vercel.fetch(
      new Request("https://app.vercel.app/api/cron/cleanup", {
        headers: { authorization: "Bearer top-secret" },
      }),
    );
    expect(okCron.status).toBe(200);
    expect(cronExecuted).toEqual(["cleanup"]);

    // 2. Edge / Deno Deploy handler
    await using edge = createEdgeHandler(routes, {
      logger: false,
      platform: "deno-deploy",
    });
    const eRes = await edge.fetch(new Request("https://app.deno.dev/v1/ping"));
    expect(eRes.status).toBe(200);
    expect(await eRes.json()).toEqual({ pong: true, envHasPlatform: true });

    // 3. Scale-to-Zero Container adapter
    const container = await startServerlessContainer(routes, {
      port: 0,
      hostname: "127.0.0.1",
      handleSignals: false,
      logger: false,
    });
    try {
      const health = await fetch(`${container.url}/_healthz`);
      expect(health.status).toBe(200);
      const ready = await fetch(`${container.url}/_readyz`);
      expect(ready.status).toBe(200);
      const ping = await fetch(`${container.url}/v1/ping`);
      expect(ping.status).toBe(200);
    } finally {
      await container.shutdown("SIGTERM");
    }
  });
});
