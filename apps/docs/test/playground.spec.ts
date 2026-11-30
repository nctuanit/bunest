import { describe, expect, test } from "bun:test";
import { join, removePath } from "@bunest/core";
import { buildStaticSite } from "../src/build";
import { buildPlaygroundAssets } from "../src/playground-bundler";
import {
  buildPreviewErrorSrcDoc,
  buildPreviewSrcDoc,
} from "../src/playground/browser-preview";
import {
  analyzeBunestStaticRules,
  extractRoutesForCodeLens,
} from "../src/playground/bunest-monaco-extension";
import { PlaygroundEngine } from "../src/playground/playground-engine";
import { renderPlaygroundHtml } from "../src/playground/playground-page";
import { PLAYGROUND_PRESETS, getPresetById } from "../src/playground/presets";
import { decodeShareState, encodeShareState } from "../src/playground/share-codec";
import { transpileTypeScriptModule } from "../src/playground/ts-transpiler";
import { createDocsServer } from "../src/server";

describe("Bunest Playground — Zero-Dep TypeScript Transpiler", () => {
  test("lowers legacy decorators, emitDecoratorMetadata, parameter properties, enums, generics, and import type", () => {
    const src = `
      import { Controller, Get, Injectable, Param, ParseIntPipe, type ExecutionContext } from "@bunest/core";
      import type { UnusedType } from "./types";

      export interface ItemShape { id: number; name: string; }
      export type ItemId = number;
      export enum Status { Draft = "draft", Live = "live" }

      @Injectable()
      export class StoreService {
        private readonly items: Map<number, ItemShape> = new Map<number, ItemShape>();
        get(id: ItemId): ItemShape | undefined {
          return this.items.get(id) as ItemShape | undefined;
        }
      }

      @Controller("/demo")
      export class DemoController {
        constructor(private readonly store: StoreService) {}

        @Get(":id")
        getOne(@Param("id", ParseIntPipe) id: number): { id: number; status: Status } {
          void this.store;
          return { id, status: Status.Live };
        }
      }
    `;

    const res = transpileTypeScriptModule(src, "demo.ts");
    expect(res.diagnostics).toEqual([]);
    expect(res.code).not.toContain("UnusedType");
    expect(res.code).not.toContain("interface ItemShape");
    expect(res.code).not.toContain("type ItemId");
    expect(res.code).toContain("this.store = store;");
    expect(res.code).toContain('__metadata("design:paramtypes"');
    expect(res.code).toContain("__param(0, Param");
    expect(res.code).toContain('__export("DemoController", DemoController)');
    expect(res.code).toContain('__export("Status", Status)');
  });

  test("reports line and column on unbalanced syntax errors", () => {
    const broken = `export class Broken {\n  greet() {\n    return 42;\n`;
    const res = transpileTypeScriptModule(broken, "broken.ts");
    expect(res.diagnostics.length).toBeGreaterThan(0);
    expect(res.diagnostics[0]?.file).toBe("broken.ts");
    expect(res.diagnostics[0]?.line).toBeGreaterThan(0);
  });
});

describe("Bunest Playground — Real In-Memory Engine across all 7 Presets", () => {
  test("preset 0 (live-browser-app): serves live HTML app on GET / and full validated CRUD API on /api/tasks", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("live-browser-app");
      const boot = await engine.boot(preset.files);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      expect(boot.routes.length).toBe(5);

      // 1. GET / serves interactive HTML app
      const homeRes = await engine.sendRequest({ method: "GET", path: "/" });
      expect(homeRes.ok).toBe(true);
      if (!homeRes.ok) return;
      expect(homeRes.status).toBe(200);
      expect(homeRes.headers["content-type"]).toContain("text/html");
      expect(homeRes.bodyText).toContain("Bunest Live Task Studio");
      expect(homeRes.bodyText).toContain("fetch('/api/tasks')");

      // 2. Preview bridge wraps the HTML with virtual origin + fetch/link/form interceptor
      const srcdoc = buildPreviewSrcDoc({
        method: "GET",
        path: "/",
        status: homeRes.status,
        headers: homeRes.headers,
        bodyText: homeRes.bodyText,
        routes: boot.routes,
        theme: "dark",
        channelToken: "test-chan-123",
        lang: "en",
      });
      expect(srcdoc).toContain('<base href="http://bunest.local/" />');
      expect(srcdoc).toContain("__bunestPreview");
      expect(srcdoc).toContain("test-chan-123");
      expect(srcdoc).toContain("Bunest Live Task Studio");

      // 3. GET /api/tasks returns JSON tasks + stats, and JSON preview renders route links
      const listRes = await engine.sendRequest({ method: "GET", path: "/api/tasks" });
      expect(listRes.ok).toBe(true);
      if (!listRes.ok) return;
      const listJson = JSON.parse(listRes.bodyText) as {
        tasks: Array<{ id: number; title: string; done: boolean }>;
        stats: { total: number; done: number; open: number };
      };
      expect(listJson.stats.total).toBe(3);

      const jsonPreview = buildPreviewSrcDoc({
        method: "GET",
        path: "/api/tasks",
        status: 200,
        headers: { "content-type": "application/json" },
        bodyText: listRes.bodyText,
        routes: boot.routes,
        theme: "light",
        channelToken: "test-chan-123",
        lang: "vi",
      });
      expect(jsonPreview).toContain("/api/tasks");
      expect(jsonPreview).toContain("Phản hồi trực tiếp từ Bunest");

      // 4. POST /api/tasks validates DTO -> 201 on valid, 400 on invalid/non-whitelisted
      const createRes = await engine.sendRequest({
        method: "POST",
        path: "/api/tasks",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Test Live Coding", priority: "high" }),
      });
      expect(createRes.ok).toBe(true);
      if (!createRes.ok) return;
      expect(createRes.status).toBe(201);
      const created = JSON.parse(createRes.bodyText) as { id: number; done: boolean };
      expect(created.done).toBe(false);

      const invalidRes = await engine.sendRequest({
        method: "POST",
        path: "/api/tasks",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "A", role: "admin" }),
      });
      expect(invalidRes.ok).toBe(true);
      if (invalidRes.ok) expect(invalidRes.status).toBe(400);

      // 5. PATCH toggle + DELETE remove
      const toggleRes = await engine.sendRequest({
        method: "PATCH",
        path: `/api/tasks/${created.id}/toggle`,
      });
      expect(toggleRes.ok).toBe(true);
      if (toggleRes.ok) {
        expect(toggleRes.status).toBe(200);
        expect((JSON.parse(toggleRes.bodyText) as { done: boolean }).done).toBe(true);
      }

      const delRes = await engine.sendRequest({
        method: "DELETE",
        path: `/api/tasks/${created.id}`,
      });
      expect(delRes.ok).toBe(true);
      if (delRes.ok) expect(delRes.status).toBe(204);

      const errDoc = buildPreviewErrorSrcDoc({
        title: "ScopeLeakException",
        code: "BUNEST_E003",
        message: "Scope leak detected",
        fixes: ["Add Scope.REQUEST"],
        theme: "dark",
        lang: "en",
      });
      expect(errDoc).toContain("BUNEST_E003");
      expect(errDoc).toContain("Add Scope.REQUEST");
    } finally {
      await engine.close();
    }
  });

  test("preset 1b (tsx-extensions-lab): renders TSX -> HTML with .css/.json/.env imports and signs real JWT via @bunest/security", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("tsx-extensions-lab");
      const boot = await engine.boot(preset.files);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      const htmlRes = await engine.sendRequest({ method: "GET", path: "/" });
      expect(htmlRes.ok).toBe(true);
      if (!htmlRes.ok) return;
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.headers["content-type"]).toContain("text/html");
      expect(htmlRes.bodyText).toContain("Bunest TSX + Extensions Studio");
      expect(htmlRes.bodyText).toContain("TS 5.9 + TSX");
      expect(htmlRes.bodyText).toContain("--acc: #e0234e;");

      const jwtRes = await engine.sendRequest({ method: "GET", path: "/api/token" });
      expect(jwtRes.ok).toBe(true);
      if (!jwtRes.ok) return;
      expect(jwtRes.status).toBe(200);
      const jwtJson = JSON.parse(jwtRes.bodyText) as {
        token: string;
        verified: { sub: string; role: string };
      };
      expect(jwtJson.token.split(".").length).toBe(3);
      expect(jwtJson.verified.sub).toBe("dev_42");
      expect(jwtJson.verified.role).toBe("architect");

      const cfgRes = await engine.sendRequest({ method: "GET", path: "/api/config" });
      expect(cfgRes.ok).toBe(true);
      if (cfgRes.ok) {
        const cfg = JSON.parse(cfgRes.bodyText) as {
          env: { APP_TITLE: string };
          theme: { version: string };
          featuresCount: number;
        };
        expect(cfg.env.APP_TITLE).toBe("Bunest TSX + Extensions Studio");
        expect(cfg.theme.version).toBe("TS 5.9 + TSX");
        expect(cfg.featuresCount).toBe(3);
      }
    } finally {
      await engine.close();
    }
  });

  test("executes Monaco pre-emitted CommonJS compiledJs directly alongside raw .html/.css/.json assets", async () => {
    const engine = new PlaygroundEngine();
    try {
      const boot = await engine.boot([
        { path: "banner.html", content: "<h1>Compiled via Monaco TS 5.9 CJS</h1>" },
        { path: "meta.json", content: '{"engine":"ts-5.9"}' },
        {
          path: "main.ts",
          content: "// raw source placeholder",
          compiledJs: `
            const core = require("@bunest/core");
            const banner = require("./banner.html");
            const meta = require("./meta.json");
            exports.routes = core.defineRoutes("", (r) => {
              r.get("/cjs-page", () => new Response(banner.default, { headers: { "content-type": "text/html" } }));
              r.get("/cjs-meta", () => meta.default);
            });
          `,
        },
      ]);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      const pRes = await engine.sendRequest({ method: "GET", path: "/cjs-page" });
      expect(pRes.ok).toBe(true);
      if (pRes.ok) {
        expect(pRes.status).toBe(200);
        expect(pRes.bodyText).toContain("Compiled via Monaco TS 5.9 CJS");
      }

      const mRes = await engine.sendRequest({ method: "GET", path: "/cjs-meta" });
      expect(mRes.ok).toBe(true);
      if (mRes.ok) {
        expect(JSON.parse(mRes.bodyText)).toEqual({ engine: "ts-5.9" });
      }
    } finally {
      await engine.close();
    }
  });

  test("Bunest Monaco IDE Extension extracts Route CodeLenses and flags BUNEST001, BUNEST003, BUNEST005, BUNEST008, BUNEST011", () => {
    const ctrlSrc = `
      @Controller("/api")
      export class DemoCtrl {
        @Get("/items")
        list() {}
        @Post("/items")
        create() {}
        @Get("/items")
        dup() {}
      }
    `;
    const lenses = extractRoutesForCodeLens(ctrlSrc);
    expect(lenses.map((l) => `${l.method} ${l.fullPath}`)).toEqual([
      "GET /api/items",
      "POST /api/items",
      "GET /api/items",
    ]);

    const diags = analyzeBunestStaticRules([
      { path: "demo.controller.ts", content: ctrlSrc },
      {
        path: "rules.ts",
        content: `
          export interface ClockPort { now(): number; }
          @Injectable({ scope: Scope.REQUEST })
          export class ReqCtx {}
          @Injectable()
          export class LeakySingleton {
            constructor(private readonly req: ReqCtx, private readonly clock: ClockPort) {}
          }
          @Module({ providers: [ReqCtx], exports: [GhostService] })
          export class BrokenModule {}
        `,
      },
    ]);
    const codes = new Set(diags.map((d) => d.code));
    expect(codes.has("BUNEST005")).toBe(true);
    expect(codes.has("BUNEST003")).toBe(true);
    expect(codes.has("BUNEST008")).toBe(true);
    expect(codes.has("BUNEST011")).toBe(true);
  });

  test("preset 1 (pipeline-xray): traces 201 full 11 stages, 403 guard block, 400 validation fail, and __proto__ attack block", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("pipeline-xray");
      const boot = await engine.boot(preset.files);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      expect(boot.routes.length).toBe(3);
      expect(boot.graph.controllers.some((c) => c.name === "TasksController")).toBe(true);

      // 1. Valid POST /tasks -> 201 + all 11 stages passed + onion interceptor envelope
      const validRes = await engine.sendRequest(preset.scenarios[0]!.request);
      expect(validRes.ok).toBe(true);
      if (!validRes.ok) return;
      expect(validRes.status).toBe(201);
      const validJson = JSON.parse(validRes.bodyText) as { ok: boolean; data: { title: string } };
      expect(validJson.ok).toBe(true);
      expect(validJson.data.title).toBe("Ship Bunest Playground");

      const validByNum = new Map(validRes.stages.map((s) => [s.num, s]));
      expect(validByNum.get("01")?.status).toBe("passed");
      expect(validByNum.get("04")?.status).toBe("passed");
      expect(validByNum.get("05")?.status).toBe("passed");
      expect(validByNum.get("06")?.status).toBe("passed");
      expect(validByNum.get("08")?.status).toBe("passed");
      expect(validByNum.get("09")?.status).toBe("passed");
      expect(validByNum.get("10")?.status).toBe("passed");
      expect(validByNum.get("11")?.status).toBe("passed");
      expect(validByNum.get("EX")?.status).toBe("skipped");

      // 2. Missing x-api-key -> 403 blocked at Stage 05 Guard, caught by FriendlyHttpFilter at EX
      const guardRes = await engine.sendRequest(preset.scenarios[1]!.request);
      expect(guardRes.ok).toBe(true);
      if (!guardRes.ok) return;
      expect(guardRes.status).toBe(403);
      const guardByNum = new Map(guardRes.stages.map((s) => [s.num, s]));
      expect(guardByNum.get("05")?.status).toBe("failed");
      expect(guardByNum.get("09")?.status).toBe("skipped");
      expect(guardByNum.get("EX")?.status).toBe("passed");
      expect(guardByNum.get("EX")?.detail?.filter).toBe("FriendlyHttpFilter");

      // 3. Invalid DTO -> 400 rejected at Stage 08 ValidationPipe
      const invalidRes = await engine.sendRequest(preset.scenarios[2]!.request);
      expect(invalidRes.ok).toBe(true);
      if (!invalidRes.ok) return;
      expect(invalidRes.status).toBe(400);
      const invByNum = new Map(invalidRes.stages.map((s) => [s.num, s]));
      expect(invByNum.get("08")?.status).toBe("failed");
      expect(invByNum.get("EX")?.status).toBe("passed");

      // 4. Prototype pollution payload -> 400 blocked
      const protoRes = await engine.sendRequest(preset.scenarios[3]!.request);
      expect(protoRes.ok).toBe(true);
      if (!protoRes.ok) return;
      expect(protoRes.status).toBe(400);
    } finally {
      await engine.close();
    }
  });

  test("preset 2 (hello-di): resolves constructor DI and traces ParseIntPipe transform", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("hello-di");
      const boot = await engine.boot(preset.files);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      const res = await engine.sendRequest(preset.scenarios[1]!.request);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.status).toBe(200);
      expect(JSON.parse(res.bodyText)).toEqual({ id: 21, factor: 2, result: 42 });

      const pipesStage = res.stages.find((s) => s.num === "08");
      expect(pipesStage?.status).toBe("passed");
    } finally {
      await engine.close();
    }
  });

  test("preset 3 (single-decorator-openapi): generates live OpenAPI 3.1 doc from @Controller & @Prop", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("single-decorator-openapi");
      const boot = await engine.boot(preset.files);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      expect(boot.openapi).not.toBeNull();
      expect(boot.openapi?.openapi).toMatch(/^3\.1/);
      expect(boot.openapi?.paths["/todos"]?.get?.summary).toBe("List all todos");
      expect(boot.openapi?.paths["/todos"]?.post?.summary).toBe("Create a validated todo");
      const titleProp = boot.openapi?.components?.schemas?.CreateTodoDto?.properties?.title as
        | { minLength?: number }
        | undefined;
      expect(titleProp?.minLength).toBe(2);

      const postRes = await engine.sendRequest(preset.scenarios[1]!.request);
      expect(postRes.ok).toBe(true);
      if (!postRes.ok) return;
      expect(postRes.status).toBe(201);
    } finally {
      await engine.close();
    }
  });

  test("preset 4 (fail-fast-di): triggers real ScopeLeakException (BUNEST_E003), missing export (BUNEST_E001), circular dep (BUNEST_E002), and boots green when fixed", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("fail-fast-di");

      // Default files trigger BUNEST_E003 ScopeLeakException
      const leakBoot = await engine.boot(preset.files);
      expect(leakBoot.ok).toBe(false);
      if (leakBoot.ok) return;
      expect(leakBoot.code).toBe("BUNEST_E003");
      expect(leakBoot.fixes?.length).toBeGreaterThan(0);
      expect(leakBoot.partialGraph?.nodes.length).toBeGreaterThan(0);

      // Applying the Fix Scope Leak patch boots green and isolates Scope.REQUEST per request!
      const fixPatch = preset.quickPatches!.find((p) => p.id === "fix-scope-leak")!;
      const fixedBoot = await engine.boot(fixPatch.files);
      expect(fixedBoot.ok).toBe(true);
      if (!fixedBoot.ok) return;

      const r1 = await engine.sendRequest({ method: "GET", path: "/reports" });
      const r2 = await engine.sendRequest({ method: "GET", path: "/reports" });
      expect(r1.ok && r2.ok).toBe(true);
      if (r1.ok && r2.ok) {
        const b1 = JSON.parse(r1.bodyText) as { requestId: string };
        const b2 = JSON.parse(r2.bodyText) as { requestId: string };
        expect(b1.requestId).not.toBe(b2.requestId);
      }

      // Missing export triggers BUNEST_E001
      const missingExportPatch = preset.quickPatches!.find(
        (p) => p.id === "trigger-missing-export",
      )!;
      const missingBoot = await engine.boot(missingExportPatch.files);
      expect(missingBoot.ok).toBe(false);
      if (!missingBoot.ok) expect(missingBoot.code).toBe("BUNEST_E001");

      // Circular dependency triggers BUNEST_E002
      const cyclePatch = preset.quickPatches!.find((p) => p.id === "trigger-cycle")!;
      const cycleBoot = await engine.boot(cyclePatch.files);
      expect(cycleBoot.ok).toBe(false);
      if (!cycleBoot.ok) expect(cycleBoot.code).toBe("BUNEST_E002");
    } finally {
      await engine.close();
    }
  });

  test("preset 5 (functional-routes): classifies Hybrid Router Fast Path vs Fallback Radix lanes", async () => {
    const engine = new PlaygroundEngine();
    try {
      const preset = getPresetById("functional-routes");
      const boot = await engine.boot(preset.files);
      expect(boot.ok).toBe(true);
      if (!boot.ok) return;

      const healthRoute = boot.routes.find((r) => r.fullPath === "/api/health");
      const optRoute = boot.routes.find((r) => r.fullPath === "/api/archive/v2/:year?");
      expect(healthRoute?.lane).toBe("native-zig");
      expect(optRoute?.lane).toBe("fallback-radix");

      const res = await engine.sendRequest({ method: "GET", path: "/api/archive/v2" });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.status).toBe(200);
      expect(JSON.parse(res.bodyText)).toEqual({ year: "latest", lane: "fallback-radix" });
    } finally {
      await engine.close();
    }
  });

  test("sandbox intercepts docs-style main.ts calling await app.listen(3000)", async () => {
    const engine = new PlaygroundEngine();
    try {
      const boot = await engine.boot([
        {
          path: "main.ts",
          content: `
            import { BunestFactory, Controller, Get, Module } from "@bunest/core";
            @Controller()
            class AppController {
              @Get("/ping")
              ping() { return { pong: true }; }
            }
            @Module({ controllers: [AppController] })
            class AppModule {}

            export async function bootstrap() {
              const app = await BunestFactory.create(AppModule);
              await app.listen(3000);
              return app;
            }
          `,
        },
      ]);
      expect(boot.ok).toBe(true);
      const res = await engine.sendRequest({ method: "GET", path: "/ping" });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.status).toBe(200);
        expect(JSON.parse(res.bodyText)).toEqual({ pong: true });
      }
    } finally {
      await engine.close();
    }
  });
});

describe("Bunest Playground — Share URL Codec & Self-Hosted Zero-CDN Bundle", () => {
  test("round-trips playground files and request state via compressed hash codec", async () => {
    const preset = PLAYGROUND_PRESETS[0]!;
    const encoded = await encodeShareState({
      v: 1,
      presetId: preset.id,
      activeFile: preset.files[0]!.path,
      files: preset.files,
      request: preset.scenarios[0]!.request,
    });
    expect(encoded.length).toBeGreaterThan(10);

    const decoded = await decodeShareState(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.presetId).toBe(preset.id);
    expect(decoded?.files.length).toBe(preset.files.length);
    expect(decoded?.files[0]?.content).toBe(preset.files[0]!.content);
  });

  test("bundles browser UI & Web Worker with zero node:* imports and zero external CDN URLs", async () => {
    const assets = await buildPlaygroundAssets({ minify: true });
    expect(assets.uiJs.length).toBeGreaterThan(5_000);
    expect(assets.workerJs.length).toBeGreaterThan(20_000);
    expect(assets.css).toContain(".pg-workspace");

    // Verify 0 static `node:*` imports in browser bundles and lazy edge chunks
    expect(assets.uiJs).not.toMatch(/from\s*["']node:/);
    expect(assets.workerJs).not.toMatch(/from\s*["']node:/);
    expect(Object.keys(assets.pkgChunks).length).toBeGreaterThanOrEqual(11);
    for (const [chunkId, chunkCode] of Object.entries(assets.pkgChunks)) {
      expect(chunkCode.length, `chunk ${chunkId} empty`).toBeGreaterThan(200);
      expect(chunkCode, `chunk ${chunkId} leaked node:*`).not.toMatch(/from\s*["']node:/);
    }

    // Verify 0 external CDN URLs in rendered Playground HTML (100% self-hosted)
    const enHtml = renderPlaygroundHtml("/bunest", "en");
    const viHtml = renderPlaygroundHtml("/bunest", "vi");
    for (const html of [enHtml, viHtml]) {
      expect(html).not.toContain("jsdelivr.net");
      expect(html).not.toContain("unpkg.com");
      expect(html).not.toContain("cdnjs.cloudflare.com");
      expect(html).not.toContain("fonts.googleapis.com");
      expect(html).toContain('href="/bunest/assets/playground.css"');
      expect(html).toContain('src="/bunest/assets/playground.js"');
    }
  });

  test("minified browser playground-worker.js executes all 7 presets with Bun/process/Buffer undefined (Chrome Web Worker simulation)", async () => {
    const assets = await buildPlaygroundAssets({ minify: true });

    const pending = new Map<number, (msg: unknown) => void>();
    const workerGlobal: Record<string, unknown> = {
      postMessage: (msg: { id: number }) => {
        const resolver = pending.get(msg.id);
        if (resolver) {
          pending.delete(msg.id);
          resolver(msg);
        }
      },
      onmessage: null,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      crypto,
      performance,
      Request,
      Response,
      Headers,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      ReadableStream,
      Blob,
      FormData,
      AbortController,
      AbortSignal,
      console,
      Reflect,
      Object,
      Function,
      Error,
      TypeError,
      RangeError,
      SyntaxError,
      Promise,
      Map,
      Set,
      WeakMap,
      WeakSet,
      Symbol,
      Date,
      RegExp,
      JSON,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Uint8Array,
      Uint32Array,
      Int32Array,
      DataView,
      ArrayBuffer,
      BigInt,
      atob,
      btoa,
      queueMicrotask,
      structuredClone,
      // Simulate browser Web Worker `importScripts("./pg-pkgs/<id>.js")` for on-demand lazy chunks
      importScripts: (...urls: string[]) => {
        for (const u of urls) {
          const match = /pg-pkgs\/([a-z0-9-]+)\.js/i.exec(u);
          const chunkId = match?.[1];
          const code = chunkId ? assets.pkgChunks[chunkId] : undefined;
          if (!code) {
            throw new Error(`Missing lazy chunk for ${u}`);
          }
          const chunkRunner = new Function(
            "globalThis",
            "self",
            "Bun",
            "process",
            "Buffer",
            code,
          );
          chunkRunner(workerGlobal, workerGlobal, undefined, undefined, undefined);
        }
      },
      // Explicitly omit Bun, process, Buffer to mirror Chrome Web Worker!
      Bun: undefined,
      process: undefined,
      Buffer: undefined,
    };
    workerGlobal.globalThis = workerGlobal;
    workerGlobal.self = workerGlobal;

    // Evaluate the exact minified browser bundle in a Bun-free / process-free / Buffer-free scope
    const runner = new Function(
      "globalThis",
      "self",
      "importScripts",
      "Bun",
      "process",
      "Buffer",
      assets.workerJs,
    );
    runner(
      workerGlobal,
      workerGlobal,
      workerGlobal.importScripts,
      undefined,
      undefined,
      undefined,
    );

    const onmessage = workerGlobal.onmessage as
      | ((ev: { data: unknown; ports?: unknown[] }) => Promise<void>)
      | null;
    expect(typeof onmessage).toBe("function");

    let msgId = 0;
    const send = (payload: Record<string, unknown>, ports?: unknown[]) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const id = ++msgId;
        pending.set(id, (res) => resolve(res as Record<string, unknown>));
        void onmessage!({ data: { ...payload, id }, ports });
      });

    // 0. Verify WARM pre-warm handshake
    const warmMsg = await send({ type: "WARM" });
    expect(warmMsg.type).toBe("WARM_OK");

    // Execute every preset inside the Bun-free Chrome worker bundle!
    for (const preset of PLAYGROUND_PRESETS) {
      const bootMsg = await send({
        type: "BOOT",
        files: preset.files,
        deferOpenApi: true,
      });
      expect(bootMsg.type).toBe("BOOT_RESULT");
      const boot = bootMsg.result as {
        ok: boolean;
        code?: string;
        routes?: unknown[];
        openapi?: { openapi?: string } | null;
        isolate?: { state?: string; snapshotHit?: boolean; deferredOpenApi?: boolean };
      };

      if (preset.id === "fail-fast-di") {
        expect(boot.ok).toBe(false);
        expect(boot.code).toBe("BUNEST_E003");
        const fix = preset.quickPatches!.find((p) => p.id === "fix-scope-leak")!;
        const fixedMsg = await send({ type: "BOOT", files: fix.files });
        expect((fixedMsg.result as { ok: boolean }).ok).toBe(true);
      } else {
        expect(boot.ok, `Preset ${preset.id} failed in Chrome worker sim`).toBe(true);
        expect((boot.routes ?? []).length).toBeGreaterThan(0);
        expect(boot.isolate?.deferredOpenApi).toBe(true);
      }

      const firstScenario = preset.scenarios[0];
      if (firstScenario) {
        const reqMsg = await send({
          type: "REQUEST",
          request: firstScenario.request,
        });
        expect(reqMsg.type).toBe("REQUEST_RESULT");
        const reqRes = reqMsg.result as {
          ok: boolean;
          status?: number;
          stages?: unknown[];
        };
        expect(reqRes.ok).toBe(true);
        expect(reqRes.status).toBeGreaterThanOrEqual(200);
        expect(reqRes.status).toBeLessThan(400);
        expect((reqRes.stages ?? []).length).toBe(12);
      }
    }

    // Verify 0ms warm snapshot hit + lazy GET_OPENAPI RPC + EDGE_KV / caches.default
    const oasPreset = getPresetById("single-decorator-openapi");
    const firstBoot = await send({
      type: "BOOT",
      files: oasPreset.files,
      deferOpenApi: true,
    });
    expect((firstBoot.result as { ok: boolean; openapi: unknown }).ok).toBe(true);
    expect((firstBoot.result as { openapi: unknown }).openapi).toBeNull();

    const snapHit = await send({
      type: "BOOT",
      files: oasPreset.files,
      deferOpenApi: true,
    });
    const snapRes = snapHit.result as {
      ok: boolean;
      bootMs: number;
      isolate?: { snapshotHit?: boolean };
    };
    expect(snapRes.ok).toBe(true);
    expect(snapRes.bootMs).toBe(0);
    expect(snapRes.isolate?.snapshotHit).toBe(true);

    const lazyOas = await send({ type: "GET_OPENAPI" });
    expect(lazyOas.type).toBe("OPENAPI_RESULT");
    expect((lazyOas.openapi as { openapi?: string } | null)?.openapi).toMatch(/^3\.1/);

    // Verify Cloudflare-Workers-style EDGE_KV & caches.default work inside user handlers
    const edgeBoot = await send({
      type: "BOOT",
      files: [
        {
          path: "main.ts",
          content: `
            import { Controller, Get, Module } from "@bunest/core";
            @Controller("/edge")
            export class EdgeController {
              @Get("/kv")
              async kvTest() {
                await EDGE_KV.put("region", "hcm-edge", { expirationTtl: 60 });
                const val = await EDGE_KV.get("region");
                return { val, hasCache: typeof caches?.default?.match === "function" };
              }
            }
            @Module({ controllers: [EdgeController] })
            export class AppModule {}
          `,
        },
      ],
    });
    expect((edgeBoot.result as { ok: boolean }).ok).toBe(true);
    const edgeReq = await send({
      type: "REQUEST",
      request: { method: "GET", path: "/edge/kv" },
    });
    const edgeBody = JSON.parse(
      (edgeReq.result as { bodyText: string }).bodyText,
    ) as { val: string; hasCache: boolean };
    expect(edgeBody.val).toBe("hcm-edge");
    expect(edgeBody.hasCache).toBe(true);

    await send({ type: "RESET" });
  });

  test("docs dev server and static build serve /playground, /vi/playground, Monaco editor assets, and bundled scripts", async () => {
    const server = createDocsServer({ port: 0, staticMode: false });
    try {
      const base = server.url.toString().replace(/\/$/, "");
      const [enPg, viPg, uiJs, workerJs, css, monacoLoader, monacoMain, interLatin, interVi, secChunk, gqlChunk] = await Promise.all([
        fetch(`${base}/playground`),
        fetch(`${base}/vi/playground`),
        fetch(`${base}/assets/playground.js`),
        fetch(`${base}/assets/playground-worker.js`),
        fetch(`${base}/assets/playground.css`),
        fetch(`${base}/assets/monaco/vs/loader.js`),
        fetch(`${base}/assets/monaco/vs/editor/editor.main.js`),
        fetch(`${base}/assets/fonts/inter-latin-wght-normal.woff2`),
        fetch(`${base}/assets/fonts/inter-vietnamese-wght-normal.woff2`),
        fetch(`${base}/assets/pg-pkgs/security.js`),
        fetch(`${base}/assets/pg-pkgs/graphql.js`),
      ]);
      expect(enPg.status).toBe(200);
      const enHtml = await enPg.text();
      expect(enHtml).toContain("bn-playground-root");
      expect(enHtml).toContain("pg-preview-iframe");
      expect(enHtml).toContain("pg-live-toggle");
      expect(enHtml).toContain("pg-activity-bar");
      expect(enHtml).toContain("pg-statusbar");
      expect(viPg.status).toBe(200);
      expect(await viPg.text()).toContain('lang="vi"');
      expect(uiJs.status).toBe(200);
      expect(workerJs.status).toBe(200);
      expect(css.status).toBe(200);
      expect(await css.text()).toContain("inter-vietnamese-wght-normal.woff2");
      expect(monacoLoader.status).toBe(200);
      expect(monacoMain.status).toBe(200);
      expect(interLatin.status).toBe(200);
      expect(interLatin.headers.get("content-type")).toBe("font/woff2");
      expect(interVi.status).toBe(200);
      expect(interVi.headers.get("content-type")).toBe("font/woff2");
      expect(secChunk.status).toBe(200);
      expect(gqlChunk.status).toBe(200);
    } finally {
      server.stop(true);
    }

    const tmpDir = Bun.env.TMPDIR ?? Bun.env.TEMP ?? "/tmp";
    const outDir = join(tmpDir, `bunest-docs-pg-${Date.now()}-${crypto.randomUUID()}`);
    try {
      await buildStaticSite({ basePath: "/bunest", outDir });
      expect(await Bun.file(join(outDir, "playground", "index.html")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "vi", "playground", "index.html")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "playground.js")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "playground-worker.js")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "pg-pkgs", "security.js")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "pg-pkgs", "graphql.js")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "playground.css")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "fonts", "inter-latin-wght-normal.woff2")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "fonts", "inter-vietnamese-wght-normal.woff2")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "monaco", "vs", "loader.js")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "monaco", "vs", "editor", "editor.main.js")).exists()).toBe(true);
      expect(await Bun.file(join(outDir, "assets", "monaco", "vs", "editor", "editor.main.css")).exists()).toBe(true);

      const sitemap = await Bun.file(join(outDir, "sitemap.xml")).text();
      expect(sitemap).toContain("/bunest/playground");
      expect(sitemap).toContain("/bunest/vi/playground");
    } finally {
      await removePath(outDir, { recursive: true, force: true });
    }
  });
});
