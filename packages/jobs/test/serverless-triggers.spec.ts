import { describe, expect, it } from "bun:test";
import { Injectable, Module } from "@bunest/core";
import {
  createCloudflareHandler,
  createLambdaHandler,
  type EventBridgeEvent,
  type SqsEvent,
} from "@bunest/core/serverless";
import {
  Cron,
  Interval,
  Process,
  Processor,
  QueueModule,
  QueueRegistry,
  ScheduleModule,
  SchedulerRegistry,
  type Job,
} from "../src/index";

describe("Phase 3: @bunest/jobs Passive Serverless Cron & Queue Triggers (ADR-021)", () => {
  it("ScheduleModule({ mode: 'serverless' }) registers @Cron() without starting timers and dispatches via Cloudflare scheduled() & AWS EventBridge", async () => {
    const cronRuns: string[] = [];
    let intervalRan = 0;

    @Injectable()
    class BillingCronService {
      @Cron("0 * * * *", { name: "hourly-billing" })
      async runHourly() {
        cronRuns.push("hourly-billing");
      }

      @Interval(10)
      shouldNotRunInServerless() {
        intervalRan += 1;
      }
    }

    @Module({
      imports: [ScheduleModule.forRoot({ mode: "serverless" })],
      providers: [BillingCronService],
    })
    class CronAppModule {}

    await using cfWorker = createCloudflareHandler(CronAppModule, {
      logger: false,
    });
    const app = await cfWorker.ready();
    const registry = app.get(SchedulerRegistry);
    const job = registry.getCronJob("hourly-billing");
    expect(job.isRunning()).toBe(false);

    // Wait briefly to prove no background @Interval or @Cron timer fired
    await Bun.sleep(35);
    expect(intervalRan).toBe(0);
    expect(cronRuns).toEqual([]);

    // Trigger via Cloudflare scheduled() by cron expression
    await cfWorker.scheduled(
      { cron: "0 * * * *", scheduledTime: Date.now() },
      {},
    );
    expect(cronRuns).toEqual(["hourly-billing"]);

    // Trigger via AWS EventBridge rule matching job name
    await using lambda = createLambdaHandler(CronAppModule, { logger: false });
    const ebEvent: EventBridgeEvent = {
      source: "aws.events",
      "detail-type": "Scheduled Event",
      resources: ["arn:aws:events:us-east-1:123:rule/hourly-billing"],
      detail: {},
    };
    await lambda(ebEvent, { awsRequestId: "eb-1" });
    expect(cronRuns).toEqual(["hourly-billing", "hourly-billing"]);
  });

  it("QueueModule({ mode: 'serverless' }) dispatches @Processor() batches from AWS SQS and Cloudflare Queues with partial failure reporting", async () => {
    const processed: Array<{ id: string; orderId: number }> = [];

    @Processor("orders")
    class OrdersProcessor {
      @Process()
      async handle(job: Job<{ orderId: number; shouldFail?: boolean }>) {
        if (job.data.shouldFail) {
          throw new Error(`Order ${job.data.orderId} failed`);
        }
        processed.push({ id: job.id, orderId: job.data.orderId });
      }
    }

    @Module({
      imports: [
        QueueModule.forRoot({ mode: "serverless" }),
        QueueModule.registerQueue({ name: "orders" }),
      ],
      providers: [OrdersProcessor],
    })
    class QueueAppModule {}

    // 1. AWS Lambda SQS partial batch failures
    await using lambda = createLambdaHandler(QueueAppModule, { logger: false });
    const sqsEvent: SqsEvent = {
      Records: [
        {
          messageId: "sqs-1",
          body: JSON.stringify({ orderId: 101 }),
          eventSource: "aws:sqs",
          eventSourceARN: "arn:aws:sqs:us-east-1:123:orders",
        },
        {
          messageId: "sqs-2",
          body: JSON.stringify({ orderId: 102, shouldFail: true }),
          eventSource: "aws:sqs",
          eventSourceARN: "arn:aws:sqs:us-east-1:123:orders",
        },
        {
          messageId: "sqs-3",
          body: JSON.stringify({ orderId: 103 }),
          eventSource: "aws:sqs",
          eventSourceARN: "arn:aws:sqs:us-east-1:123:orders",
        },
      ],
    };
    const sqsRes = (await lambda(sqsEvent, { awsRequestId: "sqs-inv-1" })) as {
      batchItemFailures: Array<{ itemIdentifier: string }>;
    };
    expect(sqsRes).toEqual({
      batchItemFailures: [{ itemIdentifier: "sqs-2" }],
    });
    expect(processed).toEqual([
      { id: "sqs-1", orderId: 101 },
      { id: "sqs-3", orderId: 103 },
    ]);

    // 2. Cloudflare Workers queue() ack / retry
    processed.length = 0;
    await using cfWorker = createCloudflareHandler(QueueAppModule, {
      logger: false,
    });
    const app = await cfWorker.ready();
    expect(app.get(QueueRegistry)).toBeDefined();

    const acked: string[] = [];
    const retried: string[] = [];
    await cfWorker.queue({
      queue: "orders",
      messages: [
        {
          id: "cf-1",
          timestamp: new Date(),
          body: { orderId: 201 },
          ack: () => acked.push("cf-1"),
          retry: () => retried.push("cf-1"),
        },
        {
          id: "cf-2",
          timestamp: new Date(),
          body: { orderId: 202, shouldFail: true },
          ack: () => acked.push("cf-2"),
          retry: () => retried.push("cf-2"),
        },
      ],
      ackAll: () => {},
      retryAll: () => {},
    });
    expect(acked).toEqual(["cf-1"]);
    expect(retried).toEqual(["cf-2"]);
    expect(processed).toEqual([{ id: "cf-1", orderId: 201 }]);
  });
});
