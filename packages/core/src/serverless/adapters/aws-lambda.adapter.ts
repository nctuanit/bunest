import type { BunestApplication } from "../../application/bunest-application";
import {
  createServerlessError,
  decodeBase64,
  encodeBase64,
  runtimeAllEnv,
  toUtf8Bytes,
} from "../../common/index";
import {
  createServerlessLifecycleHost,
  type ServerlessAppOptions,
  type ServerlessEntryTarget,
} from "../invocation-lifecycle";
import { createServerlessContext } from "../serverless-context";
import {
  dispatchCronTrigger,
  dispatchQueueTrigger,
  type ServerlessQueueMessage,
} from "../trigger-dispatcher";

// ============================================================================
// Zero-Dependency Structural AWS Lambda Event & Response Contracts
// ============================================================================

export interface LambdaContext {
  readonly awsRequestId: string;
  readonly functionName?: string;
  readonly functionVersion?: string;
  readonly invokedFunctionArn?: string;
  readonly memoryLimitInMB?: string;
  readonly logGroupName?: string;
  readonly logStreamName?: string;
  getRemainingTimeInMillis?(): number;
}

export interface ApiGatewayV2Event {
  readonly version: "2.0";
  readonly routeKey?: string;
  readonly rawPath: string;
  readonly rawQueryString?: string;
  readonly cookies?: readonly string[];
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly queryStringParameters?: Readonly<Record<string, string | undefined>>;
  readonly requestContext: {
    readonly accountId?: string;
    readonly apiId?: string;
    readonly domainName?: string;
    readonly stage?: string;
    readonly requestId?: string;
    readonly http: {
      readonly method: string;
      readonly path: string;
      readonly protocol?: string;
      readonly sourceIp?: string;
      readonly userAgent?: string;
    };
  };
  readonly body?: string | null;
  readonly isBase64Encoded?: boolean;
}

export interface ApiGatewayV2Result {
  readonly statusCode: number;
  readonly headers?: Record<string, string>;
  readonly cookies?: string[];
  readonly body: string;
  readonly isBase64Encoded: boolean;
}

export interface ApiGatewayV1Event {
  readonly httpMethod: string;
  readonly path: string;
  readonly resource?: string;
  readonly headers?: Readonly<Record<string, string | undefined>> | null;
  readonly multiValueHeaders?: Readonly<
    Record<string, readonly string[] | undefined>
  > | null;
  readonly queryStringParameters?: Readonly<
    Record<string, string | undefined>
  > | null;
  readonly multiValueQueryStringParameters?: Readonly<
    Record<string, readonly string[] | undefined>
  > | null;
  readonly requestContext?: {
    readonly stage?: string;
    readonly domainName?: string;
    readonly requestId?: string;
    readonly identity?: {
      readonly sourceIp?: string;
      readonly userAgent?: string;
    };
    readonly elb?: unknown;
  };
  readonly body?: string | null;
  readonly isBase64Encoded?: boolean;
}

export interface ApiGatewayV1Result {
  readonly statusCode: number;
  readonly headers?: Record<string, string>;
  readonly multiValueHeaders?: Record<string, string[]>;
  readonly body: string;
  readonly isBase64Encoded: boolean;
}

export interface AlbEvent {
  readonly requestContext: {
    readonly elb: {
      readonly targetGroupArn?: string;
    };
  };
  readonly httpMethod: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly multiValueHeaders?: Readonly<
    Record<string, readonly string[] | undefined>
  >;
  readonly queryStringParameters?: Readonly<Record<string, string | undefined>>;
  readonly multiValueQueryStringParameters?: Readonly<
    Record<string, readonly string[] | undefined>
  >;
  readonly body?: string | null;
  readonly isBase64Encoded?: boolean;
}

export interface AlbResult {
  readonly statusCode: number;
  readonly statusDescription?: string;
  readonly headers?: Record<string, string>;
  readonly multiValueHeaders?: Record<string, string[]>;
  readonly body: string;
  readonly isBase64Encoded: boolean;
}

export interface SqsRecord {
  readonly messageId: string;
  readonly receiptHandle?: string;
  readonly body: string;
  readonly attributes?: Readonly<Record<string, string>>;
  readonly messageAttributes?: Readonly<Record<string, unknown>>;
  readonly eventSource: "aws:sqs";
  readonly eventSourceARN?: string;
  readonly awsRegion?: string;
}

export interface SqsEvent {
  readonly Records: readonly SqsRecord[];
}

export interface SqsBatchResponse {
  readonly batchItemFailures: Array<{ readonly itemIdentifier: string }>;
}

export interface EventBridgeEvent<TDetail = unknown> {
  readonly id?: string;
  readonly version?: string;
  readonly source: string;
  readonly "detail-type": string;
  readonly time?: string;
  readonly region?: string;
  readonly resources?: readonly string[];
  readonly detail: TDetail;
}

export type LambdaEvent =
  | ApiGatewayV2Event
  | ApiGatewayV1Event
  | AlbEvent
  | SqsEvent
  | EventBridgeEvent;

export type LambdaResult =
  | ApiGatewayV2Result
  | ApiGatewayV1Result
  | AlbResult
  | SqsBatchResponse
  | void;

export interface LambdaResponseStreamLike {
  setContentType?(contentType: string): void;
  write(chunk: Uint8Array | string): void;
  end(): void;
}

export interface LambdaHandlerOptions extends ServerlessAppOptions {
  /**
   * Optional path prefix to strip before routing (e.g. API Gateway stage `"/prod"`).
   */
  readonly basePath?: string;
  /**
   * Custom binary media-type predicate (defaults to images, audio, video, pdf,
   * octet-stream, fonts, protobuf, wasm, zip, gzip, zstd, br).
   */
  readonly isBinaryMediaType?: (contentType: string) => boolean;
  /**
   * Milliseconds before `context.getRemainingTimeInMillis()` to abort `ctx.signal`
   * so telemetry and logs flush cleanly before Lambda freezes/kills the process.
   * @default 500
   */
  readonly deadlineBufferMs?: number;
  /**
   * Optional map from EventBridge rule name / `detail-type` / `"*"` to a `@Cron()`
   * job name or custom callback.
   */
  readonly scheduled?: Readonly<
    Record<
      string,
      | string
      | ((
          event: EventBridgeEvent,
          app: BunestApplication,
        ) => void | Promise<void>)
    >
  >;
  /**
   * Optional map from SQS queue name (extracted from `eventSourceARN`) or `"*"`
   * to a `@Processor()` queue name or custom SQS batch handler.
   */
  readonly queues?: Readonly<
    Record<
      string,
      | string
      | ((
          event: SqsEvent,
          app: BunestApplication,
        ) => SqsBatchResponse | void | Promise<SqsBatchResponse | void>)
    >
  >;
}

export interface LambdaHandler {
  (event: LambdaEvent, context?: LambdaContext): Promise<LambdaResult>;
  readonly ready: () => Promise<BunestApplication>;
  readonly warmup: () => Promise<BunestApplication>;
  readonly close: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface LambdaStreamingHandler {
  (
    event: ApiGatewayV2Event | ApiGatewayV1Event | AlbEvent,
    responseStream: LambdaResponseStreamLike,
    context?: LambdaContext,
  ): Promise<void>;
  readonly ready: () => Promise<BunestApplication>;
  readonly warmup: () => Promise<BunestApplication>;
  readonly close: (signal?: string) => Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

// ============================================================================
// Event Detection & Request/Response Translation Helpers
// ============================================================================

const DEFAULT_BINARY_PREFIXES = [
  "image/",
  "audio/",
  "video/",
  "font/",
];
const DEFAULT_BINARY_EXACT = new Set([
  "application/octet-stream",
  "application/pdf",
  "application/zip",
  "application/gzip",
  "application/x-gzip",
  "application/zstd",
  "application/wasm",
  "application/protobuf",
  "application/grpc",
  "application/msgpack",
  "application/cbor",
  "multipart/form-data",
]);

function defaultIsBinaryContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const semi = contentType.indexOf(";");
  const media = (semi === -1 ? contentType : contentType.slice(0, semi))
    .trim()
    .toLowerCase();
  if (!media || media === "image/svg+xml") return false;
  if (DEFAULT_BINARY_EXACT.has(media)) return true;
  for (const prefix of DEFAULT_BINARY_PREFIXES) {
    if (media.startsWith(prefix)) return true;
  }
  return false;
}

function isSqsEvent(event: unknown): event is SqsEvent {
  if (typeof event !== "object" || event === null) return false;
  const records = (event as { Records?: unknown }).Records;
  return (
    Array.isArray(records) &&
    records.length > 0 &&
    (records[0] as { eventSource?: unknown })?.eventSource === "aws:sqs"
  );
}

function isEventBridgeEvent(event: unknown): event is EventBridgeEvent {
  if (typeof event !== "object" || event === null) return false;
  const e = event as Record<string, unknown>;
  return typeof e.source === "string" && typeof e["detail-type"] === "string";
}

function isApiGatewayV2Event(event: unknown): event is ApiGatewayV2Event {
  if (typeof event !== "object" || event === null) return false;
  const e = event as Record<string, unknown>;
  return (
    e.version === "2.0" &&
    typeof e.rawPath === "string" &&
    typeof (e.requestContext as { http?: unknown } | undefined)?.http ===
      "object"
  );
}

function isAlbEvent(event: unknown): event is AlbEvent {
  if (typeof event !== "object" || event === null) return false;
  const e = event as Record<string, unknown>;
  return (
    typeof e.httpMethod === "string" &&
    typeof (e.requestContext as { elb?: unknown } | undefined)?.elb === "object"
  );
}

function stripBasePath(pathname: string, basePath?: string): string {
  if (!basePath || basePath === "/") return pathname || "/";
  const prefix = basePath.startsWith("/") ? basePath : `/${basePath}`;
  const trimmed = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  if (pathname === trimmed) return "/";
  if (pathname.startsWith(`${trimmed}/`)) {
    return pathname.slice(trimmed.length) || "/";
  }
  return pathname || "/";
}

function buildRequestBody(
  method: string,
  body: string | null | undefined,
  isBase64Encoded?: boolean,
): Uint8Array<ArrayBuffer> | string | undefined {
  if (
    body === undefined ||
    body === null ||
    method === "GET" ||
    method === "HEAD"
  ) {
    return undefined;
  }
  if (isBase64Encoded) {
    const decoded = decodeBase64(body);
    const out = new Uint8Array(decoded.byteLength);
    out.set(decoded);
    return out;
  }
  return body;
}

function buildWebRequestFromV2(
  event: ApiGatewayV2Event,
  basePath?: string,
): Request {
  const method = (event.requestContext.http.method || "GET").toUpperCase();
  const headers = new Headers();
  if (event.headers) {
    for (const [k, v] of Object.entries(event.headers)) {
      if (v !== undefined) headers.set(k, v);
    }
  }
  if (event.cookies && event.cookies.length > 0 && !headers.has("cookie")) {
    headers.set("cookie", event.cookies.join("; "));
  }
  if (event.requestContext.http.sourceIp && !headers.has("x-forwarded-for")) {
    headers.set("x-forwarded-for", event.requestContext.http.sourceIp);
  }

  const host =
    headers.get("host") ?? event.requestContext.domainName ?? "lambda.local";
  const proto = headers.get("x-forwarded-proto") ?? "https";
  const path = stripBasePath(event.rawPath || "/", basePath);
  let query = event.rawQueryString ?? "";
  if (!query && event.queryStringParameters) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(event.queryStringParameters)) {
      if (v !== undefined) qs.append(k, v);
    }
    query = qs.toString();
  }
  const url = `${proto}://${host}${path}${query ? `?${query}` : ""}`;
  const body = buildRequestBody(method, event.body, event.isBase64Encoded);
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
  });
}

function buildWebRequestFromV1OrAlb(
  event: ApiGatewayV1Event | AlbEvent,
  basePath?: string,
): Request {
  const method = (event.httpMethod || "GET").toUpperCase();
  const headers = new Headers();
  if (event.multiValueHeaders) {
    for (const [k, vals] of Object.entries(event.multiValueHeaders)) {
      if (!vals) continue;
      for (const v of vals) {
        headers.append(k, v);
      }
    }
  } else if (event.headers) {
    for (const [k, v] of Object.entries(event.headers)) {
      if (v !== undefined) headers.set(k, v);
    }
  }

  const v1Identity = (event as ApiGatewayV1Event).requestContext?.identity;
  if (v1Identity?.sourceIp && !headers.has("x-forwarded-for")) {
    headers.set("x-forwarded-for", v1Identity.sourceIp);
  }

  const host =
    headers.get("host") ??
    (event as ApiGatewayV1Event).requestContext?.domainName ??
    "lambda.local";
  const proto = headers.get("x-forwarded-proto") ?? "https";
  const path = stripBasePath(event.path || "/", basePath);

  const qs = new URLSearchParams();
  if (event.multiValueQueryStringParameters) {
    for (const [k, vals] of Object.entries(
      event.multiValueQueryStringParameters,
    )) {
      if (!vals) continue;
      for (const v of vals) qs.append(k, v);
    }
  } else if (event.queryStringParameters) {
    for (const [k, v] of Object.entries(event.queryStringParameters)) {
      if (v !== undefined) qs.append(k, v);
    }
  }
  const query = qs.toString();
  const url = `${proto}://${host}${path}${query ? `?${query}` : ""}`;
  const body = buildRequestBody(method, event.body, event.isBase64Encoded);
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
  });
}

function extractResponseCookies(headers: Headers): string[] {
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie;
  if (typeof getSetCookie === "function") {
    return getSetCookie.call(headers);
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

async function serializeResponseToV2(
  response: Response,
  isBinaryFn: (ct: string) => boolean,
): Promise<ApiGatewayV2Result> {
  const cookies = extractResponseCookies(response.headers);
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    headers[key] = value;
  });

  const contentType = response.headers.get("content-type") ?? "";
  const contentEncoding = response.headers.get("content-encoding");
  const isBinary = Boolean(contentEncoding) || isBinaryFn(contentType);

  let body = "";
  if (response.body !== null) {
    if (isBinary) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      body = encodeBase64(bytes);
    } else {
      body = await response.text();
    }
  }

  return {
    statusCode: response.status,
    headers,
    ...(cookies.length > 0 ? { cookies } : {}),
    body,
    isBase64Encoded: isBinary,
  };
}

async function serializeResponseToV1OrAlb(
  response: Response,
  isBinaryFn: (ct: string) => boolean,
  isAlb: boolean,
): Promise<ApiGatewayV1Result | AlbResult> {
  const cookies = extractResponseCookies(response.headers);
  const headers: Record<string, string> = {};
  const multiValueHeaders: Record<string, string[]> = {};

  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    headers[key] = value;
    multiValueHeaders[key] = [value];
  });
  if (cookies.length > 0) {
    multiValueHeaders["set-cookie"] = cookies;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const contentEncoding = response.headers.get("content-encoding");
  const isBinary = Boolean(contentEncoding) || isBinaryFn(contentType);

  let body = "";
  if (response.body !== null) {
    if (isBinary) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      body = encodeBase64(bytes);
    } else {
      body = await response.text();
    }
  }

  return {
    statusCode: response.status,
    ...(isAlb
      ? {
          statusDescription: `${response.status} ${response.statusText || "OK"}`,
        }
      : {}),
    headers,
    multiValueHeaders,
    body,
    isBase64Encoded: isBinary,
  };
}

function extractSqsQueueName(arn?: string): string {
  if (!arn) return "default";
  const parts = arn.split(":");
  return parts[parts.length - 1] || "default";
}

function extractEventBridgeTriggerName(event: EventBridgeEvent): string {
  const firstResource = event.resources?.[0];
  if (firstResource) {
    const slash = firstResource.lastIndexOf("/");
    if (slash !== -1 && slash + 1 < firstResource.length) {
      return firstResource.slice(slash + 1);
    }
  }
  return event["detail-type"] || event.source;
}

function createDeadlineAbortController(
  context: LambdaContext | undefined,
  bufferMs: number,
): {
  readonly controller?: AbortController;
  readonly deadlineMs?: number;
  readonly cleanup: () => void;
} {
  if (!context || typeof context.getRemainingTimeInMillis !== "function") {
    return { cleanup: () => {} };
  }
  const remaining = context.getRemainingTimeInMillis();
  if (!Number.isFinite(remaining) || remaining <= 0) {
    return { cleanup: () => {} };
  }
  const deadlineMs = Date.now() + remaining;
  const abortAfter = Math.max(1, remaining - bufferMs);
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      createServerlessError(
        "BUNEST_E065",
        `AWS Lambda invocation approached timeout (${remaining}ms remaining, buffer=${bufferMs}ms).`,
        { remainingMs: remaining, bufferMs },
      ),
    );
  }, abortAfter);
  return {
    controller,
    deadlineMs,
    cleanup: () => clearTimeout(timer),
  };
}

// ============================================================================
// Public AWS Lambda Handlers
// ============================================================================

/**
 * Creates a unified AWS Lambda handler supporting API Gateway v2 (HTTP API),
 * Lambda Function URLs, API Gateway v1 (REST API), ALB, SQS (with partial
 * batch failure reporting), and EventBridge / Scheduled Cron triggers.
 */
export function createLambdaHandler(
  entry: ServerlessEntryTarget,
  options: LambdaHandlerOptions = {},
): LambdaHandler {
  const {
    basePath,
    isBinaryMediaType,
    deadlineBufferMs = 500,
    scheduled: scheduledMap,
    queues: queuesMap,
    ...appOptions
  } = options;
  const host = createServerlessLifecycleHost(entry, appOptions);
  const isBinaryFn = isBinaryMediaType ?? defaultIsBinaryContentType;

  const handler = (async (
    event: LambdaEvent,
    lambdaCtx?: LambdaContext,
  ): Promise<LambdaResult> => {
    const { controller, deadlineMs, cleanup } = createDeadlineAbortController(
      lambdaCtx,
      deadlineBufferMs,
    );
    const ctx = createServerlessContext({
      platform: "aws-lambda",
      invocationId: lambdaCtx?.awsRequestId,
      env: runtimeAllEnv(),
      rawEvent: event,
      rawContext: lambdaCtx,
      deadlineMs,
      signal: controller?.signal,
    });

    try {
      return await host.runInvocation(
        ctx,
        async (app): Promise<LambdaResult> => {
          // 1. SQS Batch Trigger
          if (isSqsEvent(event)) {
            const queueName = extractSqsQueueName(
              event.Records[0]?.eventSourceARN,
            );
            const mapped = queuesMap?.[queueName] ?? queuesMap?.["*"];
            if (typeof mapped === "function") {
              const res = await mapped(event, app);
              return res ?? { batchItemFailures: [] };
            }
            const targetQueue = typeof mapped === "string" ? mapped : queueName;
            const messages: ServerlessQueueMessage[] = event.Records.map(
              (rec) => {
                let parsedBody: unknown = rec.body;
                try {
                  parsedBody = JSON.parse(rec.body);
                } catch {
                  // preserve raw string body
                }
                return {
                  id: rec.messageId,
                  body: parsedBody,
                  queue: targetQueue,
                  attributes: rec.attributes,
                  attempts: rec.attributes?.ApproximateReceiveCount
                    ? Number(rec.attributes.ApproximateReceiveCount)
                    : undefined,
                };
              },
            );
            const result = await dispatchQueueTrigger(
              app,
              targetQueue,
              messages,
            );
            return {
              batchItemFailures: result.failedItems.map((f) => ({
                itemIdentifier: f.id,
              })),
            };
          }

          // 2. EventBridge / Scheduled Cron Trigger
          if (isEventBridgeEvent(event)) {
            const triggerKey = extractEventBridgeTriggerName(event);
            const mapped =
              scheduledMap?.[triggerKey] ??
              scheduledMap?.[event["detail-type"]] ??
              scheduledMap?.["*"];
            if (typeof mapped === "function") {
              await mapped(event, app);
              return undefined;
            }
            const jobName = typeof mapped === "string" ? mapped : triggerKey;
            await dispatchCronTrigger(app, jobName, event);
            return undefined;
          }

          // 3. API Gateway v2 / Function URL
          if (isApiGatewayV2Event(event)) {
            const req = buildWebRequestFromV2(event, basePath);
            const res = await app.fetch(req);
            return serializeResponseToV2(res, isBinaryFn);
          }

          // 4. ALB or API Gateway v1
          const isAlb = isAlbEvent(event);
          const req = buildWebRequestFromV1OrAlb(event, basePath);
          const res = await app.fetch(req);
          return serializeResponseToV1OrAlb(res, isBinaryFn, isAlb);
        },
        { deferFlushToWaitUntil: false },
      );
    } finally {
      cleanup();
    }
  }) as LambdaHandler;

  Object.defineProperties(handler, {
    ready: { enumerable: true, value: host.ready },
    warmup: { enumerable: true, value: host.warmup },
    close: { enumerable: true, value: host.close },
    [Symbol.asyncDispose]: { value: () => host.close() },
  });

  return handler;
}

const STREAM_PRELUDE_DELIMITER = new Uint8Array(8); // 8 NUL bytes per AWS Lambda HTTP response streaming protocol

/**
 * Creates an AWS Lambda **Response Streaming** handler (for Lambda Function URLs,
 * SSE `@Sse()`, AI text streams, and large file downloads).
 *
 * Compatible with `awslambda.streamifyResponse(handler)` or custom runtime
 * streaming mode (`startLambdaRuntime(handler, { streaming: true })`).
 */
export function createLambdaStreamingHandler(
  entry: ServerlessEntryTarget,
  options: LambdaHandlerOptions = {},
): LambdaStreamingHandler {
  const { basePath, deadlineBufferMs = 500, ...appOptions } = options;
  const host = createServerlessLifecycleHost(entry, appOptions);

  const handler = (async (
    event: ApiGatewayV2Event | ApiGatewayV1Event | AlbEvent,
    responseStream: LambdaResponseStreamLike,
    lambdaCtx?: LambdaContext,
  ): Promise<void> => {
    const { controller, deadlineMs, cleanup } = createDeadlineAbortController(
      lambdaCtx,
      deadlineBufferMs,
    );
    const ctx = createServerlessContext({
      platform: "aws-lambda",
      invocationId: lambdaCtx?.awsRequestId,
      env: runtimeAllEnv(),
      rawEvent: event,
      rawContext: lambdaCtx,
      deadlineMs,
      signal: controller?.signal,
    });

    try {
      await host.runInvocation(
        ctx,
        async (app) => {
          const req = isApiGatewayV2Event(event)
            ? buildWebRequestFromV2(event, basePath)
            : buildWebRequestFromV1OrAlb(event, basePath);
          const res = await app.fetch(req);

          const cookies = extractResponseCookies(res.headers);
          const headers: Record<string, string> = {};
          res.headers.forEach((value, key) => {
            if (key.toLowerCase() === "set-cookie") return;
            headers[key] = value;
          });

          responseStream.setContentType?.(
            "application/vnd.awslambda.http-integration-response",
          );
          const prelude = JSON.stringify({
            statusCode: res.status,
            headers,
            ...(cookies.length > 0 ? { cookies } : {}),
          });
          responseStream.write(toUtf8Bytes(prelude));
          responseStream.write(STREAM_PRELUDE_DELIMITER);

          if (res.body) {
            const reader = res.body.getReader();
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0) {
                  responseStream.write(value);
                }
              }
            } finally {
              reader.releaseLock();
            }
          }
          responseStream.end();
        },
        { deferFlushToWaitUntil: false },
      );
    } finally {
      cleanup();
    }
  }) as LambdaStreamingHandler;

  Object.defineProperties(handler, {
    ready: { enumerable: true, value: host.ready },
    warmup: { enumerable: true, value: host.warmup },
    close: { enumerable: true, value: host.close },
    [Symbol.asyncDispose]: { value: () => host.close() },
  });

  return handler;
}

// ============================================================================
// Native AWS Lambda Custom Runtime API Loop (for `bun build --compile` bootstrap)
// ============================================================================

export interface LambdaRuntimeLoopOptions {
  /** Override `AWS_LAMBDA_RUNTIME_API` host:port (useful in tests). */
  readonly runtimeApi?: string;
  /** Enable AWS Lambda Response Streaming mode (`Lambda-Runtime-Function-Response-Mode: streaming`). */
  readonly streaming?: boolean;
  /** Optional custom `fetch` implementation (for tests). */
  readonly fetchImpl?: typeof fetch;
  /** Stop the loop after N invocations (for testing / bounded workers). */
  readonly maxInvocations?: number;
  /** AbortSignal to stop the runtime loop gracefully. */
  readonly signal?: AbortSignal;
}

/**
 * Runs the native AWS Lambda Custom Runtime API event loop (`2018-06-01`),
 * enabling a Bunest app compiled via `bun build --compile --bytecode` to run
 * directly as an AWS Lambda `bootstrap` executable with zero Lambda Layers.
 */
export async function startLambdaRuntime(
  handler: LambdaHandler | LambdaStreamingHandler,
  options: LambdaRuntimeLoopOptions = {},
): Promise<void> {
  const env = runtimeAllEnv();
  const runtimeApi = options.runtimeApi ?? env.AWS_LAMBDA_RUNTIME_API;
  if (!runtimeApi) {
    throw createServerlessError(
      "BUNEST_E064",
      "AWS_LAMBDA_RUNTIME_API environment variable is not set.",
    );
  }
  const baseUrl = runtimeApi.startsWith("http://") || runtimeApi.startsWith("https://")
    ? runtimeApi.replace(/\/+$/, "")
    : `http://${runtimeApi.replace(/\/+$/, "")}`;
  const fetchFn = options.fetchImpl ?? fetch;
  const maxInvocations = options.maxInvocations ?? Infinity;

  // Warm up during Lambda INIT phase so first invocation pays minimal latency
  try {
    await handler.warmup();
  } catch (err) {
    const errorObj = err instanceof Error ? err : new Error(String(err));
    await fetchFn(`${baseUrl}/2018-06-01/runtime/init/error`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "lambda-runtime-function-error-type": errorObj.name || "InitError",
      },
      body: JSON.stringify({
        errorMessage: errorObj.message,
        errorType: errorObj.name || "InitError",
        stackTrace: errorObj.stack?.split("\n") ?? [],
      }),
    }).catch(() => {});
    throw err;
  }

  let processed = 0;
  while (processed < maxInvocations && !options.signal?.aborted) {
    const nextRes = await fetchFn(
      `${baseUrl}/2018-06-01/runtime/invocation/next`,
      { signal: options.signal },
    );
    if (!nextRes.ok) {
      throw createServerlessError(
        "BUNEST_E064",
        `Lambda Runtime API /invocation/next returned HTTP ${nextRes.status}.`,
        { status: nextRes.status },
      );
    }

    const requestId = nextRes.headers.get("lambda-runtime-aws-request-id") ?? "";
    const deadlineHeader = nextRes.headers.get("lambda-runtime-deadline-ms");
    const deadlineMs = deadlineHeader ? Number(deadlineHeader) : undefined;
    const invokedArn = nextRes.headers.get("lambda-runtime-invoked-function-arn") ?? undefined;
    const event = (await nextRes.json()) as LambdaEvent;

    const lambdaCtx: LambdaContext = {
      awsRequestId: requestId,
      functionName: env.AWS_LAMBDA_FUNCTION_NAME,
      functionVersion: env.AWS_LAMBDA_FUNCTION_VERSION,
      invokedFunctionArn: invokedArn,
      memoryLimitInMB: env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE,
      logGroupName: env.AWS_LAMBDA_LOG_GROUP_NAME,
      logStreamName: env.AWS_LAMBDA_LOG_STREAM_NAME,
      getRemainingTimeInMillis:
        deadlineMs !== undefined && Number.isFinite(deadlineMs)
          ? () => Math.max(0, deadlineMs - Date.now())
          : undefined,
    };

    try {
      if (options.streaming) {
        const chunks: Uint8Array[] = [];
        let contentType = "application/vnd.awslambda.http-integration-response";
        const streamSink: LambdaResponseStreamLike = {
          setContentType(ct: string) {
            contentType = ct;
          },
          write(chunk: Uint8Array | string) {
            chunks.push(typeof chunk === "string" ? toUtf8Bytes(chunk) : chunk);
          },
          end() {},
        };
        await (handler as LambdaStreamingHandler)(
          event as ApiGatewayV2Event,
          streamSink,
          lambdaCtx,
        );
        const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        await fetchFn(
          `${baseUrl}/2018-06-01/runtime/invocation/${requestId}/response`,
          {
            method: "POST",
            headers: {
              "content-type": contentType,
              "lambda-runtime-function-response-mode": "streaming",
            },
            body: merged,
          },
        );
      } else {
        const result = await (handler as LambdaHandler)(event, lambdaCtx);
        await fetchFn(
          `${baseUrl}/2018-06-01/runtime/invocation/${requestId}/response`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(result ?? null),
          },
        );
      }
    } catch (err) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      await fetchFn(
        `${baseUrl}/2018-06-01/runtime/invocation/${requestId}/error`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "lambda-runtime-function-error-type": errorObj.name || "Error",
          },
          body: JSON.stringify({
            errorMessage: errorObj.message,
            errorType: errorObj.name || "Error",
            stackTrace: errorObj.stack?.split("\n") ?? [],
          }),
        },
      );
    }

    processed += 1;
  }
}
