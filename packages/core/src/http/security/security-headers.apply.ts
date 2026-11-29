export interface CompiledSecurityHeaders {
  readonly headers: ReadonlyArray<readonly [string, string]>;
  readonly removePoweredBy: boolean;
}

/**
 * Type guard checking whether a value is already a `CompiledSecurityHeaders` object.
 */
export function isCompiledSecurityHeaders(
  value: unknown,
): value is CompiledSecurityHeaders {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as CompiledSecurityHeaders).headers) &&
    typeof (value as CompiledSecurityHeaders).removePoweredBy === "boolean"
  );
}

/**
 * Applies compiled security headers onto a `Response` without clobbering headers
 * explicitly set by route handlers or `@Header()`, and removes `X-Powered-By`.
 *
 * Mutates `response.headers` in-place when mutable (avoiding per-response `Headers`
 * & `Response` clones), falling back safely to cloning for immutable `Response` objects.
 */
export function applySecurityHeaders(
  response: Response,
  compiled: CompiledSecurityHeaders,
): Response {
  let needsMutation = false;

  if (compiled.removePoweredBy && response.headers.has("x-powered-by")) {
    needsMutation = true;
  } else {
    for (let i = 0; i < compiled.headers.length; i++) {
      const entry = compiled.headers[i];
      if (entry && !response.headers.has(entry[0])) {
        needsMutation = true;
        break;
      }
    }
  }

  if (!needsMutation) {
    return response;
  }

  // Fast path: mutate freshly constructed Response headers in-place (0 clones)
  try {
    if (compiled.removePoweredBy) {
      response.headers.delete("x-powered-by");
    }
    for (let i = 0; i < compiled.headers.length; i++) {
      const entry = compiled.headers[i];
      if (entry && !response.headers.has(entry[0])) {
        response.headers.set(entry[0], entry[1]);
      }
    }
    return response;
  } catch {
    // Immutable Headers (e.g. fetch() / Response.redirect()): clone safely
  }

  const nextHeaders = new Headers(response.headers);
  if (compiled.removePoweredBy) {
    nextHeaders.delete("x-powered-by");
  }
  for (let i = 0; i < compiled.headers.length; i++) {
    const entry = compiled.headers[i];
    if (entry && !nextHeaders.has(entry[0])) {
      nextHeaders.set(entry[0], entry[1]);
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}
