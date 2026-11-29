/** Milliseconds, or a string such as `"250ms"`, `"30s"`, `"15m"`, `"6h"`, `"3d"`, `"1w"`. */
export type Duration =
  number | `${number}${"ms" | "s" | "m" | "h" | "d" | "w"}`;

/** How long to wait between attempts. */
export interface StorageBackoffOptions {
  /** Wait before the first retry. Default 100 ms. */
  delay?: Duration;
  /** Growth per retry; `1` = constant. Default 2. */
  factor?: number;
  /** Cap for a single wait. Default 20 s. */
  maxDelay?: Duration;
  /** Default `full`: a random wait in [0, computed], so clients don't retry in lockstep. */
  jitter?: "full" | "equal" | "none";
}

/** Retries for an object store's transient failures. */
export interface StorageRetryOptions {
  /** Total attempts, including the first. Default 3. */
  attempts?: number;
  /** A function gets the attempt that just failed (1-based) and its error. */
  backoff?:
    StorageBackoffOptions | ((attempt: number, error: unknown) => Duration);
  /** Asked about every failure that would be retried; return `false` to stop. */
  retryIf?: (error: unknown, attempt: number) => boolean;
}

/** App-served signed URLs, for disks that can't presign on their own (`LocalDisk`, `InMemoryDisk`). */
export interface StorageSignedUrlOptions {
  baseUrl: string | URL;
  keys: (string | Buffer)[];
}

/** What an app-served signed URL grants, as `verifySignedUrl()` returns it. */
export interface StorageSignedUrlClaims {
  key: string;
  method: "GET" | "PUT";
  expiresAt: Date;
  contentType?: string;
  contentLength?: number;
  contentDisposition?: string;
}

/** Options every disk takes. */
export interface StorageDiskOptions {
  publicUrl?: string | URL;
  signedUrls?: StorageSignedUrlOptions;
}

export interface LocalDiskOptions extends StorageDiskOptions {
  root: string;
}

export type InMemoryDiskOptions = StorageDiskOptions;

/** AWS credentials. A session token comes with temporary credentials (STS, SSO, IRSA). */
export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface S3DiskOptions extends Omit<StorageDiskOptions, "signedUrls"> {
  bucket: string;
  region?: string;
  endpoint?: string | URL;
  forcePathStyle?: boolean;
  credentials?: S3Credentials | (() => S3Credentials | Promise<S3Credentials>);
  prefix?: string;
  serverSideEncryption?: "AES256" | "aws:kms" | "aws:kms:dsse";
  kmsKeyId?: string;
  multipart?: {
    partSize?: number;
    concurrency?: number;
  };
  retry?: number | false | StorageRetryOptions;
  timeout?: Duration;
  batchDelete?: boolean;
  fetch?: typeof globalThis.fetch;
}

/** What `put()` accepts. */
export type StorageBody =
  | Buffer
  | Uint8Array
  | string
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>;

/** A file's metadata, as `stat()` returns it and `get()` returns it next to the body. */
export interface StorageFile {
  key: string;
  size: number;
  contentType: string;
  lastModified: Date;
  etag?: string;
  cacheControl?: string;
  contentDisposition?: string;
  metadata: Record<string, string>;
}

/** What `put()`, `copy()` and `move()` resolve to. */
export interface StorageWriteResult {
  key: string;
  size: number;
  contentType: string;
  etag?: string;
}

/** A byte range to read: `{ start, end }` (inclusive) or the last `suffix` bytes. */
export type StorageRange =
  | {
      start: number;
      end?: number;
    }
  | {
      suffix: number;
    };

/** What `get()` resolves to: the metadata and the body as a Web `ReadableStream<Uint8Array>`. */
export interface StorageDownload extends StorageFile {
  body: ReadableStream<Uint8Array>;
  range?: {
    start: number;
    end: number;
  };
}

/** Accepted by every disk operation that does I/O. */
export interface StorageSignalOptions {
  signal?: AbortSignal;
}

export interface StoragePutOptions extends StorageSignalOptions {
  contentType?: string;
  cacheControl?: string;
  contentDisposition?: string;
  metadata?: Record<string, string>;
  contentLength?: number;
  signal?: AbortSignal;
}

export interface StorageGetOptions extends StorageSignalOptions {
  range?: StorageRange;
}

export interface StorageListOptions extends StorageSignalOptions {
  prefix?: string;
  cursor?: string;
  limit?: number;
}

/** One file in a listing. */
export interface StorageListEntry {
  key: string;
  size: number;
  lastModified: Date;
  etag?: string;
}

export interface StorageListPage {
  entries: StorageListEntry[];
  cursor?: string;
}

export interface StorageSignedUrlRequest {
  expiresIn?: Duration;
  filename?: string;
  disposition?: "attachment" | "inline";
}

export interface StorageSignedUploadRequest {
  contentType: string;
  contentLength?: number;
  expiresIn?: Duration;
}

/** What `signedUpload()` returns. */
export interface StorageSignedUpload {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: Date;
}

/** What a disk's `writeObject()` receives besides the body: validated, with defaults applied. */
export interface StorageObjectWrite {
  contentType: string;
  cacheControl?: string;
  contentDisposition?: string;
  metadata: Record<string, string>;
  contentLength?: number;
  explicitContentType: boolean;
  signal?: AbortSignal;
}

/** Structural reference to an HTTP server/app hierarchy used to resolve request-scoped `Storage`. */
export interface StorageServerRef {
  readonly parent?: StorageServerRef;
}

/** Structural HTTP request contract accepted by storage HTTP helpers (Express, Fastify, Bunest, or Web `Request`). */
export interface StorageHttpRequestLike {
  readonly headers?:
    | Headers
    | Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly url?: string;
  readonly originalUrl?: string;
  readonly signal?: AbortSignal;
  readonly body?: StorageBody | null;
  readonly raw?: AsyncIterable<Uint8Array> | object;
  readonly app?: StorageServerRef;
  readonly server?: StorageServerRef;
  readonly socket?: { readonly server?: StorageServerRef };
  readonly [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array>;
}

/** Any HTTP request accepted by storage HTTP helpers (`serveFile`, `receiveSignedUpload`, `uploadToDisk`). */
export type StorageHttpRequest = Request | StorageHttpRequestLike;

/** Structural HTTP response contract with header/status methods (Bunest `HttpResponseContext`, Express, Fastify). */
export interface StorageHttpHeaderResponse {
  status?: (code: number) => void | object;
  code?: (code: number) => void | object;
  header?: (name: string, value: string) => void | object;
  setHeader?: (name: string, value: string) => void | object;
  raw?: StorageHttpResponse;
  once?: (event: string, listener: () => void) => void | object;
  destroyed?: boolean;
}

/** Node/low-level HTTP response contract carrying a mutable `statusCode` property. */
export interface StorageNodeHttpResponse extends StorageHttpHeaderResponse {
  statusCode?: number;
}

/** Structural HTTP response contract accepted by storage HTTP helpers. */
export type StorageHttpResponse =
  | StorageHttpHeaderResponse
  | StorageNodeHttpResponse;

/** Incoming multipart file descriptor accepted by `UploadStorageEngine`. */
export interface StorageUploadFile {
  readonly stream?: AsyncIterable<Uint8Array>;
  readonly file?: AsyncIterable<Uint8Array>;
  readonly fieldname?: string;
  readonly originalname?: string;
  readonly mimetype?: string;
  readonly truncated?: boolean;
  readonly key?: string;
}

export interface ServeFileOptions {
  req?: StorageHttpRequest;
  res: StorageHttpResponse;
  disposition?: "attachment" | "inline";
  filename?: string;
  cacheControl?: string;
}

export interface ServeSignedUrlOptions extends Omit<
  ServeFileOptions,
  "filename" | "disposition"
> {
  req: StorageHttpRequest;
}

export interface ReceiveSignedUploadOptions {
  req: StorageHttpRequest;
  res?: StorageHttpResponse;
  maxSize?: number;
}

export interface UploadFileInfo {
  fieldname: string;
  originalname: string;
  mimetype: string;
  contentType: string | undefined;
  extension: string;
}

export interface StoredUpload {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  key: string;
  disk?: string;
  contentType: string;
  etag?: string;
}

export interface UploadStorageEngine<
  TRequest extends StorageHttpRequest = StorageHttpRequest,
> {
  _handleFile(
    req: TRequest,
    file: StorageUploadFile,
    callback: (error?: Error | null, info?: Partial<StoredUpload>) => void,
  ): void;
  _removeFile(
    req: TRequest,
    file: StorageUploadFile,
    callback: (error: Error | null) => void,
  ): void;
}
