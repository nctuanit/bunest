/**
 * `@bunest/core/serverless` — First-class Serverless & WinterTC Edge support (ADR-021).
 *
 * Zero external runtime dependencies; supports:
 * - Cloudflare Workers (`createCloudflareHandler` — `fetch`, `scheduled`, `queue`, dynamic D1/KV/R2 bindings)
 * - AWS Lambda (`createLambdaHandler`, `createLambdaStreamingHandler`, `startLambdaRuntime` Custom Runtime API)
 * - Vercel Functions (`createVercelHandler` — Bun runtime `bun1.x` & Cron)
 * - Deno Deploy / WinterTC Edge (`createEdgeHandler`)
 * - Scale-to-Zero Containers (`startServerlessContainer` — Cloud Run, Fly.io, Railway, Render)
 */

export {
  createServerlessContext,
  ExecutionCtx,
  getServerlessContext,
  getServerlessEnv,
  RawEvent,
  registerServerlessFlushHook,
  resolveServerlessBinding,
  runServerlessFlushHooks,
  SERVERLESS_CONTEXT,
  SERVERLESS_ENV,
  ServerlessContextService,
  serverlessContextStorage,
  ServerlessEnv,
  waitUntil,
  type CreateServerlessContextOptions,
  type OnInvocationEnd,
  type ServerlessExecutionContext,
  type ServerlessFlushHook,
  type ServerlessPlatform,
} from "./serverless-context";

export {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
  type ServerlessLifecycleHandle,
} from "./invocation-lifecycle";

export {
  dispatchCronTrigger,
  dispatchQueueTrigger,
  findProviderByCapability,
  type ServerlessBatchDispatchResult,
  type ServerlessQueueMessage,
  type ServerlessQueueRegistryLike,
  type ServerlessSchedulerLike,
} from "./trigger-dispatcher";

export {
  createCloudflareHandler,
  type CloudflareHandlerOptions,
  type CloudflareMessageBatch,
  type CloudflareQueueHandler,
  type CloudflareQueueMessage,
  type CloudflareScheduledController,
  type CloudflareScheduledHandler,
  type CloudflareWorkerExecutionContext,
  type CloudflareWorkerHandler,
} from "./adapters/cloudflare.adapter";

export {
  createLambdaHandler,
  createLambdaStreamingHandler,
  startLambdaRuntime,
  type AlbEvent,
  type AlbResult,
  type ApiGatewayV1Event,
  type ApiGatewayV1Result,
  type ApiGatewayV2Event,
  type ApiGatewayV2Result,
  type EventBridgeEvent,
  type LambdaContext,
  type LambdaEvent,
  type LambdaHandler,
  type LambdaHandlerOptions,
  type LambdaResponseStreamLike,
  type LambdaResult,
  type LambdaRuntimeLoopOptions,
  type LambdaStreamingHandler,
  type SqsBatchResponse,
  type SqsEvent,
  type SqsRecord,
} from "./adapters/aws-lambda.adapter";

export {
  createVercelHandler,
  type VercelHandler,
  type VercelHandlerOptions,
} from "./adapters/vercel.adapter";

export {
  startServerlessContainer,
  type ServerlessContainerHandle,
  type ServerlessContainerOptions,
} from "./adapters/container.adapter";

export {
  createEdgeHandler,
  type EdgeFetchHandler,
  type EdgeHandlerOptions,
} from "./adapters/deno.adapter";
