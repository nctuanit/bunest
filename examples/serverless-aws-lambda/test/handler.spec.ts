import { describe, expect, it } from "bun:test";
import { handler, streamingHandler } from "../src/handler";

describe("examples/serverless-aws-lambda", () => {
  it("handles APIGW v2 HTTP, SQS partial batch failures, EventBridge Cron, and streaming", async () => {
    // 1. POST /orders via API Gateway HTTP API v2
    const postRes = (await handler(
      {
        version: "2.0",
        rawPath: "/orders",
        requestContext: { http: { method: "POST", path: "/orders" } },
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ item: "Keyboard", quantity: 2 }),
      },
      { awsRequestId: "lambda-req-1", getRemainingTimeInMillis: () => 25_000 },
    )) as { statusCode: number; body: string };
    expect(postRes.statusCode).toBe(201);
    expect(JSON.parse(postRes.body)).toMatchObject({ item: "Keyboard", quantity: 2 });

    // 2. SQS event batch with one valid order and one failing order (partial batch failure)
    const sqsRes = (await handler(
      {
        Records: [
          {
            eventSource: "aws:sqs",
            eventSourceARN: "arn:aws:sqs:us-east-1:123456789012:orders-queue",
            messageId: "sqs-ok",
            body: JSON.stringify({ id: "ord-sqs-1", item: "Mouse", quantity: 1 }),
          },
          {
            eventSource: "aws:sqs",
            eventSourceARN: "arn:aws:sqs:us-east-1:123456789012:orders-queue",
            messageId: "sqs-bad",
            body: JSON.stringify({ id: "ord-sqs-bad", item: "Broken", quantity: 0 }),
          },
        ],
      },
      { awsRequestId: "lambda-sqs-1" },
    )) as { batchItemFailures: Array<{ itemIdentifier: string }> };
    expect(sqsRes.batchItemFailures).toEqual([{ itemIdentifier: "sqs-bad" }]);

    // 3. EventBridge Scheduled Event -> @Cron("0 * * * *", { name: "reconcile-orders" })
    await handler(
      {
        source: "aws.events",
        "detail-type": "Scheduled Event",
        resources: ["arn:aws:events:us-east-1:123:rule/reconcile-orders"],
        detail: { job: "reconcile-orders" },
      },
      { awsRequestId: "lambda-cron-1" },
    );

    // 4. GET /orders via buffered handler reflects HTTP + SQS + Cron state
    const listRes = (await handler(
      {
        version: "2.0",
        rawPath: "/orders",
        requestContext: { http: { method: "GET", path: "/orders" } },
        headers: {},
      },
      { awsRequestId: "lambda-get-1" },
    )) as { statusCode: number; body: string };
    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body) as {
      invocationId: string;
      orders: unknown[];
      reconciliations: number;
    };
    expect(listBody.invocationId).toBe("lambda-get-1");
    expect(listBody.orders.length).toBe(2);
    expect(listBody.reconciliations).toBe(1);

    // 5. GET /orders via Function URL Response Streaming handler (8-NUL prelude)
    const chunks: Uint8Array[] = [];
    await streamingHandler(
      {
        version: "2.0",
        rawPath: "/orders",
        requestContext: { http: { method: "GET", path: "/orders" } },
        headers: {},
      },
      {
        write(chunk: Uint8Array | string) {
          chunks.push(
            typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk,
          );
        },
        end() {},
      },
      { awsRequestId: "lambda-stream-1" },
    );
    const merged = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    let delimIdx = -1;
    for (let i = 0; i <= merged.byteLength - 8; i++) {
      if (merged.slice(i, i + 8).every((b) => b === 0)) {
        delimIdx = i;
        break;
      }
    }
    expect(delimIdx).toBeGreaterThan(0);
    const prelude = JSON.parse(new TextDecoder().decode(merged.slice(0, delimIdx))) as {
      statusCode: number;
    };
    const body = JSON.parse(
      new TextDecoder().decode(merged.slice(delimIdx + 8)),
    ) as { invocationId: string; orders: unknown[]; reconciliations: number };
    expect(prelude.statusCode).toBe(200);
    expect(body.invocationId).toBe("lambda-stream-1");
  });
});
