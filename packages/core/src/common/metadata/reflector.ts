import { METADATA_KEYS, type MetadataKey } from "../constants/metadata-keys";
import { Scope } from "../enums/scope.enum";
import { MetadataRegistry } from "./metadata-registry";

export type CustomDecorator<TKey extends MetadataKey = string> =
  ClassDecorator & MethodDecorator & { KEY: TKey };

export interface CreateDecoratorOptions<TParam = any, TTransformed = TParam> {
  key?: MetadataKey;
  transform?: (value: TParam) => TTransformed;
}

export interface KeyedMetadataSource<TTransformed = any> {
  readonly KEY: MetadataKey;
  readonly __transformed?: TTransformed;
}

export type ReflectableDecorator<TParam, TTransformed = TParam> = ((
  ...args: [TParam] extends [void] ? [] : [opts: TParam]
) => CustomDecorator<MetadataKey>) &
  KeyedMetadataSource<TTransformed>;

export type MetadataKeyInput<TResult = any> =
  MetadataKey | KeyedMetadataSource<TResult>;

const resolveKey = (input: MetadataKeyInput): MetadataKey =>
  typeof input === "string" || typeof input === "symbol" ? input : input.KEY;

const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/**
 * Helper service for reading and merging custom metadata across
 * route handlers, controller classes, and other reflection targets.
 */
export class Reflector {
  static createDecorator<TParam = void, TTransformed = TParam>(
    options: CreateDecoratorOptions<TParam, TTransformed> = {},
  ): ReflectableDecorator<TParam, TTransformed> {
    const key: MetadataKey = options.key ?? Symbol("bunest:custom_decorator");

    const factory = (metadataValue?: TParam): CustomDecorator<MetadataKey> => {
      const value = options.transform
        ? options.transform(metadataValue as TParam)
        : metadataValue === undefined
          ? ({} as TTransformed)
          : (metadataValue as TTransformed);

      const dec = (
        target: object,
        _k?: string | symbol,
        desc?: PropertyDescriptor,
      ) => {
        const hasVal = desc && desc.value !== undefined;
        MetadataRegistry.define(key, value, hasVal ? desc.value : target);
        return hasVal ? desc : target;
      };
      dec.KEY = key;
      return dec as CustomDecorator<MetadataKey>;
    };

    factory.KEY = key;
    return factory as ReflectableDecorator<TParam, TTransformed>;
  }

  get<TResult = any>(
    metadataKeyOrDecorator: MetadataKeyInput<TResult>,
    target: object,
    propertyKey?: string | symbol,
  ): TResult | undefined {
    return MetadataRegistry.get<TResult>(
      resolveKey(metadataKeyOrDecorator),
      target,
      propertyKey,
    );
  }

  getAll<TResult extends any[] = any[]>(
    metadataKeyOrDecorator: MetadataKeyInput,
    targets: ReadonlyArray<object | undefined> | null | undefined,
  ): TResult {
    if (!Array.isArray(targets)) return [] as unknown as TResult;
    const key = resolveKey(metadataKeyOrDecorator);
    return targets.map((t) =>
      t ? MetadataRegistry.get(key, t) : undefined,
    ) as TResult;
  }

  getAllAndMerge<TResult = any>(
    metadataKeyOrDecorator: MetadataKeyInput<TResult>,
    targets: ReadonlyArray<object | undefined> | null | undefined,
  ): TResult {
    if (!Array.isArray(targets)) return [] as unknown as TResult;
    const key = resolveKey(metadataKeyOrDecorator);
    const targetSet = new Set(targets);
    const expanded = new Set<Function>();
    const values: unknown[] = [];

    for (const target of targets) {
      if (!target) continue;
      if (typeof target === "function") {
        const chain = MetadataRegistry.getPrototypeChain(target);
        if (chain.length > 1) {
          const entries: Array<[Function, unknown]> = [];
          for (const cls of chain) {
            if (cls !== target && (targetSet.has(cls) || expanded.has(cls))) {
              continue;
            }
            const own = MetadataRegistry.getOwn(key, cls);
            if (own !== undefined) entries.push([cls, own]);
          }
          if (entries.length) {
            const first = entries[0]![1];
            if (entries.length === 1 || Array.isArray(first) || isPlain(first)) {
              for (const [cls, v] of entries) {
                if (cls !== target) expanded.add(cls);
                values.push(v);
              }
            } else {
              values.push(entries[entries.length - 1]![1]);
            }
            continue;
          }
        }
      }
      const val = MetadataRegistry.get(key, target);
      if (val !== undefined) values.push(val);
    }

    if (!values.length) return [] as unknown as TResult;
    if (values.every(isPlain)) return Object.assign({}, ...values) as TResult;
    const out: unknown[] = [];
    for (const v of values) Array.isArray(v) ? out.push(...v) : out.push(v);
    return out as unknown as TResult;
  }

  getAllAndOverride<TResult = any>(
    metadataKeyOrDecorator: MetadataKeyInput<TResult>,
    targets: ReadonlyArray<object | undefined>,
  ): TResult | undefined {
    const key = resolveKey(metadataKeyOrDecorator);
    for (const target of targets) {
      if (!target) continue;
      const value = MetadataRegistry.get<TResult>(key, target);
      if (value !== undefined) return value;
    }
    return undefined;
  }
}

// Mark Reflector as injectable without creating a circular dependency on core.decorators.ts
MetadataRegistry.define(
  METADATA_KEYS.INJECTABLE,
  { scope: Scope.SINGLETON },
  Reflector,
);
