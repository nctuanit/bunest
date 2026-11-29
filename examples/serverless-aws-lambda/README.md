# AWS Lambda Serverless Example (`serverless-aws-lambda`)

Serverless AWS Lambda application powered by `@bunest/core/serverless` and `@bunest/jobs`:

- **API Gateway v1 / v2 HTTP (`OrdersController`)**: `GET /orders` and `POST /orders` with `@ExecutionCtx()` invocation metadata
- **Function URL Response Streaming**: Exports both buffered `handler` (`createLambdaHandler`) and streaming `streamingHandler` (`createLambdaStreamingHandler`)
- **SQS Partial Batch Failures (`OrdersQueueProcessor`)**: Processes `orders-queue` batches via `@Processor("orders-queue")` and reports only failed message IDs in `batchItemFailures`
- **EventBridge Scheduled Events (`OrdersStoreService`)**: Dispatches `@Cron("0 * * * *", { name: "reconcile-orders" })` in serverless mode
- **Custom Runtime API Loop**: Automatically starts `startLambdaRuntime(handler)` when `Bun.env.AWS_LAMBDA_RUNTIME_API` is present, paired with an AWS SAM `template.yaml` (`provided.al2023`, `arm64`, `RESPONSE_STREAM`)

## Structure

- `src/handler.ts` — AWS Lambda entrypoint (`handler`, `streamingHandler`, custom runtime loop)
- `src/app.module.ts` — Root `AppModule` configuring serverless `ScheduleModule`, `QueueModule`, and `OrdersModule`
- `src/orders/` — `OrdersModule`, `OrdersController`, `OrdersStoreService`, `OrdersQueueProcessor`, and `OrderRecord`
- `template.yaml` — AWS SAM deployment template

## Run & Build

```bash
bun run --cwd examples/serverless-aws-lambda test
bun run --cwd examples/serverless-aws-lambda typecheck
bun run --cwd examples/serverless-aws-lambda build
bun run --cwd examples/serverless-aws-lambda build:binary
```
