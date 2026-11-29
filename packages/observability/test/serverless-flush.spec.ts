import { describe, expect, it } from "bun:test";
import { Controller, Get, Module } from "@bunest/core";
import {
  createCloudflareHandler,
  createLambdaHandler,
  type ApiGatewayV2Event,
} from "@bunest/core/serverless";
import {
  MetricsRegistry,
  OtlpHttpMetricsExporter,
  OtlpHttpSpanExporter,
  Tracer,
  TRACER_OPTIONS,
} from "../src/index";

describe("Phase 3: @bunest/observability Automatic Serverless Flush (ADR-021)", () => {
  it("flushes OTLP spans and metrics automatically via ctx.waitUntil() on Cloudflare and before return on AWS Lambda", async () => {
    const exportedTraceBatches: string[] = [];
    const exportedMetricBatches: string[] = [];

    const spanExporter = new OtlpHttpSpanExporter({
      endpoint: "https://otlp.test/v1/traces",
      serverless: true,
      fetchImpl: (async (_url, init) => {
        exportedTraceBatches.push(String(init?.body ?? ""));
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    });

    const metricsRegistry = new MetricsRegistry();
    const requestCounter = metricsRegistry.createCounter({
      name: "http_requests_total",
      help: "Total requests",
    });
    const metricsExporter = new OtlpHttpMetricsExporter({
      endpoint: "https://otlp.test/v1/metrics",
      registry: metricsRegistry,
      serverless: true,
      fetchImpl: (async (_url, init) => {
        exportedMetricBatches.push(String(init?.body ?? ""));
        return new Response(null, { status: 200 });
      }) as typeof fetch,
    });

    @Controller("/traced")
    class TracedController {
      constructor(private readonly tracer: Tracer) {}

      @Get()
      async handle() {
        requestCounter.inc();
        return this.tracer.startActiveSpan("traced.handle", async (span) => {
          span.setAttribute("serverless", true);
          return { traced: true };
        });
      }
    }

    @Module({
      controllers: [TracedController],
      providers: [
        { provide: TRACER_OPTIONS, useValue: { exporter: spanExporter } },
        Tracer,
        { provide: OtlpHttpMetricsExporter, useValue: metricsExporter },
      ],
    })
    class ObsAppModule {}

    // 1. Cloudflare Workers: flushes through ctx.waitUntil()
    await using cfWorker = createCloudflareHandler(ObsAppModule, { logger: false });
    const bgPromises: Promise<unknown>[] = [];
    const cfRes = await cfWorker.fetch(
      new Request("https://worker.test/traced"),
      {},
      { waitUntil: (p) => bgPromises.push(p) },
    );
    expect(cfRes.status).toBe(200);
    await Promise.all(bgPromises);

    expect(exportedTraceBatches.length).toBe(1);
    expect(exportedTraceBatches[0]).toContain("traced.handle");
    expect(exportedMetricBatches.length).toBe(1);
    expect(exportedMetricBatches[0]).toContain("http_requests_total");

    // 2. AWS Lambda: flushes BEFORE returning response
    exportedTraceBatches.length = 0;
    exportedMetricBatches.length = 0;
    await using lambda = createLambdaHandler(ObsAppModule, { logger: false });
    const event: ApiGatewayV2Event = {
      version: "2.0",
      rawPath: "/traced",
      requestContext: { http: { method: "GET", path: "/traced" } },
    };
    const lambdaRes = (await lambda(event, { awsRequestId: "obs-1" })) as {
      statusCode: number;
    };
    expect(lambdaRes.statusCode).toBe(200);
    expect(exportedTraceBatches.length).toBe(1);
    expect(exportedMetricBatches.length).toBe(1);
  });
});
