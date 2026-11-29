import {
  BadRequestException,
  ForbiddenException,
  PayloadTooLargeException,
} from "@bunest/core";
import { definedOnly } from "@bunest/core/common";
import type { StorageDisk } from "../disks/storage.disk";
import type {
  ReceiveSignedUploadOptions,
  StorageBody,
  StorageHttpRequest,
  StorageWriteResult,
} from "../interfaces/storage-types";
import { toChunks } from "../utils/body.util";
import {
  requestHeaders,
  setHeader,
  toHttpError,
  verify,
} from "./serve-file.util";

function isAsyncIterableBytes(
  value: object,
): value is AsyncIterable<Uint8Array> {
  return (
    Symbol.asyncIterator in value &&
    typeof (value as { [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array> })[
      Symbol.asyncIterator
    ] === "function"
  );
}

function extractBodySource(req: StorageHttpRequest): StorageBody {
  if (req instanceof Request) {
    if (req.body) {
      return req.body;
    }
    return Buffer.alloc(0);
  }
  if (req && typeof req === "object") {
    if (req.raw && typeof req.raw === "object" && isAsyncIterableBytes(req.raw)) {
      return req.raw;
    }
    if (isAsyncIterableBytes(req)) {
      return req;
    }
    if (
      req.body instanceof Uint8Array ||
      typeof req.body === "string" ||
      req.body instanceof ReadableStream
    ) {
      return req.body;
    }
  }
  throw new BadRequestException("Upload request has no readable body stream");
}

function limitStream(
  source: AsyncIterable<Buffer>,
  maxSize: number,
): AsyncIterable<Buffer> {
  return {
    async *[Symbol.asyncIterator]() {
      let received = 0;
      for await (const chunk of source) {
        received += chunk.byteLength;
        if (received > maxSize) {
          throw new PayloadTooLargeException(
            `Signed upload exceeds maximum allowed size of ${maxSize} bytes`,
          );
        }
        yield chunk;
      }
    },
  };
}

/**
 * Receives a `PUT` to an app-served signed upload URL (`signedUpload()` on a `LocalDisk` or
 * `InMemoryDisk` with `signedUrls`).
 */
export async function receiveSignedUpload(
  disk: StorageDisk,
  options: ReceiveSignedUploadOptions,
): Promise<StorageWriteResult> {
  const claims = verify(disk, options.req, "PUT");
  const headers = requestHeaders(options.req);

  const reqContentType = headers["content-type"];
  if (
    claims.contentType !== undefined &&
    reqContentType !== claims.contentType
  ) {
    throw new ForbiddenException(
      `Signed upload Content-Type mismatch (expected "${claims.contentType}")`,
    );
  }

  const reqContentLengthHeader = headers["content-length"];
  const reqContentLength =
    reqContentLengthHeader !== undefined && /^\d+$/.test(reqContentLengthHeader)
      ? Number(reqContentLengthHeader)
      : undefined;

  if (
    claims.contentLength !== undefined &&
    reqContentLength !== undefined &&
    reqContentLength !== claims.contentLength
  ) {
    throw new BadRequestException(
      `Signed upload Content-Length mismatch (expected ${claims.contentLength}, got ${reqContentLength})`,
    );
  }

  if (
    claims.contentLength === undefined &&
    options.maxSize !== undefined &&
    reqContentLength !== undefined &&
    reqContentLength > options.maxSize
  ) {
    throw new PayloadTooLargeException(
      `Signed upload exceeds maximum allowed size of ${options.maxSize} bytes`,
    );
  }

  let body: StorageBody = extractBodySource(options.req);
  if (claims.contentLength === undefined && options.maxSize !== undefined) {
    body = limitStream(toChunks(body), options.maxSize);
  }

  const signal =
    options.req instanceof Request
      ? options.req.signal
      : (options.req as { signal?: AbortSignal } | undefined)?.signal;

  try {
    const result = await disk.put(
      claims.key,
      body,
      definedOnly({
        contentType: claims.contentType,
        contentLength: claims.contentLength,
        signal,
      }),
    );
    if (options.res && result.etag) {
      setHeader(options.res, "ETag", result.etag);
    }
    return result;
  } catch (err) {
    throw toHttpError(err, options.res);
  }
}
