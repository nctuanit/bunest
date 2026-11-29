import { describe, expect, it } from "bun:test";
import { resolve } from "../../src/index";
import {
  REFLECT_METADATA_STORE_SYMBOL as EDGE_SYMBOL,
  createReflectMetadataApi as createEdgeApi,
  getReflectMetadataStore as getEdgeStore,
  installReflectMetadataShim as installEdgeShim,
} from "../../src/common/metadata/reflect-shim.edge";
import {
  REFLECT_METADATA_STORE_SYMBOL,
  getReflectMetadataStore,
} from "../../src/common/metadata/reflect-shim";

const metadataDir = resolve(import.meta.dir, "../../src/common/metadata");

async function buildIsolated(entryPath: string): Promise<{
  minBytes: number;
  gzipBytes: number;
  text: string;
}> {
  const result = await Bun.build({
    entrypoints: [entryPath],
    target: "bun",
    format: "esm",
    minify: true,
    plugins: [
      {
        name: "externalize-imports",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (!args.importer) return null;
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });
  expect(result.success).toBe(true);
  const text = await result.outputs[0]!.text();
  const bytes = new TextEncoder().encode(text);
  return {
    minBytes: bytes.byteLength,
    gzipBytes: Bun.gzipSync(bytes).byteLength,
    text,
  };
}

async function buildSideEffectOnly(entryPath: string): Promise<{
  minBytes: number;
  gzipBytes: number;
}> {
  const result = await Bun.build({
    entrypoints: ["virtual:app-entry.ts"],
    target: "bun",
    format: "esm",
    minify: true,
    plugins: [
      {
        name: "virtual-side-effect-entry",
        setup(build) {
          build.onResolve({ filter: /^virtual:app-entry\.ts$/ }, (args) => ({
            path: args.path,
            namespace: "virtual-entry",
          }));
          build.onLoad({ filter: /.*/, namespace: "virtual-entry" }, () => ({
            contents: `import ${JSON.stringify(entryPath)};`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  expect(result.success).toBe(true);
  const text = await result.outputs[0]!.text();
  const bytes = new TextEncoder().encode(text);
  return {
    minBytes: bytes.byteLength,
    gzipBytes: Bun.gzipSync(bytes).byteLength,
  };
}

describe("Metadata & Reflector Size Budgets", () => {
  it("keeps reflect-shim.ts within minified (<= 1,850 B) and gzip (<= 900 B) budgets", async () => {
    const { minBytes, gzipBytes } = await buildIsolated(
      resolve(metadataDir, "reflect-shim.ts"),
    );
    expect(minBytes).toBeLessThanOrEqual(1850);
    expect(gzipBytes).toBeLessThanOrEqual(900);
  });

  it("keeps reflect-shim.edge.ts within standalone (<= 1,350 B), in-app (<= 1,250 B), and gzip (<= 700 B) budgets", async () => {
    const edgePath = resolve(metadataDir, "reflect-shim.edge.ts");
    const standalone = await buildIsolated(edgePath);
    const inApp = await buildSideEffectOnly(edgePath);

    expect(standalone.minBytes).toBeLessThanOrEqual(1350);
    expect(standalone.gzipBytes).toBeLessThanOrEqual(700);
    expect(inApp.minBytes).toBeLessThanOrEqual(1250);
    expect(inApp.gzipBytes).toBeLessThanOrEqual(700);
  });

  it("keeps reflector.ts isolated size within minified (<= 1,650 B) and gzip (<= 830 B) budgets without ternary.util", async () => {
    const { minBytes, gzipBytes, text } = await buildIsolated(
      resolve(metadataDir, "reflector.ts"),
    );
    expect(text).not.toContain("ternary.util");
    expect(text).not.toContain("type-guards.util");
    expect(minBytes).toBeLessThanOrEqual(1650);
    expect(gzipBytes).toBeLessThanOrEqual(830);
  });
});

describe("Slim Edge Reflect Metadata Shim (reflect-shim.edge.ts)", () => {
  it("shares the canonical Symbol.for('bunest:reflect:metadata') WeakMap store", () => {
    expect<symbol>(EDGE_SYMBOL).toBe(REFLECT_METADATA_STORE_SYMBOL);
    expect(getEdgeStore()).toBe(getReflectMetadataStore());
  });

  it("installs the 8 core methods idempotently without overwriting existing methods and omits decorate/getMetadataKeys", () => {
    const target: Record<string, unknown> = {};
    const customDefine = () => "existing";
    target.defineMetadata = customDefine;

    installEdgeShim(target);

    expect(target.defineMetadata).toBe(customDefine);
    for (const method of [
      "getMetadata",
      "getOwnMetadata",
      "hasMetadata",
      "hasOwnMetadata",
      "deleteMetadata",
      "getOwnMetadataKeys",
      "metadata",
    ]) {
      expect(typeof target[method]).toBe("function");
      expect(Object.keys(target)).not.toContain(method);
    }

    expect(target.decorate).toBeUndefined();
    expect(target.getMetadataKeys).toBeUndefined();

    // Idempotent second call
    const prevGet = target.getMetadata;
    installEdgeShim(target);
    expect(target.getMetadata).toBe(prevGet);
  });

  it("implements all 8 metadata methods with inheritance, undefined shadowing, symbol keys, delete pruning, and TypeError validation", () => {
    const api = createEdgeApi(new WeakMap());

    class Base {
      action() {}
    }
    class Child extends Base {}

    const SYM = Symbol("edge:key");
    const PROP = Symbol("edge:prop");

    api.defineMetadata("role", "base", Base);
    api.defineMetadata("inherited", 42, Base);
    api.defineMetadata("shadow", "parent", Base);
    api.defineMetadata("role", "child", Child);
    api.defineMetadata("shadow", undefined, Child);
    api.defineMetadata(SYM, { ok: true }, Base, PROP);

    expect(api.hasOwnMetadata("role", Base)).toBe(true);
    expect(api.hasOwnMetadata("role", Child)).toBe(true);
    expect(api.hasOwnMetadata("inherited", Child)).toBe(false);
    expect(api.hasMetadata("inherited", Child)).toBe(true);
    expect(api.getOwnMetadata("role", Child)).toBe("child");
    expect(api.getMetadata("inherited", Child)).toBe(42);
    expect(api.hasOwnMetadata("shadow", Child)).toBe(true);
    expect(api.getMetadata("shadow", Child)).toBeUndefined();
    expect(api.getMetadata(SYM, Child, PROP)).toEqual({ ok: true });
    expect(api.getOwnMetadataKeys(Child)).toEqual(["role", "shadow"]);
    expect(api.getOwnMetadataKeys(Child, "missing")).toEqual([]);

    // undefined vs "undefined" propertyKey distinction & null-prototype target
    const nullProto = Object.create(null) as object;
    api.defineMetadata("k", 1, nullProto);
    api.defineMetadata("k", 2, nullProto, "undefined");
    expect(api.getMetadata("k", nullProto)).toBe(1);
    expect(api.getMetadata("k", nullProto, "undefined")).toBe(2);

    // metadata() decorator factory
    const dec = api.metadata("meta:tag", "edge-ok");
    dec(Base.prototype, "action");
    expect(api.getMetadata("meta:tag", Child.prototype, "action")).toBe(
      "edge-ok",
    );

    // deleteMetadata deletes own-only
    expect(api.deleteMetadata("inherited", Child)).toBe(false);
    expect(api.deleteMetadata("role", Child)).toBe(true);
    expect(api.deleteMetadata("role", Child)).toBe(false);
    expect(api.getMetadata("role", Child)).toBe("base");

    // TypeError validation
    expect(() =>
      api.defineMetadata("k", "v", null as unknown as object),
    ).toThrow(TypeError);
    expect(() => api.getMetadata("k", 123 as unknown as object)).toThrow(
      TypeError,
    );
    expect(() => api.getOwnMetadata("k", "s" as unknown as object)).toThrow(
      TypeError,
    );
    expect(() => api.hasMetadata("k", undefined as unknown as object)).toThrow(
      TypeError,
    );
    expect(() => api.hasOwnMetadata("k", false as unknown as object)).toThrow(
      TypeError,
    );
    expect(() => api.deleteMetadata("k", null as unknown as object)).toThrow(
      TypeError,
    );
    expect(() => api.getOwnMetadataKeys(null as unknown as object)).toThrow(
      TypeError,
    );
    expect(() =>
      api.metadata("k", "v")({}, 123 as unknown as PropertyKey),
    ).toThrow(TypeError);
  });
});
