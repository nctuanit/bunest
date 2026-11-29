import {
  Inject,
  Injectable,
  Optional,
  Reflector,
  StreamableFile,
  type BunestInterceptor,
  type CallHandler,
  type ExecutionContext,
  type ResponseContext,
} from "@bunest/core";
import { Cache } from "./cache.abstract";
import {
  CACHE_KEY_METADATA,
  CACHE_MANAGER,
  CACHE_TTL_METADATA,
  NO_CACHE_METADATA,
} from "./constants";
import type {
  CacheKeyMetadataValue,
  CacheTtlMetadataValue,
} from "./interfaces/cache.interface";

const CC_NO_STORE = 1;
const CC_NO_CACHE = 2;
const CC_PRIVATE = 4;

function parseCacheControlFlags(headerValue: string | null | undefined): number {
  if (!headerValue) {
    return 0;
  }
  let flags = 0;
  const len = headerValue.length;
  let i = 0;
  while (i < len) {
    let comma = headerValue.indexOf(",", i);
    if (comma === -1) {
      comma = len;
    }
    let start = i;
    while (start < comma && headerValue.charCodeAt(start) <= 32) {
      start += 1;
    }
    const eq = headerValue.indexOf("=", start);
    let end = eq !== -1 && eq < comma ? eq : comma;
    while (end > start && headerValue.charCodeAt(end - 1) <= 32) {
      end -= 1;
    }
    const tokenLen = end - start;
    if (tokenLen === 8) {
      const token = headerValue.slice(start, end).toLowerCase();
      if (token === "no-store") {
        flags |= CC_NO_STORE;
      } else if (token === "no-cache") {
        flags |= CC_NO_CACHE;
      }
    } else if (tokenLen === 7) {
      if (headerValue.slice(start, end).toLowerCase() === "private") {
        flags |= CC_PRIVATE;
      }
    }
    i = comma + 1;
  }
  return flags;
}

function extractPathAndQuery(rawUrl: string): string {
  const schemeEnd = rawUrl.indexOf("://");
  if (schemeEnd !== -1) {
    const authorityStart = schemeEnd + 3;
    const hashIdx = rawUrl.indexOf("#", authorityStart);
    const end = hashIdx === -1 ? rawUrl.length : hashIdx;
    const pathStart = rawUrl.indexOf("/", authorityStart);
    const queryStart = rawUrl.indexOf("?", authorityStart);

    if (
      pathStart !== -1 &&
      pathStart < end &&
      (queryStart === -1 || pathStart < queryStart)
    ) {
      return rawUrl.slice(pathStart, end);
    }
    if (queryStart !== -1 && queryStart < end) {
      return `/${rawUrl.slice(queryStart, end)}`;
    }
    return "/";
  }
  if (rawUrl.charCodeAt(0) === 47 /* '/' */) {
    const hashIdx = rawUrl.indexOf("#");
    return hashIdx === -1 ? rawUrl : rawUrl.slice(0, hashIdx);
  }
  const url = new URL(rawUrl);
  return `${url.pathname}${url.search}`;
}

function hasSetCookieHeader(headers: Headers | undefined): boolean {
  if (!headers) {
    return false;
  }
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie().length > 0;
  }
  return headers.has("set-cookie");
}

function isNonCacheableStreamOrBinary(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (value instanceof StreamableFile) {
    return true;
  }
  if (typeof Response !== "undefined" && value instanceof Response) {
    return true;
  }
  if (
    typeof ReadableStream !== "undefined" &&
    value instanceof ReadableStream
  ) {
    return true;
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return true;
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return true;
  }
  if (
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<never>)[Symbol.asyncIterator] === "function"
  ) {
    return true;
  }
  return false;
}

/**
 * HTTP response caching interceptor supporting `@CacheKey()` (static or factory),
 * `@CacheTTL()` (static ms or `CacheTTLFactory`), and `@NoCache()`. Safely
 * caches only allowed HTTP methods (default `GET`), skips error responses and
 * streams/SSE/binary payloads, honors `Cache-Control: no-store`, and exposes
 * NestJS subclassing hooks (`trackBy`, `isRequestCacheable`, `setHeadersWhenHttp`).
 */
@Injectable()
export class CacheInterceptor implements BunestInterceptor {
  protected readonly cacheManager: Cache;
  protected readonly reflector: Reflector;
  protected allowedMethods: string[] = ["GET"];

  constructor(
    @Inject(CACHE_MANAGER)
    cacheManager: Cache,
    @Optional()
    @Inject(Reflector)
    reflector?: Reflector,
  ) {
    this.cacheManager = cacheManager;
    this.reflector = reflector ?? new Reflector();
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<unknown> {
    const targets = [context.getHandler(), context.getClass()];
    const noCache = this.reflector.getAllAndOverride<boolean>(
      NO_CACHE_METADATA,
      targets,
    );
    if (noCache) {
      return await next.handle();
    }

    const isHttp = context.getType() === "http";
    let request: Request | undefined;
    let responseContext: ResponseContext | undefined;
    let bypassRead = false;

    if (isHttp) {
      const http = context.switchToHttp();
      request = http.getRequest<Request>();
      responseContext = http.getResponse<ResponseContext>();

      if (!request || !this.isRequestCacheable(context)) {
        return await next.handle();
      }

      const reqCcFlags = parseCacheControlFlags(
        request.headers.get("cache-control"),
      );
      if ((reqCcFlags & CC_NO_STORE) !== 0) {
        return await next.handle();
      }

      bypassRead = (reqCcFlags & CC_NO_CACHE) !== 0;
    }

    let cacheKey: string | undefined | null;
    if (this.trackBy !== CacheInterceptor.prototype.trackBy) {
      cacheKey = await this.trackBy(context);
    } else {
      const customKey = this.reflector.getAllAndOverride<CacheKeyMetadataValue>(
        CACHE_KEY_METADATA,
        targets,
      );
      if (typeof customKey === "function") {
        cacheKey = await customKey(context);
      } else if (typeof customKey === "string" && customKey.length > 0) {
        cacheKey = customKey;
      } else if (!isHttp || !request) {
        cacheKey = undefined;
      } else if (
        this.resolveCacheKey === CacheInterceptor.prototype.resolveCacheKey
      ) {
        cacheKey = extractPathAndQuery(request.url);
      } else {
        cacheKey = this.resolveCacheKey(context, request);
      }
    }
    if (!cacheKey) {
      return await next.handle();
    }

    if (!bypassRead) {
      const cached = await this.cacheManager.get(cacheKey);
      if (cached !== undefined) {
        this.setHeadersWhenHttp(context, cached);
        return cached;
      }
    }

    const result = await next.handle();

    if (result === undefined || isNonCacheableStreamOrBinary(result)) {
      this.setHeadersWhenHttp(context, undefined);
      if (
        isHttp &&
        typeof Response !== "undefined" &&
        result instanceof Response &&
        !result.headers.has("x-cache")
      ) {
        try {
          result.headers.set("X-Cache", "MISS");
        } catch {
          // Response headers may be immutable
        }
      }
      return result;
    }

    const ttlMeta = this.reflector.getAllAndOverride<CacheTtlMetadataValue>(
      CACHE_TTL_METADATA,
      targets,
    );
    const ttlMs =
      typeof ttlMeta === "function" ? await ttlMeta(context) : ttlMeta;

    const responseHeaders = responseContext?.getHeaders?.();

    const explicitStatus = responseContext?.getStatus?.();
    const resCcFlags = parseCacheControlFlags(
      responseHeaders?.get("cache-control"),
    );

    if (
      (explicitStatus !== undefined &&
        (explicitStatus < 200 || explicitStatus >= 300)) ||
      hasSetCookieHeader(responseHeaders) ||
      (resCcFlags & (CC_NO_STORE | CC_PRIVATE)) !== 0
    ) {
      return result;
    }

    await this.cacheManager.set(cacheKey, result, ttlMs);
    this.setHeadersWhenHttp(context, undefined);
    return result;
  }

  protected async trackBy(
    context: ExecutionContext,
  ): Promise<string | undefined | null> {
    const customKey = this.reflector.getAllAndOverride<CacheKeyMetadataValue>(
      CACHE_KEY_METADATA,
      [context.getHandler(), context.getClass()],
    );

    if (typeof customKey === "function") {
      return await customKey(context);
    }
    if (typeof customKey === "string" && customKey.length > 0) {
      return customKey;
    }

    if (context.getType() !== "http") {
      return undefined;
    }

    const request = context.switchToHttp().getRequest<Request>();
    if (!request || !this.isRequestCacheable(context)) {
      return undefined;
    }

    if (this.resolveCacheKey === CacheInterceptor.prototype.resolveCacheKey) {
      return extractPathAndQuery(request.url);
    }
    return this.resolveCacheKey(context, request);
  }

  protected isRequestCacheable(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request) {
      return false;
    }
    const method = request.method;
    return (
      this.allowedMethods.includes(method) ||
      this.allowedMethods.includes(method.toUpperCase())
    );
  }

  protected setHeadersWhenHttp(
    context: ExecutionContext,
    value: unknown,
  ): void {
    if (context.getType() !== "http") {
      return;
    }
    const responseContext = context
      .switchToHttp()
      .getResponse<ResponseContext>();
    responseContext?.header?.(
      "X-Cache",
      value === undefined || value === null ? "MISS" : "HIT",
    );
  }

  protected resolveCacheKey(
    context: ExecutionContext,
    request: Request,
  ): string {
    const customKey = this.reflector.getAllAndOverride<CacheKeyMetadataValue>(
      CACHE_KEY_METADATA,
      [context.getHandler(), context.getClass()],
    );

    if (typeof customKey === "string" && customKey.length > 0) {
      return customKey;
    }

    return extractPathAndQuery(request.url);
  }
}
