import { describe, expect, it } from "bun:test";
import { Controller, Get, Module } from "@bunest/core";
import { createCloudflareHandler } from "@bunest/core/serverless";
import {
  CacheModule,
  CacheService,
  CloudflareKvCacheStore,
  UpstashRedisCacheStore,
  type CloudflareKvNamespaceLike,
} from "../src/index";

function createMockKv(): CloudflareKvNamespaceLike {
  const map = new Map<string, string>();
  return {
    async get(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    async put(key: string, value: string) {
      map.set(key, value);
    },
    async delete(key: string) {
      map.delete(key);
    },
    async list(opts) {
      const prefix = opts?.prefix ?? "";
      const keys = [...map.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

describe("Phase 4: @bunest/cache Serverless Stores (Cloudflare KV & Upstash Redis REST)", () => {
  it("CloudflareKvCacheStore resolves dynamic binding ('CACHE') per Cloudflare Workers invocation", async () => {
    @Controller("/kv")
    class KvController {
      constructor(private readonly cache: CacheService) {}

      @Get()
      async run() {
        await this.cache.set("greeting", { msg: "hello-edge" }, 120_000);
        return this.cache.get("greeting");
      }
    }

    @Module({
      imports: [
        CacheModule.register({
          store: new CloudflareKvCacheStore({
            binding: "CACHE",
            keyPrefix: "app:",
          }),
        }),
      ],
      controllers: [KvController],
    })
    class KvAppModule {}

    await using worker = createCloudflareHandler<{ CACHE: CloudflareKvNamespaceLike }>(
      KvAppModule,
      { logger: false },
    );

    const kv = createMockKv();
    const res = await worker.fetch(new Request("https://edge.test/kv"), { CACHE: kv });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ msg: "hello-edge" });
    expect(await kv.get("app:greeting")).toBe(JSON.stringify({ msg: "hello-edge" }));
  });

  it("UpstashRedisCacheStore executes GET/SET/DEL/MGET/MSET/TTL/SCAN over HTTP fetch()", async () => {
    const backing = new Map<string, string>();
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      const body = JSON.parse(String(init?.body ?? "[]"));
      const runOne = (cmd: (string | number)[]) => {
        const op = String(cmd[0]).toUpperCase();
        if (op === "SET") {
          backing.set(String(cmd[1]), String(cmd[2]));
          return { result: "OK" };
        }
        if (op === "GET") {
          return { result: backing.get(String(cmd[1])) ?? null };
        }
        if (op === "DEL") {
          let n = 0;
          for (const k of cmd.slice(1)) {
            if (backing.delete(String(k))) n++;
          }
          return { result: n };
        }
        if (op === "EXISTS") {
          return { result: backing.has(String(cmd[1])) ? 1 : 0 };
        }
        if (op === "PTTL") {
          return { result: backing.has(String(cmd[1])) ? 5000 : -2 };
        }
        if (op === "MGET") {
          return {
            result: cmd.slice(1).map((k) => backing.get(String(k)) ?? null),
          };
        }
        if (op === "SCAN") {
          const match = String(cmd[3] ?? "*").replace(/\*$/, "");
          const keys = [...backing.keys()].filter((k) => k.startsWith(match));
          return { result: ["0", keys] };
        }
        return { result: "OK" };
      };
      if (u.endsWith("/pipeline")) {
        return new Response(JSON.stringify((body as any[]).map(runOne)), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify(runOne(body)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const store = new UpstashRedisCacheStore({
      url: "https://mock.upstash.io",
      token: "upstash-token",
      keyPrefix: "sls:",
      fetchImpl: mockFetch,
    });

    await store.set("user:1", { name: "Ada" }, 60_000);
    expect(await store.has("user:1")).toBe(true);
    expect(await store.get("user:1")).toEqual({ name: "Ada" });
    expect(await store.ttl("user:1")).toBe(5000);

    await store.mset([
      ["user:2", { name: "Grace" }],
      ["user:3", { name: "Linus" }],
    ]);
    expect(await store.mget(["user:1", "user:2", "missing"])).toEqual([
      { name: "Ada" },
      { name: "Grace" },
      undefined,
    ]);
    expect((await store.keys("user:")).sort()).toEqual(["user:1", "user:2", "user:3"]);
    expect(await store.deleteByPrefix("user:")).toBe(3);
    expect(await store.has("user:1")).toBe(false);
  });
});
