import { METADATA_KEYS } from "../constants/metadata-keys";
import { RequestMethod, type RouteHttpMethod } from "../enums/scope.enum";
import type {
  ControllerMetadata,
  ControllerOptions,
  HeaderMetadata,
  PipeLike,
  RedirectMetadata,
  RequestMappingMetadata,
  RouteDecoratorOptions,
  RouteMethodDecorator,
  RouteMethodMetadata,
  RouteResponsesMap,
  RouteSecurityInput,
  RouteSecurityRequirement,
  SseOptions,
  SseRouteOptions,
} from "../interfaces/http.interface";
import type {
  ExceptionFilterLike,
  GuardLike,
  InterceptorLike,
} from "../interfaces/pipeline.interface";
import type { VersionValue } from "../interfaces/versioning.interface";
import { DecoratorRegistry } from "../metadata/decorator-registry";
import { MetadataRegistry } from "../metadata/metadata-registry";
import { ternaryFor } from "../utils/ternary.util";
import { isArray } from "../utils/type-guards.util";
import { attachAutoLogger } from "./core.decorators";
import { validateEnhancerItem } from "./enhancers.decorators";

// Zero-dep cross-package metadata bridges read by `@bunest/swagger` (preserves acyclic package DAG)
const SWAGGER_API_TAGS_KEY = Symbol.for("bunest:swagger:api_tags");
const SWAGGER_API_OPERATION_KEY = Symbol.for("bunest:swagger:api_operation");
const SWAGGER_API_RESPONSES_KEY = Symbol.for("bunest:swagger:api_responses");
const SWAGGER_API_SECURITY_KEY = Symbol.for("bunest:swagger:api_security");
const SWAGGER_API_EXCLUDE_CONTROLLER_KEY = Symbol.for(
  "bunest:swagger:api_exclude_controller",
);
const SWAGGER_API_EXCLUDE_ENDPOINT_KEY = Symbol.for(
  "bunest:swagger:api_exclude_endpoint",
);

interface InlineEnhancerOptions {
  readonly guards?: readonly GuardLike[];
  readonly pipes?: readonly PipeLike[];
  readonly interceptors?: readonly InterceptorLike[];
  readonly filters?: readonly ExceptionFilterLike[];
}

function validateInlineEnhancers(
  decoratorName: string,
  options?: InlineEnhancerOptions,
): void {
  if (!options) return;
  if (options.guards) {
    for (let i = 0; i < options.guards.length; i++) {
      validateEnhancerItem(`${decoratorName}({ guards })`, "canActivate", options.guards[i]);
    }
  }
  if (options.pipes) {
    for (let i = 0; i < options.pipes.length; i++) {
      validateEnhancerItem(`${decoratorName}({ pipes })`, "transform", options.pipes[i]);
    }
  }
  if (options.interceptors) {
    for (let i = 0; i < options.interceptors.length; i++) {
      validateEnhancerItem(
        `${decoratorName}({ interceptors })`,
        "intercept",
        options.interceptors[i],
      );
    }
  }
  if (options.filters) {
    for (let i = 0; i < options.filters.length; i++) {
      validateEnhancerItem(`${decoratorName}({ filters })`, "catch", options.filters[i]);
    }
  }
}

function applyEnhancerMetadata(
  dest: object,
  options?: InlineEnhancerOptions,
): void {
  if (!options) return;
  if (options.guards && options.guards.length > 0) {
    MetadataRegistry.prependOwnArray<GuardLike>(
      METADATA_KEYS.GUARDS,
      options.guards,
      dest,
    );
  }
  if (options.pipes && options.pipes.length > 0) {
    MetadataRegistry.prependOwnArray<PipeLike>(
      METADATA_KEYS.PIPES,
      options.pipes,
      dest,
    );
  }
  if (options.interceptors && options.interceptors.length > 0) {
    MetadataRegistry.prependOwnArray<InterceptorLike>(
      METADATA_KEYS.INTERCEPTORS,
      options.interceptors,
      dest,
    );
  }
  if (options.filters && options.filters.length > 0) {
    MetadataRegistry.prependOwnArray<ExceptionFilterLike>(
      METADATA_KEYS.EXCEPTION_FILTERS,
      options.filters,
      dest,
    );
  }
}

function collectNormalizedTags(
  tag?: string,
  tags?: readonly string[],
): string[] {
  const result: string[] = [];
  const add = (value: string | undefined) => {
    if (typeof value === "string" && value.length > 0 && !result.includes(value)) {
      result.push(value);
    }
  };
  add(tag);
  if (tags) {
    for (let i = 0; i < tags.length; i++) {
      add(tags[i]);
    }
  }
  return result;
}

function cloneSecurityRequirement(
  req: RouteSecurityRequirement,
): Record<string, string[]> {
  const cloned: Record<string, string[]> = {};
  for (const [scheme, scopes] of Object.entries(req)) {
    cloned[scheme] = [...scopes];
  }
  return cloned;
}

function normalizeSecurityInputs(
  bearerAuth?: boolean | string,
  security?: RouteSecurityInput,
): Record<string, string[]>[] {
  const entries: Record<string, string[]>[] = [];
  const seen = new Set<string>();
  const pushUnique = (entry: Record<string, string[]>) => {
    const key = JSON.stringify(entry);
    if (!seen.has(key)) {
      seen.add(key);
      entries.push(entry);
    }
  };

  if (bearerAuth === true) {
    pushUnique({ bearer: [] });
  } else if (typeof bearerAuth === "string" && bearerAuth.length > 0) {
    pushUnique({ [bearerAuth]: [] });
  }

  if (security !== undefined) {
    const items = Array.isArray(security) ? security : [security];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (typeof item === "string") {
        if (item.length > 0) {
          pushUnique({ [item]: [] });
        }
      } else if (item && typeof item === "object") {
        pushUnique(cloneSecurityRequirement(item));
      }
    }
  }

  return entries;
}

function applySecurityMetadata(
  dest: object,
  bearerAuth?: boolean | string,
  security?: RouteSecurityInput,
): void {
  const entries = normalizeSecurityInputs(bearerAuth, security);
  if (entries.length === 0) return;

  const existing =
    MetadataRegistry.getOwn<readonly Record<string, string[]>[]>(
      SWAGGER_API_SECURITY_KEY,
      dest,
    ) ?? [];
  const existingKeys = new Set(existing.map((e) => JSON.stringify(e)));
  const toAdd = entries.filter((e) => !existingKeys.has(JSON.stringify(e)));
  if (toAdd.length > 0) {
    MetadataRegistry.appendOwnArray<Record<string, string[]>>(
      SWAGGER_API_SECURITY_KEY,
      toAdd,
      dest,
    );
  }
}

function normalizeRouteResponses(
  responses: RouteResponsesMap,
): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (const [rawStatus, spec] of Object.entries(responses)) {
    if (spec === undefined) continue;
    const status = /^\d+$/.test(rawStatus) ? Number(rawStatus) : rawStatus;
    if (typeof spec === "string") {
      entries.push({ status, description: spec });
    } else {
      entries.push({ ...spec, status });
    }
  }
  return entries;
}

function applyRouteOptions(
  handlerFn: Function,
  routeOptions?: RouteDecoratorOptions,
): void {
  if (!routeOptions) return;

  // HTTP status code (explicit `@HttpCode(...)` always takes precedence regardless of stacking order)
  const inlineHttpCode = routeOptions.httpCode ?? routeOptions.status;
  if (
    inlineHttpCode !== undefined &&
    !MetadataRegistry.hasOwn(METADATA_KEYS.HTTP_CODE, handlerFn)
  ) {
    MetadataRegistry.define<number>(
      METADATA_KEYS.HTTP_CODE,
      inlineHttpCode,
      handlerFn,
    );
  }

  // Static response headers (copy-on-write prepend preserves top-to-bottom declaration order with `@Header`)
  if (routeOptions.headers !== undefined) {
    const headerEntries: HeaderMetadata[] = Object.entries(
      routeOptions.headers,
    ).map(([name, value]) => ({ name, value }));
    if (headerEntries.length > 0) {
      MetadataRegistry.prependOwnArray<HeaderMetadata>(
        METADATA_KEYS.HEADERS,
        headerEntries,
        handlerFn,
      );
    }
  }

  // Redirect (explicit `@Redirect(...)` takes precedence regardless of stacking order)
  if (
    routeOptions.redirect !== undefined &&
    !MetadataRegistry.hasOwn(METADATA_KEYS.REDIRECT, handlerFn)
  ) {
    const redirectMeta: RedirectMetadata =
      typeof routeOptions.redirect === "string"
        ? { url: routeOptions.redirect, statusCode: 302 }
        : {
            url: routeOptions.redirect.url,
            statusCode: routeOptions.redirect.statusCode ?? 302,
          };
    MetadataRegistry.define<RedirectMetadata>(
      METADATA_KEYS.REDIRECT,
      redirectMeta,
      handlerFn,
    );
  }

  // View template render (explicit `@Render(...)` takes precedence regardless of stacking order)
  if (
    routeOptions.render !== undefined &&
    !MetadataRegistry.hasOwn(METADATA_KEYS.RENDER, handlerFn)
  ) {
    MetadataRegistry.define<string>(
      METADATA_KEYS.RENDER,
      routeOptions.render,
      handlerFn,
    );
  }

  // API version (explicit `@Version(...)` takes precedence regardless of stacking order)
  if (
    routeOptions.version !== undefined &&
    !MetadataRegistry.hasOwn(METADATA_KEYS.VERSION, handlerFn)
  ) {
    const clonedVersion: VersionValue = Array.isArray(routeOptions.version)
      ? [...new Set(routeOptions.version)]
      : routeOptions.version;
    MetadataRegistry.define<VersionValue>(
      METADATA_KEYS.VERSION,
      clonedVersion,
      handlerFn,
    );
  }

  // Route-level enhancers (copy-on-write, inheritance-safe)
  applyEnhancerMetadata(handlerFn, routeOptions);

  // OpenAPI operation metadata (explicit `@ApiOperation(...)` wins on overlapping fields without losing others)
  const inlineOp: Record<string, unknown> = {};
  if (routeOptions.summary !== undefined) {
    inlineOp.summary = routeOptions.summary;
  }
  if (routeOptions.description !== undefined) {
    inlineOp.description = routeOptions.description;
  }
  if (routeOptions.operationId !== undefined) {
    inlineOp.operationId = routeOptions.operationId;
  }
  if (routeOptions.deprecated !== undefined) {
    inlineOp.deprecated = routeOptions.deprecated;
  }
  if (Object.keys(inlineOp).length > 0) {
    const existing = MetadataRegistry.getOwn<Record<string, unknown>>(
      SWAGGER_API_OPERATION_KEY,
      handlerFn,
    );
    const merged: Record<string, unknown> = { ...inlineOp };
    if (existing) {
      for (const [k, v] of Object.entries(existing)) {
        if (v !== undefined) {
          merged[k] = v;
        }
      }
    }
    MetadataRegistry.define(SWAGGER_API_OPERATION_KEY, merged, handlerFn);
  }

  // OpenAPI tags
  const normalizedTags = collectNormalizedTags(
    routeOptions.tag,
    routeOptions.tags,
  );
  if (normalizedTags.length > 0) {
    MetadataRegistry.prependOwnArray<string>(
      SWAGGER_API_TAGS_KEY,
      normalizedTags,
      handlerFn,
    );
  }

  // OpenAPI endpoint exclusion (explicit `@ApiExcludeEndpoint(...)` takes precedence)
  if (
    routeOptions.apiExclude !== undefined &&
    !MetadataRegistry.hasOwn(SWAGGER_API_EXCLUDE_ENDPOINT_KEY, handlerFn)
  ) {
    MetadataRegistry.define<boolean>(
      SWAGGER_API_EXCLUDE_ENDPOINT_KEY,
      routeOptions.apiExclude,
      handlerFn,
    );
  }

  // OpenAPI security requirements
  applySecurityMetadata(handlerFn, routeOptions.bearerAuth, routeOptions.security);

  // OpenAPI responses (appended in reversed key order so SwaggerModule's `.reverse()` processes inline
  // responses in declaration order and lets any explicit `@ApiResponse(...)` override cleanly)
  if (routeOptions.responses !== undefined) {
    const normalizedResponses = normalizeRouteResponses(routeOptions.responses);
    if (normalizedResponses.length > 0) {
      MetadataRegistry.appendOwnArray<Record<string, unknown>>(
        SWAGGER_API_RESPONSES_KEY,
        normalizedResponses.reverse(),
        handlerFn,
      );
    }
  }
}

function extractSseOptions(options?: SseRouteOptions): SseOptions | undefined {
  if (!options) return undefined;
  const extracted: SseOptions = {
    ...(options.method !== undefined ? { method: options.method } : {}),
    ...(options.maxPendingDataLength !== undefined
      ? { maxPendingDataLength: options.maxPendingDataLength }
      : {}),
    ...(options.idleTimeoutSeconds !== undefined
      ? { idleTimeoutSeconds: options.idleTimeoutSeconds }
      : {}),
  };
  return Object.keys(extracted).length > 0 ? extracted : undefined;
}

/**
 * Declares a controller class and its optional route path prefix, host, scope,
 * version, enhancers (`guards`/`pipes`/`interceptors`/`filters`), and OpenAPI
 * metadata (`tag`/`tags`/`apiExclude`/`bearerAuth`/`security`), self-registering
 * it into `DecoratorRegistry` and pre-indexing its route/enhancer descriptor at
 * class-evaluation time.
 */
export function Controller(): ClassDecorator;
export function Controller(prefix?: string | string[]): ClassDecorator;
export function Controller(options: ControllerOptions): ClassDecorator;
export function Controller(
  prefix: string | string[],
  options?: Omit<ControllerOptions, "path">,
): ClassDecorator;
export function Controller(
  prefixOrOptions?: string | string[] | ControllerOptions,
  inlineOptions?: Omit<ControllerOptions, "path">,
): ClassDecorator {
  let resolvedPath: string | string[];
  let resolvedOptions: ControllerOptions | undefined;

  if (prefixOrOptions === undefined) {
    resolvedPath = "/";
    resolvedOptions = inlineOptions;
  } else if (
    typeof prefixOrOptions === "string" ||
    Array.isArray(prefixOrOptions)
  ) {
    resolvedPath = Array.isArray(prefixOrOptions)
      ? [...prefixOrOptions]
      : prefixOrOptions;
    resolvedOptions = inlineOptions;
  } else {
    resolvedPath = Array.isArray(prefixOrOptions.path)
      ? [...prefixOrOptions.path]
      : (prefixOrOptions.path ?? "/");
    resolvedOptions = prefixOrOptions;
  }

  validateInlineEnhancers("@Controller", resolvedOptions);

  return (target: Function) => {
    const clonedVersion =
      resolvedOptions?.version !== undefined
        ? Array.isArray(resolvedOptions.version)
          ? [...new Set(resolvedOptions.version)]
          : resolvedOptions.version
        : undefined;

    const metadata: ControllerMetadata = {
      path: Array.isArray(resolvedPath) ? [...resolvedPath] : resolvedPath,
      ...(resolvedOptions?.host !== undefined
        ? { host: resolvedOptions.host }
        : {}),
      ...(resolvedOptions?.scope !== undefined
        ? { scope: resolvedOptions.scope }
        : {}),
      ...(clonedVersion !== undefined ? { version: clonedVersion } : {}),
      ...(resolvedOptions?.durable !== undefined
        ? { durable: resolvedOptions.durable }
        : {}),
    };

    if (
      clonedVersion !== undefined &&
      !MetadataRegistry.hasOwn(METADATA_KEYS.VERSION, target)
    ) {
      MetadataRegistry.define(METADATA_KEYS.VERSION, clonedVersion, target);
    }

    // Apply class-level enhancers & OpenAPI metadata BEFORE precompileController
    // so the precompiled controller descriptor immediately captures them.
    if (resolvedOptions) {
      applyEnhancerMetadata(target, resolvedOptions);

      const normalizedTags = collectNormalizedTags(
        resolvedOptions.tag,
        resolvedOptions.tags,
      );
      if (normalizedTags.length > 0) {
        MetadataRegistry.prependOwnArray<string>(
          SWAGGER_API_TAGS_KEY,
          normalizedTags,
          target,
        );
      }

      if (
        resolvedOptions.apiExclude !== undefined &&
        !MetadataRegistry.hasOwn(SWAGGER_API_EXCLUDE_CONTROLLER_KEY, target)
      ) {
        MetadataRegistry.define<boolean>(
          SWAGGER_API_EXCLUDE_CONTROLLER_KEY,
          resolvedOptions.apiExclude,
          target,
        );
      }

      applySecurityMetadata(
        target,
        resolvedOptions.bearerAuth,
        resolvedOptions.security,
      );
    }

    MetadataRegistry.define<ControllerMetadata>(
      METADATA_KEYS.CONTROLLER,
      metadata,
      target,
    );
    DecoratorRegistry.registerController(target, metadata);
    MetadataRegistry.precompileController(target);
    attachAutoLogger(target, "Controller");
  };
}

function registerRouteMetadata(
  method: RouteHttpMethod,
  path: string | string[],
  isSse = false,
  sseOptions?: SseOptions,
  routeOptions?: RouteDecoratorOptions,
): MethodDecorator {
  return (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    const normalizedPath = ternaryFor(path)
      .when(isArray, (p) => (p.length === 0 ? "/" : [...p]))
      .elseEval((p) => (isSse && p === "" ? "/" : p));
    const entry: RouteMethodMetadata = isSse
      ? {
          method,
          path: normalizedPath,
          handlerKey: propertyKey,
          isSse: true,
          ...(sseOptions ? { sseOptions: { ...sseOptions } } : {}),
        }
      : { method, path: normalizedPath, handlerKey: propertyKey };

    // Copy-on-write own array on target.constructor so subclasses NEVER mutate parent routes.
    // Insert before first existing route for the same handlerKey to preserve top-to-bottom
    // order when route decorators are stacked on one method, while preserving method order across methods.
    const existing =
      MetadataRegistry.getOwn<readonly RouteMethodMetadata[]>(
        METADATA_KEYS.ROUTES,
        target.constructor,
      ) ?? [];
    const firstSameHandlerIdx = existing.findIndex(
      (route) => route.handlerKey === propertyKey,
    );
    const nextRoutes =
      firstSameHandlerIdx !== -1
        ? [
            ...existing.slice(0, firstSameHandlerIdx),
            entry,
            ...existing.slice(firstSameHandlerIdx),
          ]
        : [...existing, entry];

    MetadataRegistry.define(
      METADATA_KEYS.ROUTES,
      nextRoutes,
      target.constructor,
    );

    if (descriptor && descriptor.value !== undefined) {
      MetadataRegistry.define(
        METADATA_KEYS.ROUTE_METHOD,
        method,
        descriptor.value,
      );
      MetadataRegistry.define(
        METADATA_KEYS.ROUTE_PATH,
        normalizedPath,
        descriptor.value,
      );
      if (isSse) {
        MetadataRegistry.define(METADATA_KEYS.SSE, true, descriptor.value);
        if (sseOptions) {
          MetadataRegistry.define(
            METADATA_KEYS.SSE_OPTIONS,
            { ...sseOptions },
            descriptor.value,
          );
        }
      }
      applyRouteOptions(descriptor.value as Function, routeOptions);
    }

    return descriptor;
  };
}

function createRouteDecorator(
  method: RouteHttpMethod,
  decoratorName: string,
): RouteMethodDecorator {
  function routeDecorator(path?: string | string[]): MethodDecorator;
  function routeDecorator(options: RouteDecoratorOptions): MethodDecorator;
  function routeDecorator(
    path: string | string[],
    options?: Omit<RouteDecoratorOptions, "path">,
  ): MethodDecorator;
  function routeDecorator(
    pathOrOptions?: string | string[] | RouteDecoratorOptions,
    inlineOptions?: Omit<RouteDecoratorOptions, "path">,
  ): MethodDecorator {
    let path: string | string[];
    let options: RouteDecoratorOptions | undefined;

    if (pathOrOptions === undefined) {
      path = "";
      options = inlineOptions;
    } else if (
      typeof pathOrOptions === "string" ||
      Array.isArray(pathOrOptions)
    ) {
      path = pathOrOptions;
      options = inlineOptions;
    } else {
      path = pathOrOptions.path ?? "";
      options = pathOrOptions;
    }

    validateInlineEnhancers(decoratorName, options);
    return registerRouteMetadata(method, path, false, undefined, options);
  }

  return routeDecorator;
}

/**
 * Low-level HTTP route decorator matching NestJS `@RequestMapping()`,
 * extended with unified inline route options (`status`, `headers`, `guards`,
 * `summary`, `responses`, etc.).
 */
export function RequestMapping(): MethodDecorator;
export function RequestMapping(path?: string | string[]): MethodDecorator;
export function RequestMapping(
  metadata: RequestMappingMetadata,
): MethodDecorator;
export function RequestMapping(
  path: string | string[],
  metadata?: Omit<RequestMappingMetadata, "path">,
): MethodDecorator;
export function RequestMapping(
  pathOrMetadata?: string | string[] | RequestMappingMetadata,
  inlineMetadata?: Omit<RequestMappingMetadata, "path">,
): MethodDecorator {
  let path: string | string[];
  let options: RequestMappingMetadata | undefined;

  if (pathOrMetadata === undefined) {
    path = "/";
    options = inlineMetadata;
  } else if (
    typeof pathOrMetadata === "string" ||
    Array.isArray(pathOrMetadata)
  ) {
    path = pathOrMetadata;
    options = inlineMetadata;
  } else {
    path = pathOrMetadata.path ?? "/";
    options = pathOrMetadata;
  }

  validateInlineEnhancers("@RequestMapping", options);
  const method = (options?.method ?? RequestMethod.GET) as RouteHttpMethod;
  return registerRouteMetadata(method, path, false, undefined, options);
}

export const Get = /* @__PURE__ */ createRouteDecorator("GET", "@Get");
export const Post = /* @__PURE__ */ createRouteDecorator("POST", "@Post");
export const Put = /* @__PURE__ */ createRouteDecorator("PUT", "@Put");
export const Patch = /* @__PURE__ */ createRouteDecorator("PATCH", "@Patch");
export const Delete = /* @__PURE__ */ createRouteDecorator("DELETE", "@Delete");
export const Options = /* @__PURE__ */ createRouteDecorator("OPTIONS", "@Options");
export const Head = /* @__PURE__ */ createRouteDecorator("HEAD", "@Head");
export const All = /* @__PURE__ */ createRouteDecorator("ALL", "@All");
export const Search = /* @__PURE__ */ createRouteDecorator("SEARCH", "@Search");
export const Propfind = /* @__PURE__ */ createRouteDecorator("PROPFIND", "@Propfind");
export const Proppatch = /* @__PURE__ */ createRouteDecorator("PROPPATCH", "@Proppatch");
export const Mkcol = /* @__PURE__ */ createRouteDecorator("MKCOL", "@Mkcol");
export const Copy = /* @__PURE__ */ createRouteDecorator("COPY", "@Copy");
export const Move = /* @__PURE__ */ createRouteDecorator("MOVE", "@Move");
export const Lock = /* @__PURE__ */ createRouteDecorator("LOCK", "@Lock");
export const Unlock = /* @__PURE__ */ createRouteDecorator("UNLOCK", "@Unlock");
export const QueryMethod = /* @__PURE__ */ createRouteDecorator("QUERY", "@QueryMethod");

/**
 * Declares a Server-Sent Events route handler (supports NestJS v12 `SseOptions`
 * including custom `method` and `maxPendingDataLength` backpressure limit,
 * plus unified inline route enhancers and OpenAPI options).
 */
export function Sse(): MethodDecorator;
export function Sse(path?: string | string[]): MethodDecorator;
export function Sse(options: SseRouteOptions): MethodDecorator;
export function Sse(
  path: string | string[],
  options?: Omit<SseRouteOptions, "path">,
): MethodDecorator;
export function Sse(
  pathOrOptions?: string | string[] | SseRouteOptions,
  inlineOptions?: Omit<SseRouteOptions, "path">,
): MethodDecorator {
  let path: string | string[];
  let options: SseRouteOptions | undefined;

  if (pathOrOptions === undefined) {
    path = "";
    options = inlineOptions;
  } else if (
    typeof pathOrOptions === "string" ||
    Array.isArray(pathOrOptions)
  ) {
    path = pathOrOptions;
    options = inlineOptions;
  } else {
    path = pathOrOptions.path ?? "";
    options = pathOrOptions;
  }

  validateInlineEnhancers("@Sse", options);
  const method = (options?.method ?? RequestMethod.GET) as RouteHttpMethod;
  const sseOptions = extractSseOptions(options);
  return registerRouteMetadata(method, path, true, sseOptions, options);
}

/**
 * Declares a view template name to render using the application's configured view engine
 * (`app.setViewEngine(...)`).
 */
export function Render(template: string): MethodDecorator {
  return (
    _target: object,
    _propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    MetadataRegistry.define<string>(
      METADATA_KEYS.RENDER,
      template,
      descriptor.value,
    );
    return descriptor;
  };
}

/**
 * Overrides the default HTTP response status code for a route handler.
 */
export function HttpCode(statusCode: number): MethodDecorator {
  return (
    _target: object,
    _propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    MetadataRegistry.define<number>(
      METADATA_KEYS.HTTP_CODE,
      statusCode,
      descriptor.value,
    );
    return descriptor;
  };
}

/**
 * Sets a static response header on a route handler.
 * Stacked @Header() decorators accumulate in top-to-bottom declaration order without mutating parent metadata.
 */
export function Header(name: string, value: string): MethodDecorator {
  return (
    _target: object,
    _propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    MetadataRegistry.prependOwnArray<HeaderMetadata>(
      METADATA_KEYS.HEADERS,
      [{ name, value }],
      descriptor.value,
    );
    return descriptor;
  };
}

/**
 * Configures an HTTP redirect response for a route handler.
 */
export function Redirect(url = "", statusCode = 302): MethodDecorator {
  return (
    _target: object,
    _propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    MetadataRegistry.define<RedirectMetadata>(
      METADATA_KEYS.REDIRECT,
      { url, statusCode },
      descriptor.value,
    );
    return descriptor;
  };
}
