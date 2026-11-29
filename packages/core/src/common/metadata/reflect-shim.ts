/**
 * Zero-dependency ECMAScript Reflect Metadata shim backed by a single-realm
 * `globalThis[Symbol.for("bunest:reflect:metadata")]` WeakMap store.
 *
 * Implements all 10 ECMAScript Reflect Metadata Proposal methods idempotently
 * so Bunest requires zero external `reflect-metadata` npm dependency while
 * remaining 100% compatible if an application also loads `reflect-metadata`.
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
  getMetadataKeys(target: object, propertyKey?: PropertyKey): unknown[];
  getOwnMetadataKeys(target: object, propertyKey?: PropertyKey): unknown[];
  metadata(
    metadataKey: unknown,
    metadataValue: unknown,
  ): {
    (target: Function): void;
    (target: object, propertyKey: PropertyKey): void;
  };
  decorate(
    decorators: readonly Function[],
    target: object,
    propertyKey?: PropertyKey,
    attributes?: PropertyDescriptor | null,
  ): unknown;
}

const getProto = Object.getPrototypeOf;

const isObj = (v: unknown): v is object =>
  (typeof v === "object" && v !== null) || typeof v === "function";

const fail = (): never => {
  throw new TypeError();
};

const assertObj = (v: unknown): object => (isObj(v) ? v : fail());

const toKey = (k: unknown): PropertyKey | undefined =>
  k === undefined || typeof k === "symbol" ? k : String(k);

export function getReflectMetadataStore(): ReflectMetadataStore {
  const g = globalThis as Record<PropertyKey, unknown>;
  return (g[REFLECT_METADATA_STORE_SYMBOL] ??=
    new WeakMap()) as ReflectMetadataStore;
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
    store._epoch = (store._epoch ?? 0) + 1;
  };

  return {
    defineMetadata,
    hasOwnMetadata: (mk, t, pk?) => !!mapOf(t, pk)?.has(mk),
    hasMetadata: (mk, t, pk?) => !!find(mk, t, pk),
    getOwnMetadata: (mk, t, pk?) => mapOf(t, pk)?.get(mk),
    getMetadata: (mk, t, pk?) => find(mk, t, pk)?.get(mk),
    getOwnMetadataKeys: (t, pk?) => [...(mapOf(t, pk)?.keys() ?? [])],
    getMetadataKeys(t, pk?) {
      const keys = new Set<unknown>();
      const k = toKey(pk);
      for (let c: object | null = assertObj(t); c; c = getProto(c)) {
        const m = store.get(c)?.get(k);
        if (m) for (const x of m.keys()) keys.add(x);
      }
      return [...keys];
    },
    deleteMetadata(mk, t, pk?) {
      const tm = store.get(assertObj(t));
      const k = toKey(pk);
      const pm = tm?.get(k);
      const ok = !!pm?.delete(mk);
      if (ok) {
        if (!pm!.size) tm!.delete(k);
        store._epoch = (store._epoch ?? 0) + 1;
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
    decorate(decorators, target, propertyKey?, attributes?) {
      if (!Array.isArray(decorators)) fail();
      const member = propertyKey !== undefined;
      if (
        member
          ? !isObj(target) || (attributes != null && !isObj(attributes))
          : typeof target !== "function"
      ) {
        fail();
      }
      const k = member ? toKey(propertyKey) : undefined;
      let res: unknown = member
        ? attributes === null
          ? undefined
          : attributes
        : target;
      for (let i = decorators.length; i--; ) {
        const d = member
          ? decorators[i]!(target, k, res)
          : decorators[i]!(res);
        if (d != null) {
          if (member ? !isObj(d) : typeof d !== "function") fail();
          res = d;
        }
      }
      return res;
    },
  };
}

/**
 * Idempotently installs all 10 ECMAScript Reflect Metadata methods onto `targetReflect`
 * (defaults to global `Reflect`), preserving any methods already installed by the host
 * runtime or an application's own `reflect-metadata` import.
 */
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
        enumerable: false,
        configurable: true,
      });
    }
  }
}

installReflectMetadataShim();

declare global {
  namespace Reflect {
    function decorate(decorators: ClassDecorator[], target: Function): Function;
    function decorate(
      decorators: (PropertyDecorator | MethodDecorator)[],
      target: Object,
      propertyKey: string | symbol,
      attributes?: PropertyDescriptor,
    ): PropertyDescriptor;
    function metadata(
      metadataKey: any,
      metadataValue: any,
    ): {
      (target: Function): void;
      (target: Object, propertyKey: string | symbol): void;
    };
    function defineMetadata(
      metadataKey: any,
      metadataValue: any,
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): void;
    function hasMetadata(
      metadataKey: any,
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): boolean;
    function hasOwnMetadata(
      metadataKey: any,
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): boolean;
    function getMetadata(
      metadataKey: any,
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): any;
    function getOwnMetadata(
      metadataKey: any,
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): any;
    function getMetadataKeys(
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): any[];
    function getOwnMetadataKeys(
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): any[];
    function deleteMetadata(
      metadataKey: any,
      target: Object,
      propertyKey?: string | symbol | undefined,
    ): boolean;
  }
}
