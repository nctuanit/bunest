/**
 * Slim 8-method Edge Reflect Metadata shim for Cloudflare Workers & Deno Deploy (ADR-021).
 *
 * Selected by `createEdgeResolvePlugin()` in `bunest build --preset=cloudflare|deno-deploy`
 * (disable with `--full-reflect` or `plugin.slimReflectShim: false`).
 *
 * Omits `Reflect.decorate` (Bun's `__legacyDecorateClassTS` has an inline fallback loop)
 * and `Reflect.getMetadataKeys` (0 runtime callers in Bunest's Edge path) while preserving
 * all 4 public exports and full idempotent coexistence with upstream `reflect-metadata`.
 */

export const REFLECT_METADATA_STORE_SYMBOL = Symbol.for(
  "bunest:reflect:metadata",
);

export type ReflectMetadataStore = WeakMap<
  object,
  Map<PropertyKey | undefined, Map<unknown, unknown>>
> & { _epoch?: number };

export interface ReflectMetadataApi {
  defineMetadata(
    metadataKey: unknown,
    metadataValue: unknown,
    target: object,
    propertyKey?: PropertyKey,
  ): void;
  getMetadata(
    metadataKey: unknown,
    target: object,
    propertyKey?: PropertyKey,
  ): unknown;
  getOwnMetadata(
    metadataKey: unknown,
    target: object,
    propertyKey?: PropertyKey,
  ): unknown;
  hasMetadata(
    metadataKey: unknown,
    target: object,
    propertyKey?: PropertyKey,
  ): boolean;
  hasOwnMetadata(
    metadataKey: unknown,
    target: object,
    propertyKey?: PropertyKey,
  ): boolean;
  deleteMetadata(
    metadataKey: unknown,
    target: object,
    propertyKey?: PropertyKey,
  ): boolean;
  getOwnMetadataKeys(target: object, propertyKey?: PropertyKey): unknown[];
  metadata(
    metadataKey: unknown,
    metadataValue: unknown,
  ): {
    (target: Function): void;
    (target: object, propertyKey: PropertyKey): void;
  };
  getMetadataKeys?(target: object, propertyKey?: PropertyKey): unknown[];
  decorate?(
    decorators: readonly Function[],
    target: object,
    propertyKey?: PropertyKey,
    attributes?: PropertyDescriptor | null,
  ): unknown;
}

const getProto = Object.getPrototypeOf;

const fail = (): never => {
  throw new TypeError();
};

const assertObj = (v: unknown): object =>
  (typeof v === "object" && v !== null) || typeof v === "function" ? v : fail();

const toKey = (k: unknown): PropertyKey | undefined =>
  k === undefined || typeof k === "symbol" ? k : String(k);

export function getReflectMetadataStore(): ReflectMetadataStore {
  return ((globalThis as Record<PropertyKey, unknown>)[
    REFLECT_METADATA_STORE_SYMBOL
  ] ??= new WeakMap()) as ReflectMetadataStore;
}

export function createReflectMetadataApi(
  store: ReflectMetadataStore = getReflectMetadataStore(),
): ReflectMetadataApi {
  const mapOf = (
    t: unknown,
    pk: unknown,
    create?: 1,
  ): Map<unknown, unknown> | undefined => {
    const o = assertObj(t);
    const k = toKey(pk);
    let tm = store.get(o);
    if (!tm) {
      if (!create) return;
      store.set(o, (tm = new Map()));
    }
    let pm = tm.get(k);
    if (!pm && create) tm.set(k, (pm = new Map()));
    return pm;
  };

  const find = (mk: unknown, t: unknown, pk: unknown) => {
    const k = toKey(pk);
    for (let c: object | null = assertObj(t); c; c = getProto(c)) {
      const m = store.get(c)?.get(k);
      if (m?.has(mk)) return m;
    }
  };

  const defineMetadata: ReflectMetadataApi["defineMetadata"] = (
    mk,
    mv,
    t,
    pk?,
  ) => {
    mapOf(t, pk, 1)!.set(mk, mv);
    store._epoch = (store._epoch || 0) + 1;
  };

  return {
    defineMetadata,
    hasOwnMetadata: (mk, t, pk?) => !!mapOf(t, pk)?.has(mk),
    hasMetadata: (mk, t, pk?) => !!find(mk, t, pk),
    getOwnMetadata: (mk, t, pk?) => mapOf(t, pk)?.get(mk),
    getMetadata: (mk, t, pk?) => find(mk, t, pk)?.get(mk),
    getOwnMetadataKeys: (t, pk?) => [...(mapOf(t, pk)?.keys() ?? [])],
    deleteMetadata(mk, t, pk?) {
      const tm = store.get(assertObj(t));
      const k = toKey(pk);
      const pm = tm?.get(k);
      const ok = !!pm?.delete(mk);
      if (ok) {
        if (!pm!.size) tm!.delete(k);
        store._epoch = (store._epoch || 0) + 1;
      }
      return ok;
    },
    metadata: (mk, mv) =>
      ((t: object, pk?: PropertyKey) => {
        if (
          pk !== undefined &&
          typeof pk !== "string" &&
          typeof pk !== "symbol"
        ) {
          fail();
        }
        defineMetadata(mk, mv, t, pk);
      }) as ReturnType<ReflectMetadataApi["metadata"]>,
  };
}

export function installReflectMetadataShim(
  targetReflect: Record<string, unknown> = Reflect as unknown as Record<
    string,
    unknown
  >,
  store?: ReflectMetadataStore,
): void {
  const api = createReflectMetadataApi(store);
  for (const name in api) {
    if (typeof targetReflect[name] !== "function") {
      Object.defineProperty(targetReflect, name, {
        value: api[name as keyof ReflectMetadataApi],
        writable: true,
        configurable: true,
      });
    }
  }
}

installReflectMetadataShim();
