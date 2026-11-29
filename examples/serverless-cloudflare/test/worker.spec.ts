import { describe, expect, it } from "bun:test";
import type { CloudflareKvNamespaceLike } from "@bunest/cache";
import type { CloudflareD1DatabaseLike } from "@bunest/orm";
import type { CloudflareR2BucketLike, CloudflareR2ObjectLike } from "@bunest/storage";
import worker from "../src/worker";

function createMockEnv() {
  const rows = [
    { id: 1, title: "Hello Cloudflare D1" },
    { id: 2, title: "Edge-first Bunest" },
  ];
  const db: CloudflareD1DatabaseLike = {
    prepare(_sql: string) {
      return {
        bind() {
          return this;
        },
        async all<T>() {
          return { results: rows as unknown as T[] };
        },
        async run() {
          return { success: true, meta: { changes: 0 } };
        },
      };
    },
  };

  const kvMap = new Map<string, string>();
  const kv: CloudflareKvNamespaceLike = {
    async get(key: string) {
      return kvMap.get(key) ?? null;
    },
    async put(key: string, value: string) {
      kvMap.set(key, value);
    },
    async delete(key: string) {
      kvMap.delete(key);
    },
    async list() {
      return {
        keys: [...kvMap.keys()].map((name) => ({ name })),
        list_complete: true,
      };
    },
  };

  const r2Map = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const bucket: CloudflareR2BucketLike = {
    async put(key, value, options) {
      let raw: Uint8Array;
      if (typeof value === "string") {
        raw = new TextEncoder().encode(value);
      } else if (value instanceof Uint8Array) {
        raw = value;
      } else {
        raw = new Uint8Array(value as ArrayBuffer);
      }
      r2Map.set(key, {
        bytes: raw,
        contentType: options?.httpMetadata?.contentType,
      });
      return {
        key,
        size: raw.byteLength,
        etag: "etag-1",
        httpMetadata: options?.httpMetadata,
        uploaded: new Date(),
      };
    },
    async get(key): Promise<CloudflareR2ObjectLike | null> {
      const entry = r2Map.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        etag: "etag-1",
        httpMetadata: { contentType: entry.contentType },
        uploaded: new Date(),
        body: new ReadableStream({
          start(c) {
            c.enqueue(entry.bytes);
            c.close();
          },
        }),
        async arrayBuffer() {
          return entry.bytes.buffer.slice(
            entry.bytes.byteOffset,
            entry.bytes.byteOffset + entry.bytes.byteLength,
          ) as ArrayBuffer;
        },
      };
    },
    async head(key) {
      const entry = r2Map.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        etag: "etag-1",
        uploaded: new Date(),
      };
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) r2Map.delete(k);
    },
    async list() {
      return {
        objects: [...r2Map.entries()].map(([key, v]) => ({
          key,
          size: v.bytes.byteLength,
          etag: "etag-1",
          uploaded: new Date(),
        })),
        truncated: false,
      };
    },
  };

  return { APP_NAME: "Cloudflare Edge Demo", DB: db, CACHE: kv, BUCKET: bucket };
}

describe("examples/serverless-cloudflare", () => {
  it("handles HTTP fetch with D1 + KV waitUntil + R2, plus scheduled() and queue()", async () => {
    const env = createMockEnv();
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
      passThroughOnException() {},
    };

    // 1. D1 read populates KV asynchronously via ctx.waitUntil
    const first = await worker.fetch(
      new Request("https://edge.example.com/api/notes"),
      env,
      ctx,
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      source: "d1",
      notes: [
        { id: 1, title: "Hello Cloudflare D1" },
        { id: 2, title: "Edge-first Bunest" },
      ],
    });
    await Promise.all(pending.splice(0));

    // 2. Second read hits Cloudflare KV cache
    const second = await worker.fetch(
      new Request("https://edge.example.com/api/notes"),
      env,
      ctx,
    );
    expect(second.status).toBe(200);
    expect(((await second.json()) as { source: string }).source).toBe("kv");

    // 3. Cloudflare R2 upload & download
    const putRes = await worker.fetch(
      new Request("https://edge.example.com/api/files/greeting.txt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: "hello r2" }),
      }),
      env,
      ctx,
    );
    expect(putRes.status).toBe(201);
    const getRes = await worker.fetch(
      new Request("https://edge.example.com/api/files/greeting.txt"),
      env,
      ctx,
    );
    expect(await getRes.json()).toEqual({
      key: "greeting.txt",
      content: "hello r2",
    });

    // 4. Scheduled Cron trigger
    await worker.scheduled(
      { cron: "0 * * * *", scheduledTime: Date.now() },
      env,
      ctx,
    );

    // 5. Cloudflare Queue batch with partial ack/retry
    const acked: string[] = [];
    const retried: string[] = [];
    await worker.queue(
      {
        queue: "notifications",
        ackAll() {},
        retryAll() {},
        messages: [
          {
            id: "m1",
            timestamp: new Date(),
            body: { message: "Welcome!" },
            ack: () => acked.push("m1"),
            retry: () => retried.push("m1"),
          },
          {
            id: "m2",
            timestamp: new Date(),
            body: { message: "FAIL_ME" },
            ack: () => acked.push("m2"),
            retry: () => retried.push("m2"),
          },
        ],
      },
      env,
      ctx,
    );
    expect(acked).toEqual(["m1"]);
    expect(retried).toEqual(["m2"]);

    // 6. Health endpoint reflects triggers
    const health = await worker.fetch(
      new Request("https://edge.example.com/api/health"),
      env,
      ctx,
    );
    expect(await health.json()).toEqual({
      status: "ok",
      app: "Cloudflare Edge Demo",
      cronRuns: 1,
      processedJobs: 1,
    });
  });
});
