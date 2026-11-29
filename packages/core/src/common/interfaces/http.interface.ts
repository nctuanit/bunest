import type {
  RequestMethod,
  RouteHttpMethod,
  Scope,
} from "../enums/scope.enum";
import type {
  ExceptionFilterLike,
  ExecutionContext,
  GuardLike,
  InterceptorLike,
} from "./pipeline.interface";
import type { StandardSchemaV1 } from "./standard-schema.interface";
import type { InjectionToken, Type } from "./type.interface";
import type { VersionValue } from "./versioning.interface";

export interface UploadedFileInfo {
  readonly fieldname: string;
  readonly originalname: string;
  readonly encoding?: string;
  readonly mimetype: string;
  readonly size: number;
  readonly buffer: Uint8Array;
  readonly file: File;
  /**
   * Returns a Web `ReadableStream<Uint8Array>` over the uploaded file bytes.
   */
  readonly stream?: () => ReadableStream<Uint8Array>;
}

export type ParameterSource =
  | "body"
  | "rawBody"
  | "query"
  | "param"
  | "header"
  | "request"
  | "response"
  | "next"
  | "ip"
  | "hostParam"
  | "cookies"
  | "signedCookies"
  | "session"
  | "sseSignal"
  | "uploadedFile"
  | "uploadedFiles"
  | "custom";

export type Paramtype =
  | "body"
  | "query"
  | "param"
  | "custom"
  | "header"
  | "cookies"
  | "signedCookies"
  | "session"
  | "uploadedFile"
  | "uploadedFiles"
  | "hostParam";

export type ParamData = object | string | number;

export type ParamDecoratorEnhancer = ParameterDecorator;

export interface ParameterDecoratorOptions {
  readonly schema?: StandardSchemaV1;
  readonly property?: string;
  readonly pipes?: PipeLike[];
}

export interface ResponseDecoratorOptions {
  /**
   * Accepted for NestJS drop-in compatibility. Bunest's `@Res()` (`ResponseContext`)
   * always supports returning serialized values without disabling the framework pipeline.
   * @default true
   */
  passthrough?: boolean;
}

export interface RequestMappingMetadata extends RouteDecoratorOptions {
  method?: RequestMethod | RouteHttpMethod;
}

export interface RouteParamMetadata {
  index: number;
  data?: ParamData;
}

export interface HttpRedirectResponse {
  url: string;
  statusCode?: number;
}

export interface PlainLiteralObject {
  [key: string]: unknown;
}

export type RawBodyRequest<T = Request> = T & {
  rawBody?: Uint8Array | Buffer;
};

export interface SseOptions {
  /**
   * HTTP request method of the SSE route.
   * @default RequestMethod.GET
   */
  method?: RequestMethod | RouteHttpMethod;
  /**
   * Maximum number of pending event characters buffered before disconnecting
   * a slow client (`0` or `Infinity` disables the limit).
   * @default 4_194_304 (4 MiB)
   */
  maxPendingDataLength?: number;
  /**
   * Per-request idle timeout in seconds applied via `server.timeout(req, seconds)`.
   * Defaults to `0` (disabled) so `Bun.serve`'s default 10s `idleTimeout` never
   * drops long-lived SSE streams.
   * @default 0
   */
  idleTimeoutSeconds?: number;
}

export interface ArgumentMetadata {
  readonly type: Paramtype;
  readonly metatype?: Type<unknown> | Function;
  readonly data?: string;
  readonly schema?: StandardSchemaV1<unknown, unknown>;
}

export interface PipeTransform<T = any, R = any> {
  transform(value: T, metadata: ArgumentMetadata): R | Promise<R>;
}

export type PipeLike = PipeTransform | Type<PipeTransform>;

export type CustomParamFactory<
  TData = any,
  TContext = ExecutionContext,
  TResult = any,
> = (data: TData, ctx: TContext) => TResult | Promise<TResult>;

export interface ParameterMetadata {
  readonly index: number;
  readonly source: ParameterSource;
  readonly key?: string;
  readonly data?: unknown;
  readonly pipes?: readonly PipeLike[];
  readonly metatype?: Function;
  readonly factory?: CustomParamFactory;
  readonly schema?: StandardSchemaV1;
  readonly passthrough?: boolean;
}

export interface HeaderMetadata {
  readonly name: string;
  readonly value: string;
}

export interface RedirectMetadata {
  readonly url: string;
  readonly statusCode?: number;
}

/**
 * OpenAPI security requirement map (`{ [schemeName]: scopes }`) bridged to `@bunest/swagger`.
 */
export type RouteSecurityRequirement = Readonly<
  Record<string, readonly string[]>
>;

/**
 * Flexible OpenAPI security requirement input accepted by `@Controller` and HTTP route decorators:
 * - Scheme name string (e.g. `"bearer"`, `"api-key"`) -> `{ [name]: [] }`
 * - Security requirement object (e.g. `{ oauth2: ["read:todos"] }`)
 * - Array of scheme names / requirement objects
 */
export type RouteSecurityInput =
  | string
  | RouteSecurityRequirement
  | readonly (string | RouteSecurityRequirement)[];

/**
 * Type reference input accepted inside inline `responses` definitions and bridged to `@bunest/swagger`.
 */
export type RouteResponseTypeInput =
  | Type<unknown>
  | Function
  | readonly [Function]
  | string
  | (() => Type<unknown> | Function | readonly [Function]);

/**
 * Inline OpenAPI response definition accepted inside `RouteDecoratorOptions["responses"]`
 * and bridged to `@bunest/swagger` without adding any runtime dependency from `@bunest/core`.
 */
export interface RouteResponseOption {
  readonly description?: string;
  readonly summary?: string;
  readonly type?: RouteResponseTypeInput;
  readonly isArray?: boolean;
  readonly nullable?: boolean;
  readonly standardSchema?: StandardSchemaV1;
  readonly schema?: Readonly<Record<string, unknown>>;
  readonly contentType?: string;
  readonly example?: unknown;
  readonly examples?: Readonly<
    Record<string, { readonly summary: string; readonly value: unknown }>
  >;
  readonly headers?: Readonly<Record<string, unknown>>;
  readonly content?: Readonly<Record<string, unknown>>;
  readonly links?: Readonly<Record<string, unknown>>;
}

/**
 * Status-keyed OpenAPI response definitions map (e.g. `{ 404: "Todo not found", 200: { description: "OK", type: Todo } }`).
 */
export interface RouteResponsesMap {
  readonly [status: number]: string | RouteResponseOption | undefined;
  readonly default?: string | RouteResponseOption;
  readonly "1XX"?: string | RouteResponseOption;
  readonly "2XX"?: string | RouteResponseOption;
  readonly "3XX"?: string | RouteResponseOption;
  readonly "4XX"?: string | RouteResponseOption;
  readonly "5XX"?: string | RouteResponseOption;
}

/**
 * Unified inline route configuration options accepted by `@Get`, `@Post`, `@Put`, `@Patch`,
 * `@Delete`, `@Options`, `@Head`, `@All`, `@Search`, `@Propfind`, `@Proppatch`, `@Mkcol`,
 * `@Copy`, `@Move`, `@Lock`, `@Unlock`, `@QueryMethod`, `@RequestMapping`, and `@Sse`.
 */
export interface RouteDecoratorOptions {
  /** Route path (or array of paths) relative to the controller prefix. Defaults to `""`. */
  path?: string | string[];
  /**
   * Default HTTP response status code (shorthand alias for `httpCode`, equivalent to `@HttpCode(...)`).
   * If both `httpCode` and `status` are provided, `httpCode` takes precedence.
   */
  status?: number;
  /**
   * Default HTTP response status code (equivalent to `@HttpCode(...)`).
   * Takes precedence over `status` when both are provided.
   */
  httpCode?: number;
  /** Static response headers (equivalent to stacked `@Header(name, value)`). */
  headers?: Readonly<Record<string, string>>;
  /** HTTP redirect target URL or `{ url, statusCode }` (equivalent to `@Redirect(...)`). */
  redirect?: string | RedirectMetadata;
  /** View template name to render (equivalent to `@Render(template)`). */
  render?: string;
  /** Route API version(s) (equivalent to `@Version(...)`). */
  version?: VersionValue;
  /** Route-level guards (equivalent to `@UseGuards(...guards)`). */
  guards?: readonly GuardLike[];
  /** Route-level pipes (equivalent to `@UsePipes(...pipes)`). */
  pipes?: readonly PipeLike[];
  /** Route-level interceptors (equivalent to `@UseInterceptors(...interceptors)`). */
  interceptors?: readonly InterceptorLike[];
  /** Route-level exception filters (equivalent to `@UseFilters(...filters)`). */
  filters?: readonly ExceptionFilterLike[];
  /** OpenAPI operation summary (equivalent to `@ApiOperation({ summary })`). */
  summary?: string;
  /** OpenAPI operation description (equivalent to `@ApiOperation({ description })`). */
  description?: string;
  /** Explicit OpenAPI `operationId` (equivalent to `@ApiOperation({ operationId })`). */
  operationId?: string;
  /** Marks the operation as deprecated in OpenAPI (equivalent to `@ApiOperation({ deprecated })`). */
  deprecated?: boolean;
  /** Shorthand single OpenAPI tag for this route (merged with `tags`, deduplicated). */
  tag?: string;
  /** OpenAPI tags for this route (equivalent to `@ApiTags(...tags)`). */
  tags?: readonly string[];
  /** Excludes this route from generated OpenAPI documents (equivalent to `@ApiExcludeEndpoint()`). */
  apiExclude?: boolean;
  /**
   * Attaches OpenAPI Bearer authentication security requirement to this route
   * (`true` -> `"bearer"`, or a custom security scheme name string).
   */
  bearerAuth?: boolean | string;
  /** OpenAPI security requirement(s) for this route (equivalent to `@ApiSecurity(...)`). */
  security?: RouteSecurityInput;
  /**
   * OpenAPI response definitions keyed by status code or `"default"`
   * (e.g. `{ 404: "Todo not found", 200: { description: "Found", type: Todo } }`).
   */
  responses?: RouteResponsesMap;
}

/**
 * Combined options accepted by `@Sse(...)`, unifying NestJS v12 `SseOptions`
 * with inline route enhancers and OpenAPI documentation fields.
 */
export interface SseRouteOptions
  extends SseOptions, Omit<RouteDecoratorOptions, "redirect" | "render"> {}

/**
 * Signature shared by all HTTP route method decorators (`@Get`, `@Post`, `@Put`, `@Patch`,
 * `@Delete`, `@Options`, `@Head`, `@All`, `@Search`, WebDAV verbs, and `@QueryMethod`).
 */
export interface RouteMethodDecorator {
  (path?: string | string[]): MethodDecorator;
  (options: RouteDecoratorOptions): MethodDecorator;
  (
    path: string | string[],
    options?: Omit<RouteDecoratorOptions, "path">,
  ): MethodDecorator;
}

export interface ControllerOptions {
  path?: string | string[];
  host?: string | RegExp | Array<string | RegExp>;
  scope?: Scope;
  version?: VersionValue;
  durable?: boolean;
  /** Shorthand single OpenAPI tag (merged with `tags`, deduplicated). */
  tag?: string;
  /** OpenAPI tags applied to every operation on this controller (equivalent to `@ApiTags(...)`). */
  tags?: readonly string[];
  /** Excludes this controller from generated OpenAPI documents (equivalent to `@ApiExcludeController()`). */
  apiExclude?: boolean;
  /**
   * Attaches OpenAPI Bearer authentication security requirement to all routes
   * on this controller (`true` -> `"bearer"`, or a custom security scheme name string).
   */
  bearerAuth?: boolean | string;
  /** OpenAPI security requirement(s) applied to all routes on this controller (equivalent to `@ApiSecurity(...)`). */
  security?: RouteSecurityInput;
  /** Controller-level guards (equivalent to `@UseGuards(...guards)`). */
  guards?: readonly GuardLike[];
  /** Controller-level pipes (equivalent to `@UsePipes(...pipes)`). */
  pipes?: readonly PipeLike[];
  /** Controller-level interceptors (equivalent to `@UseInterceptors(...interceptors)`). */
  interceptors?: readonly InterceptorLike[];
  /** Controller-level exception filters (equivalent to `@UseFilters(...filters)`). */
  filters?: readonly ExceptionFilterLike[];
}

export interface ControllerMetadata {
  readonly path: string | string[];
  readonly host?: string | RegExp | Array<string | RegExp>;
  readonly scope?: Scope;
  readonly version?: VersionValue;
  readonly durable?: boolean;
}

export interface RouteMethodMetadata {
  readonly method: RouteHttpMethod;
  readonly path: string | string[];
  readonly handlerKey: string | symbol;
  readonly isSse?: boolean;
  readonly sseOptions?: SseOptions;
}

export interface RouteMetadata {
  readonly method: RouteHttpMethod;
  readonly path: string;
  readonly controller: Type<unknown>;
  readonly handlerKey: string | symbol;
  readonly parameters: readonly ParameterMetadata[];
  readonly httpCode?: number;
  readonly headers?: readonly HeaderMetadata[];
  readonly redirect?: RedirectMetadata;
  readonly renderTemplate?: string;
  readonly isSse?: boolean;
  readonly sseOptions?: SseOptions;
  readonly version?: VersionValue;
}

export interface RouteDefinition extends RouteMetadata {
  readonly fullPath: string;
  readonly controllerToken?: InjectionToken;
}
