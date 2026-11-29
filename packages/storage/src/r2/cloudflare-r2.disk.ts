import { resolveServerlessBinding } from "@bunest/core";
import { definedOnly } from "@bunest/core/common";
import { StorageDisk, resolveRange } from "../disks/storage.disk";
import {
  StorageFileNotFoundError,
  StorageRangeNotSatisfiableError,
} from "../errors";
import type {
  StorageDiskOptions,
  StorageDownload,
  StorageFile,
  StorageListEntry,
  StorageListPage,
  StorageObjectWrite,
  StorageRange,
  StorageWriteResult,
} from "../interfaces/storage-types";
import { bytesToReadableStream, readAll } from "../utils/body.util";

export interface CloudflareR2HttpMetadataLike {
  readonly contentType?: string;
  readonly cacheControl?: string;
  readonly contentDisposition?: string;
}

export interface CloudflareR2ObjectLike {
  readonly key: string;
  readonly size: number;
  readonly etag: string;
  readonly httpEtag?: string;
  readonly uploaded: Date;
  readonly httpMetadata?: CloudflareR2HttpMetadataLike;
  readonly customMetadata?: Record<string, string>;
  readonly body?: ReadableStream<Uint8Array> | null;
  arrayBuffer?(): Promise<ArrayBuffer>;
}

/** Structural subset of Cloudflare Workers `R2Bucket`. */
export interface CloudflareR2BucketLike {
  put(
    key: string,
    value: Uint8Array | ArrayBuffer | ReadableStream<Uint8Array> | string,
    options?: {
      httpMetadata?: CloudflareR2HttpMetadataLike;
      customMetadata?: Record<string, string>;
    },
  ): Promise<CloudflareR2ObjectLike | null>;
  get(
    key: string,
    options?: {
      range?: { offset?: number; length?: number; suffix?: number };
    },
  ): Promise<CloudflareR2ObjectLike | null>;
  head(key: string): Promise<CloudflareR2ObjectLike | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{
    objects: CloudflareR2ObjectLike[];
    truncated: boolean;
    cursor?: string;
  }>;
}

export interface CloudflareR2DiskOptions extends StorageDiskOptions {
  /**
   * Direct `R2Bucket` binding, dynamic Cloudflare env binding name (e.g. `"BUCKET"`),
   * or resolver thunk `() => getServerlessEnv<Env>().BUCKET`.
   */
  readonly binding:
    | CloudflareR2BucketLike
    | string
    | (() => CloudflareR2BucketLike);
  /** Optional object key prefix inside the bucket (e.g. `"uploads/"`). */
  readonly prefix?: string;
}

/**
 * Zero-dependency `StorageDisk` backed by Cloudflare Workers R2 (`R2Bucket`),
 * supporting dynamic per-request `env` binding resolution (`binding: "BUCKET"`) (ADR-021).
 */
export class CloudflareR2Disk extends StorageDisk {
  private readonly bindingSource: CloudflareR2DiskOptions["binding"];
  private readonly keyPrefix: string;

  constructor(options: CloudflareR2DiskOptions) {
    super(options);
    this.bindingSource = options.binding;
    const rawPrefix = (options.prefix ?? "").replace(/^\/+/, "");
    this.keyPrefix =
      rawPrefix && !rawPrefix.endsWith("/") ? `${rawPrefix}/` : rawPrefix;
  }

  private resolveBucket(): CloudflareR2BucketLike {
    if (typeof this.bindingSource === "string") {
      return resolveServerlessBinding<CloudflareR2BucketLike>(
        this.bindingSource,
        "Cloudflare R2Bucket",
      );
    }
    if (typeof this.bindingSource === "function") {
      return this.bindingSource();
    }
    return this.bindingSource;
  }

  private toBucketKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  private fromBucketKey(bucketKey: string): string {
    if (this.keyPrefix && bucketKey.startsWith(this.keyPrefix)) {
      return bucketKey.slice(this.keyPrefix.length);
    }
    return bucketKey;
  }

  private describeObject(key: string, obj: CloudflareR2ObjectLike): StorageFile {
    const etag = obj.httpEtag ?? `"${obj.etag.replace(/^"|"$/g, "")}"`;
    return {
      key,
      size: obj.size,
      contentType: obj.httpMetadata?.contentType ?? "application/octet-stream",
      lastModified: new Date(obj.uploaded.getTime()),
      etag,
      ...definedOnly({
        cacheControl: obj.httpMetadata?.cacheControl,
        contentDisposition: obj.httpMetadata?.contentDisposition,
      }),
      metadata: { ...(obj.customMetadata ?? {}) },
    };
  }

  protected override async writeObject(
    key: string,
    body: AsyncIterable<Buffer>,
    file: StorageObjectWrite,
  ): Promise<StorageWriteResult> {
    const bucket = this.resolveBucket();
    const data = await readAll(body);
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const putRes = await bucket.put(this.toBucketKey(key), bytes, {
      httpMetadata: {
        contentType: file.contentType,
        ...definedOnly({
          cacheControl: file.cacheControl,
          contentDisposition: file.contentDisposition,
        }),
      },
      customMetadata: { ...file.metadata },
    });
    const etag = putRes
      ? (putRes.httpEtag ?? `"${putRes.etag.replace(/^"|"$/g, "")}"`)
      : undefined;
    return {
      key,
      size: data.byteLength,
      contentType: file.contentType,
      ...(etag ? { etag } : {}),
    };
  }

  protected override async readObject(
    key: string,
    range: StorageRange | undefined,
  ): Promise<StorageDownload> {
    const bucket = this.resolveBucket();
    const bKey = this.toBucketKey(key);

    let r2Range: { offset?: number; length?: number; suffix?: number } | undefined;
    let resolvedRange: { start: number; end: number } | undefined;

    if (range !== undefined) {
      const meta = await bucket.head(bKey);
      if (!meta) {
        throw new StorageFileNotFoundError(key);
      }
      const resolved = resolveRange(range, meta.size);
      if (!resolved) {
        throw new StorageRangeNotSatisfiableError(key, meta.size);
      }
      resolvedRange = resolved;
      r2Range = {
        offset: resolved.start,
        length: resolved.end - resolved.start + 1,
      };
    }

    const obj = await bucket.get(bKey, r2Range ? { range: r2Range } : undefined);
    if (!obj) {
      throw new StorageFileNotFoundError(key);
    }

    const info = this.describeObject(key, obj);
    let stream: ReadableStream<Uint8Array>;
    if (obj.body) {
      stream = obj.body;
    } else if (typeof obj.arrayBuffer === "function") {
      const ab = await obj.arrayBuffer();
      stream = bytesToReadableStream(Buffer.from(new Uint8Array(ab)));
    } else {
      stream = bytesToReadableStream(Buffer.alloc(0));
    }

    return {
      ...info,
      body: stream,
      ...(resolvedRange ? { range: resolvedRange } : {}),
    };
  }

  protected override async headObject(key: string): Promise<StorageFile> {
    const bucket = this.resolveBucket();
    const obj = await bucket.head(this.toBucketKey(key));
    if (!obj) {
      throw new StorageFileNotFoundError(key);
    }
    return this.describeObject(key, obj);
  }

  protected override async deleteObjects(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    const bucket = this.resolveBucket();
    await bucket.delete(keys.map((k) => this.toBucketKey(k)));
  }

  protected override async listObjects(options: {
    prefix: string;
    cursor?: string;
    limit: number;
  }): Promise<StorageListPage> {
    const bucket = this.resolveBucket();
    const page = await bucket.list({
      prefix: `${this.keyPrefix}${options.prefix}` || undefined,
      cursor: options.cursor,
      limit: options.limit,
    });
    const entries: StorageListEntry[] = page.objects.map((o) => ({
      key: this.fromBucketKey(o.key),
      size: o.size,
      lastModified: new Date(o.uploaded.getTime()),
      etag: o.httpEtag ?? `"${o.etag.replace(/^"|"$/g, "")}"`,
    }));
    return {
      entries,
      ...(page.truncated && page.cursor ? { cursor: page.cursor } : {}),
    };
  }

  protected override async copyObject(
    from: string,
    to: string,
  ): Promise<StorageWriteResult> {
    const bucket = this.resolveBucket();
    const src = await bucket.get(this.toBucketKey(from));
    if (!src) {
      throw new StorageFileNotFoundError(from);
    }
    let bytes: Uint8Array;
    if (src.body) {
      bytes = new Uint8Array(await new Response(src.body).arrayBuffer());
    } else if (typeof src.arrayBuffer === "function") {
      bytes = new Uint8Array(await src.arrayBuffer());
    } else {
      bytes = new Uint8Array(0);
    }
    const putRes = await bucket.put(this.toBucketKey(to), bytes, {
      httpMetadata: src.httpMetadata,
      customMetadata: src.customMetadata,
    });
    return {
      key: to,
      size: bytes.byteLength,
      contentType: src.httpMetadata?.contentType ?? "application/octet-stream",
      ...(putRes
        ? { etag: putRes.httpEtag ?? `"${putRes.etag.replace(/^"|"$/g, "")}"` }
        : {}),
    };
  }

  protected override async moveObject(
    from: string,
    to: string,
  ): Promise<StorageWriteResult> {
    const result = await this.copyObject(from, to);
    if (from !== to) {
      await this.deleteObjects([from]);
    }
    return result;
  }
}
