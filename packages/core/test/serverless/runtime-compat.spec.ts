import { describe, expect, it } from "bun:test";
import {
  Controller,
  Get,
  Module,
  createCompressionMiddleware,
  signCookieValue,
  unsignCookieValue,
  pureCrc32,
  pureFastHash64,
  pureHmacSha256Bytes,
  pureSha256Bytes,
  pureUuidv7,
  encodeDigest,
  isValidUuid,
  runtimeDeepEquals,
  runtimeInspect,
  toUtf8Bytes,
  webCompressBytes,
} from "../../src/index";
import { ConfigModule, ConfigService } from "../../src/config/index";
import * as fsEdge from "../../src/common/runtime/fs-runtime.edge";
import { createCloudflareHandler } from "../../src/serverless/index";

describe("Phase 1: WinterTC / Edge Runtime Compatibility Layer (ADR-021)", () => {
  it("pureSha256Bytes & pureHmacSha256Bytes match Bun.CryptoHasher byte-for-byte across edge lengths & UTF-8", () => {
    const inputs = [
      "",
      "a",
      "abc",
      "bunest-serverless-edge-support-🚀",
      "x".repeat(55),
      "x".repeat(56),
      "x".repeat(63),
      "x".repeat(64),
      "x".repeat(65),
      "x".repeat(128),
      "x".repeat(500),
    ];

    for (const text of inputs) {
      const bunHex = Bun.CryptoHasher.hash("sha256", text, "hex");
      const pureHex = encodeDigest(pureSha256Bytes(toUtf8Bytes(text)), "hex");
      expect(pureHex).toBe(bunHex);

      const bunB64 = Bun.CryptoHasher.hash("sha256", text, "base64");
      const pureB64 = encodeDigest(pureSha256Bytes(toUtf8Bytes(text)), "base64");
      expect(pureB64).toBe(bunB64);

      const bunB64Url = Bun.CryptoHasher.hash("sha256", text, "base64url");
      const pureB64Url = encodeDigest(pureSha256Bytes(toUtf8Bytes(text)), "base64url");
      expect(pureB64Url).toBe(bunB64Url);
    }

    // HMAC-SHA256 with short key, exact 64-byte key, and >64-byte hashed key
    const secrets = ["s", "super-secret-key", "k".repeat(64), "k".repeat(100)];
    for (const secret of secrets) {
      for (const msg of ["", "hello world", "payload-🔐".repeat(10)]) {
        const bunMac = new Bun.CryptoHasher("sha256", secret)
          .update(msg)
          .digest("base64url");
        const pureMac = encodeDigest(
          pureHmacSha256Bytes(toUtf8Bytes(secret), toUtf8Bytes(msg)),
          "base64url",
        );
        expect(pureMac).toBe(bunMac);
      }
    }
  });

  it("pureCrc32 matches Bun.hash.crc32 and pureUuidv7 produces monotonic valid RFC 9562 UUIDv7", () => {
    for (const s of ["", "123456789", "bunest-serverless", "⚡".repeat(50)]) {
      expect(pureCrc32(toUtf8Bytes(s))).toBe(Bun.hash.crc32(s));
    }

    const h1 = pureFastHash64(toUtf8Bytes("alpha"));
    const h2 = pureFastHash64(toUtf8Bytes("beta"));
    expect(typeof h1).toBe("bigint");
    expect(h1).not.toBe(h2);

    const ids = Array.from({ length: 20 }, () => pureUuidv7());
    for (const id of ids) {
      expect(isValidUuid(id, 7)).toBe(true);
    }
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
  });

  it("webCompressBytes compresses gzip and deflate cleanly", async () => {
    const payload = toUtf8Bytes("hello serverless edge world! ".repeat(80));
    const gz = await webCompressBytes(payload, "gzip");
    expect(gz.byteLength).toBeLessThan(payload.byteLength);
    expect(new TextDecoder().decode(Bun.gunzipSync(gz))).toBe(
      "hello serverless edge world! ".repeat(80),
    );

    const def = await webCompressBytes(payload, "deflate");
    expect(def.byteLength).toBeLessThan(payload.byteLength);
    const decompressed = await new Response(
      new Response(def).body!.pipeThrough(new DecompressionStream("deflate")),
    ).text();
    expect(decompressed).toBe("hello serverless edge world! ".repeat(80));
  });

  it("signed cookies, runtimeDeepEquals, runtimeInspect, and compression middleware work cleanly", async () => {
    const signed = signCookieValue("session-123", "cookie-secret");
    expect(unsignCookieValue(signed, ["cookie-secret"])).toBe("session-123");
    expect(unsignCookieValue(signed, ["wrong-secret"])).toBe(false);

    expect(runtimeDeepEquals({ a: [1, 2] }, { a: [1, 2] })).toBe(true);
    expect(runtimeDeepEquals({ a: [1, 2] }, { a: [1, 3] })).toBe(false);
    expect(runtimeInspect({ ok: true })).toContain("ok");

    const mw = createCompressionMiddleware({ threshold: 10 });
    const req = new Request("http://localhost/test", {
      headers: { "accept-encoding": "gzip" },
    });
    const res = await mw(
      req,
      {} as any,
      async () =>
        new Response("bunest-compression-test ".repeat(20), {
          headers: { "content-type": "text/plain" },
        }),
    );
    expect(res?.headers.get("content-encoding")).toBe("gzip");
  });

  it("fs-runtime.edge.ts throws BUNEST_E061 for disk/subprocess ops and returns false for existsSyncPath", async () => {
    expect(fsEdge.existsSyncPath("/etc/hosts")).toBe(false);
    expect(fsEdge.realpathSyncOf("/app/index.js")).toBe("/app/index.js");
    expect(await fsEdge.realpathOf("/app/index.js")).toBe("/app/index.js");

    let caught: (Error & { code?: string }) | undefined;
    try {
      await fsEdge.ensureDir("/tmp/test");
    } catch (err) {
      caught = err as Error & { code?: string };
    }
    expect(caught?.code).toBe("BUNEST_E061");

    let spawnErr: (Error & { code?: string }) | undefined;
    try {
      await fsEdge.runSubprocess(["echo", "hi"]);
    } catch (err) {
      spawnErr = err as Error & { code?: string };
    }
    expect(spawnErr?.code).toBe("BUNEST_E061");
  });

  it("ConfigService reads per-request ambient ServerlessEnv without cross-request cache leakage", async () => {
    @Controller("/cfg")
    class CfgController {
      constructor(private readonly config: ConfigService) {}

      @Get()
      read() {
        return { apiKey: this.config.get("CF_API_KEY") };
      }
    }

    @Module({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, cache: true })],
      controllers: [CfgController],
    })
    class CfgModule {}

    await using worker = createCloudflareHandler<{ CF_API_KEY: string }>(
      CfgModule,
      { logger: false },
    );

    const [r1, r2] = await Promise.all([
      worker.fetch(new Request("https://edge.test/cfg"), { CF_API_KEY: "tenant-a" }),
      worker.fetch(new Request("https://edge.test/cfg"), { CF_API_KEY: "tenant-b" }),
    ]);

    expect(await r1.json()).toEqual({ apiKey: "tenant-a" });
    expect(await r2.json()).toEqual({ apiKey: "tenant-b" });
  });

  it("async-context.edge.ts supports runtime AsyncLocalStorage and pure-browser stack fallback without static node:async_hooks", async () => {
    const edgeMod = await import("../../src/common/runtime/async-context.edge");
    const storage = new edgeMod.ContextStorage<{ reqId: string }>();
    expect(storage.getStore()).toBeUndefined();
    const out = await storage.run({ reqId: "r-1" }, async () => {
      await Promise.resolve();
      return storage.getStore()?.reqId;
    });
    expect(out).toBe("r-1");
    expect(storage.getStore()).toBeUndefined();

    // Verify pure TC39 AsyncContext.Variable path when provided on globalThis
    const g = globalThis as Record<PropertyKey, unknown>;
    const prevAsyncContext = g.AsyncContext;
    class FakeVariable<T> {
      private current: T | undefined;
      get(): T | undefined {
        return this.current;
      }
      run<R>(value: T | undefined, fn: () => R): R {
        const prev = this.current;
        this.current = value;
        try {
          return fn();
        } finally {
          this.current = prev;
        }
      }
    }
    g.AsyncContext = { Variable: FakeVariable };
    try {
      const tc39Storage = new edgeMod.ContextStorage<string>();
      expect(tc39Storage.run("edge-val", () => tc39Storage.getStore())).toBe(
        "edge-val",
      );
      expect(tc39Storage.getStore()).toBeUndefined();
    } finally {
      if (prevAsyncContext === undefined) {
        delete g.AsyncContext;
      } else {
        g.AsyncContext = prevAsyncContext;
      }
    }
  });
});
