/**
 * Curated ambient TypeScript declarations injected into Monaco Editor's
 * TypeScript Language Service (`addExtraLib`) so Playground users get full
 * VS Code IntelliSense, hover docs, signature help, and type checking for
 * `@bunest/*` APIs without needing a live filesystem.
 */
export const BUNEST_PLAYGROUND_DTS = `
declare global {
  interface ResponseConstructor {
    json(data: unknown, init?: ResponseInit): Response;
  }

  const process: {
    env: Record<string, string | undefined>;
    cwd(): string;
  };

  interface BunestJsxElement {
    readonly html: string;
    toString(): string;
  }

  function __jsx(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ): BunestJsxElement;
  const __Fragment: symbol;
  function h(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ): BunestJsxElement;

  namespace JSX {
    type Element = BunestJsxElement;
    interface ElementChildrenAttribute {
      children: {};
    }
    interface IntrinsicElements {
      [elemName: string]: Record<string, any>;
    }
  }
}

declare module "*.html" { const content: string; export default content; }
declare module "*.htm" { const content: string; export default content; }
declare module "*.css" { const content: string; export default content; }
declare module "*.scss" { const content: string; export default content; }
declare module "*.svg" { const content: string; export default content; }
declare module "*.sql" { const content: string; export default content; }
declare module "*.md" { const content: string; export default content; }
declare module "*.txt" { const content: string; export default content; }
declare module "*.yaml" { const content: string; export default content; }
declare module "*.yml" { const content: string; export default content; }
declare module "*.xml" { const content: string; export default content; }
declare module "*.graphql" { const content: string; export default content; }
declare module "*.gql" { const content: string; export default content; }
declare module "*.json" { const data: any; export default data; }
declare module "*.env" { const env: Record<string, string>; export default env; }

declare module "bunest/jsx" {
  export function h(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ): BunestJsxElement;
  export const createElement: typeof h;
  export const Fragment: symbol;
  /** Embeds raw trusted HTML inside a TSX tree. */
  export function raw(html: string): BunestJsxElement;
  export function renderToHtml(node: unknown): string;
  export function toHtmlResponse(node: unknown): Response;
}

declare module "@bunest/core" {
  export type Type<T = object> = new (...args: never[]) => T;
  export type Abstract<T = object> = abstract new (...args: never[]) => T;
  export type InjectionToken<T = unknown> = string | symbol | Type<T> | Abstract<T> | Function;

  export enum Scope {
    DEFAULT = "SINGLETON",
    SINGLETON = "SINGLETON",
    REQUEST = "REQUEST",
    TRANSIENT = "TRANSIENT",
  }

  export enum HttpStatus {
    OK = 200,
    CREATED = 201,
    ACCEPTED = 202,
    NO_CONTENT = 204,
    MOVED_PERMANENTLY = 301,
    FOUND = 302,
    SEE_OTHER = 303,
    NOT_MODIFIED = 304,
    TEMPORARY_REDIRECT = 307,
    PERMANENT_REDIRECT = 308,
    BAD_REQUEST = 400,
    UNAUTHORIZED = 401,
    FORBIDDEN = 403,
    NOT_FOUND = 404,
    METHOD_NOT_ALLOWED = 405,
    CONFLICT = 409,
    GONE = 410,
    PAYLOAD_TOO_LARGE = 413,
    UNPROCESSABLE_ENTITY = 422,
    TOO_MANY_REQUESTS = 429,
    INTERNAL_SERVER_ERROR = 500,
    NOT_IMPLEMENTED = 501,
    BAD_GATEWAY = 502,
    SERVICE_UNAVAILABLE = 503,
  }

  export interface ForwardReference<T = unknown> {
    forwardRef: () => T;
  }
  export function forwardRef<T = unknown>(fn: () => T): ForwardReference<T>;

  export interface ProviderClass {
    provide: InjectionToken;
    useClass: Type;
    scope?: Scope;
  }
  export interface ProviderValue {
    provide: InjectionToken;
    useValue: unknown;
  }
  export interface ProviderFactory {
    provide: InjectionToken;
    useFactory: (...args: any[]) => unknown;
    inject?: Array<InjectionToken | ForwardReference>;
    scope?: Scope;
  }
  export interface ProviderExisting {
    provide: InjectionToken;
    useExisting: InjectionToken;
  }
  export type Provider = Type | ProviderClass | ProviderValue | ProviderFactory | ProviderExisting;

  export interface DynamicModule extends ModuleMetadata {
    module: Type;
    global?: boolean;
  }

  export interface ModuleMetadata {
    imports?: Array<Type | DynamicModule | Promise<DynamicModule> | ForwardReference>;
    controllers?: Type[];
    providers?: Provider[];
    exports?: Array<InjectionToken | Provider | DynamicModule | ForwardReference>;
  }

  /** Declares a Bunest module with private-by-default DI encapsulation (ADR-007). */
  export function Module(metadata?: ModuleMetadata): ClassDecorator;
  /** Marks a module's exports as globally visible across the application. */
  export function Global(): ClassDecorator;

  export interface InjectableOptions {
    scope?: Scope;
    durable?: boolean;
  }
  /** Registers a class as an injectable DI provider. */
  export function Injectable(options?: InjectableOptions): ClassDecorator;
  /** Injects a provider by explicit token (string, symbol, or forwardRef). */
  export function Inject(token?: InjectionToken | ForwardReference): ParameterDecorator & PropertyDecorator;
  /** Marks a constructor dependency as optional. */
  export function Optional(): ParameterDecorator & PropertyDecorator;

  export interface ControllerOptions {
    path?: string | string[];
    host?: string | RegExp | Array<string | RegExp>;
    scope?: Scope;
    version?: string | string[];
    durable?: boolean;
    tag?: string;
    tags?: string[];
    apiExclude?: boolean;
    bearerAuth?: boolean | string;
    security?: string | string[];
    guards?: Array<CanActivate | Type<CanActivate>>;
    pipes?: Array<PipeTransform | Type<PipeTransform>>;
    interceptors?: Array<BunestInterceptor | Type<BunestInterceptor>>;
    filters?: Array<ExceptionFilter | Type<ExceptionFilter>>;
  }

  /**
   * Declares an HTTP controller. Supports unified inline options for OpenAPI tags,
   * guards, pipes, interceptors, filters, versioning, and host constraints.
   */
  export function Controller(): ClassDecorator;
  export function Controller(prefix: string | string[], options?: ControllerOptions): ClassDecorator;
  export function Controller(options: ControllerOptions): ClassDecorator;

  export interface RouteResponseOption {
    description?: string;
    type?: Type | [Type];
  }

  export interface RouteDecoratorOptions {
    path?: string | string[];
    status?: number;
    httpCode?: number;
    headers?: Record<string, string>;
    redirect?: string | { url: string; statusCode?: number };
    render?: string;
    version?: string | string[];
    guards?: Array<CanActivate | Type<CanActivate>>;
    pipes?: Array<PipeTransform | Type<PipeTransform>>;
    interceptors?: Array<BunestInterceptor | Type<BunestInterceptor>>;
    filters?: Array<ExceptionFilter | Type<ExceptionFilter>>;
    summary?: string;
    description?: string;
    operationId?: string;
    deprecated?: boolean;
    tag?: string;
    tags?: string[];
    apiExclude?: boolean;
    bearerAuth?: boolean | string;
    security?: string | string[];
    responses?: Record<number | string, string | RouteResponseOption>;
  }

  export interface HttpMethodDecorator {
    (): MethodDecorator;
    (path: string | string[], options?: RouteDecoratorOptions): MethodDecorator;
    (options: RouteDecoratorOptions): MethodDecorator;
  }

  export const Get: HttpMethodDecorator;
  export const Post: HttpMethodDecorator;
  export const Put: HttpMethodDecorator;
  export const Patch: HttpMethodDecorator;
  export const Delete: HttpMethodDecorator;
  export const Options: HttpMethodDecorator;
  export const Head: HttpMethodDecorator;
  export const All: HttpMethodDecorator;
  export const Sse: HttpMethodDecorator;

  export function HttpCode(statusCode: number): MethodDecorator;
  export function Header(name: string, value: string): MethodDecorator;
  export function Redirect(url?: string, statusCode?: number): MethodDecorator;
  export function SetMetadata<K = string, V = unknown>(metadataKey: K, metadataValue: V): ClassDecorator & MethodDecorator;

  export function Param(): ParameterDecorator;
  export function Param(property: string, ...pipes: Array<PipeTransform | Type<PipeTransform>>): ParameterDecorator;
  export function Param(...pipes: Array<PipeTransform | Type<PipeTransform>>): ParameterDecorator;
  export function Body(): ParameterDecorator;
  export function Body(property: string, ...pipes: Array<PipeTransform | Type<PipeTransform>>): ParameterDecorator;
  export function Body(...pipes: Array<PipeTransform | Type<PipeTransform>>): ParameterDecorator;
  export function Query(): ParameterDecorator;
  export function Query(property: string, ...pipes: Array<PipeTransform | Type<PipeTransform>>): ParameterDecorator;
  export function Query(...pipes: Array<PipeTransform | Type<PipeTransform>>): ParameterDecorator;
  export function Headers(property?: string): ParameterDecorator;
  export function Cookies(property?: string): ParameterDecorator;
  export function Req(): ParameterDecorator;
  export function Res(): ParameterDecorator;
  export function Ip(): ParameterDecorator;
  export function HostParam(property?: string): ParameterDecorator;

  export function UseGuards(...guards: Array<CanActivate | Type<CanActivate>>): ClassDecorator & MethodDecorator;
  export function UsePipes(...pipes: Array<PipeTransform | Type<PipeTransform>>): ClassDecorator & MethodDecorator;
  export function UseInterceptors(...interceptors: Array<BunestInterceptor | Type<BunestInterceptor>>): ClassDecorator & MethodDecorator;
  export function UseFilters(...filters: Array<ExceptionFilter | Type<ExceptionFilter>>): ClassDecorator & MethodDecorator;
  export function Catch(...exceptions: Array<Type<Error>>): ClassDecorator;

  export interface HttpArgumentsHost {
    getRequest<T = Request>(): T;
    getResponse<T = ResponseContext>(): T;
  }

  export interface ArgumentsHost {
    switchToHttp(): HttpArgumentsHost;
    getType<T extends string = string>(): T;
  }

  export interface ExecutionContext extends ArgumentsHost {
    getClass<T = Type>(): T;
    getHandler(): Function;
  }

  export interface CanActivate {
    canActivate(context: ExecutionContext): boolean | Promise<boolean>;
  }

  export interface CallHandler<T = unknown> {
    handle(): Promise<T>;
  }

  export interface BunestInterceptor<T = unknown, R = unknown> {
    intercept(context: ExecutionContext, next: CallHandler<T>): Promise<R>;
  }

  export interface ArgumentMetadata {
    readonly type: "body" | "query" | "param" | "custom" | "headers" | "cookies";
    readonly metatype?: Type;
    readonly data?: string;
  }

  export interface PipeTransform<T = unknown, R = unknown> {
    transform(value: T, metadata: ArgumentMetadata): R | Promise<R>;
  }

  export interface ExceptionFilter<T = unknown> {
    catch(exception: T, host: ArgumentsHost): unknown | Promise<unknown>;
  }

  export interface ResponseContext {
    status(code: number): this;
    header(name: string, value: string): this;
    appendHeader(name: string, value: string): this;
    json(data: unknown, status?: number): Response;
    text(data: string, status?: number): Response;
    html(data: string, status?: number): Response;
    redirect(url: string, status?: number): Response;
  }

  export interface RequestContext {
    readonly req: Request;
    readonly params: Record<string, string>;
    readonly query: URLSearchParams;
    readonly res: ResponseContext;
    readonly url: URL;
  }

  export class ParseIntPipe implements PipeTransform<string, number> {
    constructor(options?: { optional?: boolean; errorHttpStatusCode?: number });
    transform(value: string, metadata?: ArgumentMetadata): number;
  }
  export class ParseFloatPipe implements PipeTransform<string, number> {
    constructor(options?: { optional?: boolean });
    transform(value: string, metadata?: ArgumentMetadata): number;
  }
  export class ParseBoolPipe implements PipeTransform<string, boolean> {
    constructor(options?: { optional?: boolean });
    transform(value: string, metadata?: ArgumentMetadata): boolean;
  }
  export class ParseUUIDPipe implements PipeTransform<string, string> {
    constructor(options?: { version?: "3" | "4" | "5" | "7"; optional?: boolean });
    transform(value: string, metadata?: ArgumentMetadata): string;
  }
  export class DefaultValuePipe<T = unknown> implements PipeTransform<T | undefined, T> {
    constructor(defaultValue: T);
    transform(value: T | undefined): T;
  }

  export class HttpException extends Error {
    constructor(response: string | Record<string, unknown>, status: number);
    getStatus(): number;
    getResponse(): string | Record<string, unknown>;
  }
  export class BadRequestException extends HttpException { constructor(message?: string | Record<string, unknown>); }
  export class UnauthorizedException extends HttpException { constructor(message?: string | Record<string, unknown>); }
  export class ForbiddenException extends HttpException { constructor(message?: string | Record<string, unknown>); }
  export class NotFoundException extends HttpException { constructor(message?: string | Record<string, unknown>); }
  export class ConflictException extends HttpException { constructor(message?: string | Record<string, unknown>); }
  export class UnprocessableEntityException extends HttpException { constructor(message?: string | Record<string, unknown>); }
  export class InternalServerErrorException extends HttpException { constructor(message?: string | Record<string, unknown>); }

  export class Logger {
    constructor(context?: string);
    log(message: unknown, ...optionalParams: unknown[]): void;
    warn(message: unknown, ...optionalParams: unknown[]): void;
    error(message: unknown, ...optionalParams: unknown[]): void;
    debug(message: unknown, ...optionalParams: unknown[]): void;
  }

  export class Reflector {
    get<T = unknown>(key: unknown, target: object | Function): T | undefined;
    getAllAndOverride<T = unknown>(key: unknown, targets: Array<object | Function>): T | undefined;
    getAllAndMerge<T = unknown>(key: unknown, targets: Array<object | Function>): T;
  }

  export interface BunestMiddleware {
    use(req: Request, res: ResponseContext, next: () => Promise<Response | void>): Promise<Response | void> | Response | void;
  }

  export type MiddlewareFunction = (
    req: Request,
    res: ResponseContext,
    next: () => Promise<Response | void>,
  ) => unknown;

  export interface MiddlewareConsumer {
    apply(...middleware: Array<Type<BunestMiddleware> | MiddlewareFunction | ((req: Request, res: any, next: () => Promise<Response | void>) => unknown)>): {
      exclude(...routes: Array<string | { path: string; method?: string }>): {
        forRoutes(...routes: Array<string | Type | { path: string; method?: string }>): MiddlewareConsumer;
      };
      forRoutes(...routes: Array<string | Type | { path: string; method?: string }>): MiddlewareConsumer;
    };
  }

  export interface BunestModule {
    configure(consumer: MiddlewareConsumer): void;
  }

  export interface BunestApplication {
    setGlobalPrefix(prefix: string): this;
    enableCors(options?: boolean | Record<string, unknown>): this;
    use(...middleware: MiddlewareFunction[]): this;
    useGlobalPipes(...pipes: PipeTransform[]): this;
    useGlobalGuards(...guards: CanActivate[]): this;
    useGlobalInterceptors(...interceptors: BunestInterceptor[]): this;
    useGlobalFilters(...filters: ExceptionFilter[]): this;
    init(): Promise<this>;
    listen(port?: number, hostname?: string): Promise<unknown>;
    close(): Promise<void>;
    get<T>(token: InjectionToken<T>): T;
    handleRequest(request: Request): Promise<Response>;
  }

  export interface FunctionalRouteContext {
    readonly req: Request;
    readonly params: Record<string, string>;
    readonly query: Record<string, string>;
    readonly res: ResponseContext;
  }

  export interface RouteBuilder {
    get(path: string, handler: (ctx: FunctionalRouteContext) => unknown | Promise<unknown>): RouteBuilder;
    post(path: string, handler: (ctx: FunctionalRouteContext) => unknown | Promise<unknown>): RouteBuilder;
    put(path: string, handler: (ctx: FunctionalRouteContext) => unknown | Promise<unknown>): RouteBuilder;
    patch(path: string, handler: (ctx: FunctionalRouteContext) => unknown | Promise<unknown>): RouteBuilder;
    delete(path: string, handler: (ctx: FunctionalRouteContext) => unknown | Promise<unknown>): RouteBuilder;
    group(prefix: string, callback: (r: RouteBuilder) => void): RouteBuilder;
  }

  export function defineRoutes(configure: (r: RouteBuilder) => void): unknown;
  export function defineRoutes(prefix: string, configure: (r: RouteBuilder) => void): unknown;

  export class BunestFactory {
    static create(module: Type | DynamicModule, options?: Record<string, unknown>): Promise<BunestApplication>;
    static createRoutes(routes: unknown, options?: Record<string, unknown>): Promise<BunestApplication>;
  }
}

declare module "@bunest/validation" {
  import type { PipeTransform, Type } from "@bunest/core";

  export interface PropOptions {
    type?: "string" | "number" | "integer" | "boolean" | "array" | "object" | Type;
    optional?: boolean;
    nullable?: boolean;
    coerce?: boolean;
    minLength?: number;
    maxLength?: number;
    min?: number;
    max?: number;
    pattern?: RegExp | string;
    email?: boolean;
    url?: boolean;
    uuid?: boolean;
    enum?: readonly (string | number)[];
    default?: unknown;
    description?: string;
    example?: unknown;
    message?: string;
  }

  /** Unified single decorator for DTO validation, coercion, and OpenAPI 3.1 schema generation. */
  export function Prop(options?: PropOptions): PropertyDecorator;

  export interface ValidationPipeOptions {
    whitelist?: boolean;
    forbidNonWhitelisted?: boolean;
    transform?: boolean;
    disableErrorMessages?: boolean;
    skipMissingProperties?: boolean;
  }

  export class ValidationPipe implements PipeTransform {
    constructor(options?: ValidationPipeOptions);
    transform(value: unknown, metadata?: unknown): Promise<unknown>;
  }

  export function IsString(options?: { message?: string }): PropertyDecorator;
  export function IsNumber(options?: { message?: string }): PropertyDecorator;
  export function IsInt(options?: { message?: string }): PropertyDecorator;
  export function IsBoolean(options?: { message?: string }): PropertyDecorator;
  export function IsEmail(options?: { message?: string }): PropertyDecorator;
  export function IsOptional(): PropertyDecorator;
  export function IsArray(options?: { message?: string }): PropertyDecorator;
  export function IsIn(values: readonly unknown[], options?: { message?: string }): PropertyDecorator;
  export function MinLength(min: number, options?: { message?: string }): PropertyDecorator;
  export function MaxLength(max: number, options?: { message?: string }): PropertyDecorator;
  export function Min(min: number, options?: { message?: string }): PropertyDecorator;
  export function Max(max: number, options?: { message?: string }): PropertyDecorator;
}

declare module "@bunest/swagger" {
  import type { BunestApplication, Type } from "@bunest/core";

  export class DocumentBuilder {
    setTitle(title: string): this;
    setDescription(description: string): this;
    setVersion(version: string): this;
    addTag(name: string, description?: string): this;
    addBearerAuth(options?: Record<string, unknown>, name?: string): this;
    addServer(url: string, description?: string): this;
    build(): Record<string, unknown>;
  }

  export class SwaggerModule {
    static createDocument(app: BunestApplication, config: Record<string, unknown>, options?: Record<string, unknown>): Record<string, unknown>;
    static setup(path: string, app: BunestApplication, document: Record<string, unknown>): void;
  }

  export function ApiTags(...tags: string[]): ClassDecorator & MethodDecorator;
  export function ApiOperation(options: { summary?: string; description?: string; deprecated?: boolean }): MethodDecorator;
  export function ApiProperty(options?: Record<string, unknown>): PropertyDecorator;
  export function ApiPropertyOptional(options?: Record<string, unknown>): PropertyDecorator;
  export function ApiResponse(options: { status?: number; description?: string; type?: Type }): MethodDecorator;
  export function ApiBearerAuth(name?: string): ClassDecorator & MethodDecorator;
}

declare module "@bunest/observability/devtools" {
  import type { BunestApplication, DynamicModule } from "@bunest/core";

  export class DevtoolsService {
    getGraph(app: BunestApplication): Record<string, unknown>;
  }

  export class DevtoolsModule {
    static register(options?: Record<string, unknown>): DynamicModule;
  }
}

declare module "@bunest/cache" {
  import type { DynamicModule } from "@bunest/core";
  export class CacheManager {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set<T = unknown>(key: string, value: T, ttlMs?: number): Promise<void>;
    del(key: string): Promise<void>;
    reset(): Promise<void>;
  }
  export class CacheModule {
    static register(options?: { ttl?: number; max?: number; isGlobal?: boolean }): DynamicModule;
  }
}

declare module "@bunest/messaging" {
  import type { DynamicModule } from "@bunest/core";
  export class EventEmitter2 {
    emit(event: string | symbol, ...values: unknown[]): boolean;
    emitAsync(event: string | symbol, ...values: unknown[]): Promise<unknown[]>;
  }
  export function OnEvent(event: string | symbol): MethodDecorator;
  export class EventEmitterModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
}

declare module "@bunest/security" {
  import type { CanActivate, DynamicModule } from "@bunest/core";
  export class JwtService {
    constructor(options?: { secret?: string; expiresIn?: string | number });
    sign(payload: Record<string, unknown>, options?: Record<string, unknown>): Promise<string>;
    verify<T = Record<string, unknown>>(token: string, options?: Record<string, unknown>): Promise<T>;
    decode<T = Record<string, unknown>>(token: string): T | null;
  }
  export class JwtModule {
    static register(options?: Record<string, unknown>): DynamicModule;
  }
  export class ThrottlerModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export class ThrottlerGuard implements CanActivate {
    canActivate(context: unknown): boolean | Promise<boolean>;
  }
  export function Throttle(options: Record<string, unknown>): ClassDecorator & MethodDecorator;
  export function SkipThrottle(skip?: boolean): ClassDecorator & MethodDecorator;
  export function Roles(...roles: string[]): ClassDecorator & MethodDecorator;
  export function Public(): ClassDecorator & MethodDecorator;
}

declare module "@bunest/resilience" {
  import type { DynamicModule } from "@bunest/core";
  export class ResilienceModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export function Retry(options?: { maxAttempts?: number; delayMs?: number }): MethodDecorator;
  export function Timeout(ms: number): MethodDecorator;
  export function CircuitBreaker(options?: Record<string, unknown>): MethodDecorator;
  export function Idempotent(options?: Record<string, unknown>): MethodDecorator;
}

declare module "@bunest/graphql" {
  import type { DynamicModule, Type } from "@bunest/core";
  export class GraphQLModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export function Resolver(of?: () => Type): ClassDecorator;
  export function ObjectType(name?: string): ClassDecorator;
  export function InputType(name?: string): ClassDecorator;
  export function Field(typeFn?: () => unknown, options?: Record<string, unknown>): PropertyDecorator & MethodDecorator;
  export function Query(typeFn: () => unknown, options?: Record<string, unknown>): MethodDecorator;
  export function Mutation(typeFn: () => unknown, options?: Record<string, unknown>): MethodDecorator;
  export function Args(name?: string, options?: Record<string, unknown>): ParameterDecorator;
  export const Int: unique symbol;
  export const Float: unique symbol;
  export const ID: unique symbol;
}

declare module "@bunest/observability" {
  import type { DynamicModule } from "@bunest/core";
  export function Span(options?: string | { name?: string; kind?: string }): ClassDecorator & MethodDecorator;
  export class HealthModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export class MetricsModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
}

declare module "@bunest/mail" {
  import type { DynamicModule } from "@bunest/core";
  export class MailModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export class MailerService {
    sendMail(options: { to: string; subject: string; text?: string; html?: string }): Promise<unknown>;
  }
}

declare module "@bunest/storage" {
  import type { DynamicModule } from "@bunest/core";
  export class StorageModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export class StorageService {
    put(key: string, body: string | Uint8Array): Promise<void>;
    get(key: string): Promise<Uint8Array | null>;
    delete(key: string): Promise<void>;
  }
}

declare module "@bunest/workflows" {
  import type { DynamicModule } from "@bunest/core";
  export class WorkflowsModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export function Workflow(name?: string): ClassDecorator;
  export function Step(name?: string): MethodDecorator;
}

declare module "@bunest/ai" {
  import type { DynamicModule } from "@bunest/core";
  export class AiModule {
    static forRoot(options?: Record<string, unknown>): DynamicModule;
  }
  export class FakeModel {
    constructor(options?: Record<string, unknown>);
  }
  export class AiService {
    generateText(options: Record<string, unknown>): Promise<{ text: string }>;
  }
}

declare module "@bunest/testing" {
  import type { BunestApplication, ModuleMetadata } from "@bunest/core";
  export class Test {
    static createTestingModule(metadata: ModuleMetadata): {
      compile(): Promise<{ createBunestApplication(): Promise<BunestApplication>; get<T>(token: unknown): T }>;
    };
  }
}

declare const process: {
  readonly env: Record<string, string | undefined>;
};

declare const EDGE_KV: {
  get(key: string): Promise<string | null>;
  getJson<T = unknown>(key: string): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string; expiration?: number }> }>;
};

declare const EDGE_CACHE: {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete(request: Request | string): Promise<boolean>;
};

declare function waitUntil(promise: Promise<unknown>): void;

declare function __jsx(
  tag: string | ((props: Record<string, unknown>) => unknown),
  props: Record<string, unknown> | null,
  ...children: unknown[]
): { readonly __bunestJsx: true; readonly html: string };

declare const __Fragment: unique symbol;

declare namespace JSX {
  type Element = { readonly __bunestJsx: true; readonly html: string };
  interface IntrinsicElements {
    [elemName: string]: Record<string, unknown>;
  }
}

declare module "*.css" {
  const css: string;
  export default css;
}
declare module "*.html" {
  const html: string;
  export default html;
}
declare module "*.sql" {
  const sql: string;
  export default sql;
}
declare module "*.md" {
  const md: string;
  export default md;
}
declare module "*.gql" {
  const gql: string;
  export default gql;
}
declare module "*.graphql" {
  const graphql: string;
  export default graphql;
}
`;
