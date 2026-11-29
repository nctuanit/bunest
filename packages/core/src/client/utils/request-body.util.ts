import type { HttpRequestBody } from "../interfaces/http-request.interface";

/** Stream bodies passed to fetch so far: a stream can be sent only once. */
const sentStreamBodies = new WeakSet<object>();

/** Throws when a stream body is about to be sent a second time, which would send it empty. */
export function claimStreamBody(body: HttpRequestBody): void {
  if (isReplayableBody(body)) {
    return;
  }
  const obj = body as object;
  if (sentStreamBodies.has(obj)) {
    throw new TypeError(
      "The request body is a stream that was already sent, and a stream can be sent only once. " +
        "To send a request again (e.g. from an interceptor, after a 401), give it a string, " +
        "Buffer, Blob, FormData or URLSearchParams body.",
    );
  }
  sentStreamBodies.add(obj);
}

/** Stream bodies are consumed by the first attempt and can't be replayed. */
export function isReplayableBody(body: HttpRequestBody): boolean {
  if (body === null || body === undefined) {
    return true;
  }
  if (
    typeof body === "string" ||
    body instanceof Uint8Array ||
    body instanceof ArrayBuffer
  ) {
    return true;
  }
  if (body instanceof ReadableStream) {
    return false;
  }
  return (
    typeof (body as unknown as Record<PropertyKey, unknown>)[
      Symbol.asyncIterator
    ] !== "function"
  );
}

/**
 * Returns `true` when `value` is a raw fetch body (string, FormData,
 * URLSearchParams, Blob, ArrayBuffer/TypedArray, ReadableStream, or AsyncIterable)
 * rather than a plain JSON-serializable payload.
 */
export function isRawFetchBody(value: unknown): value is HttpRequestBody {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return true;
  if (typeof FormData !== "undefined" && value instanceof FormData) return true;
  if (
    typeof URLSearchParams !== "undefined" &&
    value instanceof URLSearchParams
  ) {
    return true;
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) return true;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return true;
  if (
    typeof ReadableStream !== "undefined" &&
    value instanceof ReadableStream
  ) {
    return true;
  }
  if (
    typeof value === "object" &&
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] ===
      "function"
  ) {
    return true;
  }
  return false;
}
