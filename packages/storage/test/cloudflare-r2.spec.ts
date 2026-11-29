import { describe, expect, it } from "bun:test";
import { Controller, Get, Module, Post } from "@bunest/core";
import { createCloudflareHandler } from "@bunest/core/serverless";
import {
  CloudflareR2Disk,
  Storage,
  StorageModule,
  type CloudflareR2BucketLike,
  type CloudflareR2ObjectLike,
} from "../src/index";

async function toMockBytes(
  value: string | Uint8Array | ArrayBuffer | ReadableStream<Uint8Array> | Blob,
): Promise<Uint8Array> {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array(await new Response(value).arrayBuffer());
}

function createMockR2Bucket(): CloudflareR2BucketLike {
  const objects = new Map<
    string,
    { bytes: Uint8Array; obj: CloudflareR2ObjectLike }
  >();

  return {
    async put(key, value, opts) {
      const bytes = await toMockBytes(value);
      const obj: CloudflareR2ObjectLike = {
        key,
        size: bytes.byteLength,
        etag: `etag-${bytes.byteLength}`,
        uploaded: new Date(),
        httpMetadata: opts?.httpMetadata,
        customMetadata: opts?.customMetadata,
      };
      objects.set(key, { bytes, obj });
      return obj;
    },
    async get(key, opts) {
      const entry = objects.get(key);
      if (!entry) return null;
      let slice = entry.bytes;
      if (opts?.range?.offset !== undefined) {
        const start = opts.range.offset;
        const end =
          opts.range.length !== undefined ? start + opts.range.length : slice.length;
        slice = slice.subarray(start, end);
      }
      return {
        ...entry.obj,
        body: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(slice);
            c.close();
          },
        }),
        async arrayBuffer() {
          return slice.slice().buffer;
        },
      };
    },
    async head(key) {
      return objects.get(key)?.obj ?? null;
    },
    async delete(keys) {
      const arr = Array.isArray(keys) ? keys : [keys];
      for (const k of arr) objects.delete(k);
    },
    async list(opts) {
      const prefix = opts?.prefix ?? "";
      const matched = [...objects.values()]
        .filter((e) => e.obj.key.startsWith(prefix))
        .map((e) => e.obj);
      return { objects: matched, truncated: false };
    },
  };
}

describe("Phase 4: @bunest/storage CloudflareR2Disk (ADR-021)", () => {
  it("resolves dynamic R2Bucket binding ('BUCKET') per Cloudflare Workers request and supports put/get/range/head/list/copy/move/delete", async () => {
    @Controller("/files")
    class FilesController {
      constructor(private readonly storage: Storage) {}

      @Post("/demo")
      async upload() {
        await this.storage.disk().put("notes/hello.txt", "hello-cloudflare-r2", {
          contentType: "text/plain",
        });
        return { uploaded: true };
      }

      @Get("/demo")
      async read() {
        const disk = this.storage.disk();
        const file = await disk.get("notes/hello.txt");
        const text = await new Response(file.body).text();
        const ranged = await disk.get("notes/hello.txt", {
          range: { start: 0, end: 4 },
        });
        const partial = await new Response(ranged.body).text();
        const page = await disk.list({ prefix: "notes/" });
        await disk.copy("notes/hello.txt", "notes/copy.txt");
        await disk.delete("notes/hello.txt");
        return {
          text,
          partial,
          listed: page.entries.map((e) => e.key),
          copyExists: await disk.exists("notes/copy.txt"),
          origExists: await disk.exists("notes/hello.txt"),
        };
      }
    }

    @Module({
      imports: [
        StorageModule.forRoot({
          default: "r2",
          disks: {
            r2: new CloudflareR2Disk({ binding: "BUCKET", prefix: "app" }),
          },
        }),
      ],
      controllers: [FilesController],
    })
    class R2AppModule {}

    await using worker = createCloudflareHandler<{ BUCKET: CloudflareR2BucketLike }>(
      R2AppModule,
      { logger: false },
    );
    const bucket = createMockR2Bucket();

    const up = await worker.fetch(
      new Request("https://edge.test/files/demo", { method: "POST" }),
      { BUCKET: bucket },
    );
    expect(up.status).toBe(201);

    const dl = await worker.fetch(
      new Request("https://edge.test/files/demo"),
      { BUCKET: bucket },
    );
    expect(dl.status).toBe(200);
    expect(await dl.json()).toEqual({
      text: "hello-cloudflare-r2",
      partial: "hello",
      listed: ["notes/hello.txt"],
      copyExists: true,
      origExists: false,
    });
  });
});
