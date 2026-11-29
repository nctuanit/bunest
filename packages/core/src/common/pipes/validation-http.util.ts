import type {
  TransformerPackage,
  ValidationError,
  ValidatorPackage,
} from "../interfaces/validation.interface";
import { flattenValidationErrors } from "../validation/utils/error-formatter.util";
import {
  HTTP_STATUS_REASON_PHRASES,
  createStatusHttpException,
  createValidationHttpException,
  getHttpReasonPhrase,
} from "../validation/utils/http-status.util";
import {
  DANGEROUS_PROTOTYPE_KEYS,
  buildDangerousKeyValidationErrors,
  findDangerousKeys,
  isNonTraversableObject,
  type DangerousKeyViolation,
  type DangerousPrototypeKey,
} from "../validation/utils/sanitize.util";

export {
  DANGEROUS_PROTOTYPE_KEYS,
  HTTP_STATUS_REASON_PHRASES,
  buildDangerousKeyValidationErrors,
  createStatusHttpException,
  createValidationHttpException,
  findDangerousKeys,
  flattenValidationErrors as flattenValidationErrorDetails,
  getHttpReasonPhrase,
  type DangerousKeyViolation,
  type DangerousPrototypeKey,
};

const NATIVE_VALIDATOR_ENGINE_SYMBOL = Symbol.for(
  "bunest:class-validator:engine",
);
const NATIVE_VALIDATOR_PACKAGE_SYMBOL = Symbol.for(
  "bunest:class-validator:package",
);
const NATIVE_VALIDATOR_STORAGE_SYMBOL = Symbol.for(
  "bunest:class-validator:storage",
);
const NATIVE_TRANSFORMER_ENGINE_SYMBOL = Symbol.for(
  "bunest:class-transformer:engine",
);
const NATIVE_TRANSFORMER_PACKAGE_SYMBOL = Symbol.for(
  "bunest:class-transformer:package",
);
const NATIVE_TRANSFORMER_STORAGE_SYMBOL = Symbol.for(
  "bunest:class-transformer:storage",
);

export interface ValidationMetadataLike {
  type: string;
  name?: string;
  target: Function | string;
  propertyName: string;
  constraints?: unknown[];
  constraintCls?: Function;
  validationTypeOptions?: unknown;
  groups?: string[];
  each?: boolean;
  context?: unknown;
  message?: unknown;
  always?: boolean;
}

export interface ValidationMetadataStorageLike {
  readonly epoch?: number;
  getTargetValidationMetadatas(
    targetConstructor: Function,
    targetSchema: string,
    always: boolean,
    strictGroups: boolean,
    groups?: string[],
  ): ValidationMetadataLike[];
  getTargetValidatorConstraints?(target: Function): Array<{
    name?: string;
    instance?: { defaultMessage?(va: any): string };
  }>;
  addValidationMetadata?(meta: ValidationMetadataLike): void;
  hasMetadataFor?(target: Function, targetSchema?: string): boolean;
  cloneClassMetadata?(
    source: Function,
    target: Function,
    propertyFilter?: (propertyName: string) => boolean,
  ): string[];
}

export interface NativeValidatorEngineLike extends ValidatorPackage {
  validateSync?: (object: object, options?: any) => ValidationError[];
  validateMaybeSync?: (
    object: object,
    options?: any,
  ) => ValidationError[] | Promise<ValidationError[]>;
  canValidateSynchronously?: (target: Function, options?: any) => boolean;
  getMetadataStorage?: () => ValidationMetadataStorageLike;
}

let cachedUpstreamValidatorPkg: ValidatorPackage | null | undefined;
let cachedUpstreamTransformerPkg: TransformerPackage | null | undefined;
let triedLoadingNativeValidator = false;
let triedLoadingNativeTransformer = false;

const OPTIONAL_PKG_NOT_FOUND = Symbol("bunest:optional_pkg_not_found");
const optionalPackageCache = new Map<string, unknown>();

function tryLoadOptionalPackage<T>(
  segments: readonly string[],
  separator = "-",
): T | undefined {
  const pkgName = segments.join(separator);
  if (optionalPackageCache.has(pkgName)) {
    const cached = optionalPackageCache.get(pkgName);
    return cached === OPTIONAL_PKG_NOT_FOUND ? undefined : (cached as T);
  }
  const bases = [import.meta.dir, process.cwd()];
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    if (!base) continue;
    try {
      const resolved = Bun.resolveSync(pkgName, base);
      const loaded = require(resolved) as T;
      optionalPackageCache.set(pkgName, loaded);
      return loaded;
    } catch {
      // Try next resolution root
    }
  }
  optionalPackageCache.set(pkgName, OPTIONAL_PKG_NOT_FOUND);
  return undefined;
}

export function getNativeValidatorStorage():
  | ValidationMetadataStorageLike
  | undefined {
  const g = globalThis as Record<PropertyKey, unknown>;
  const storage = g[NATIVE_VALIDATOR_STORAGE_SYMBOL] as
    | Partial<ValidationMetadataStorageLike>
    | undefined;
  if (storage && typeof storage.getTargetValidationMetadatas === "function") {
    return storage as ValidationMetadataStorageLike;
  }
  return undefined;
}

export function getNativeTransformerStorage(): unknown {
  const g = globalThis as Record<PropertyKey, unknown>;
  return g[NATIVE_TRANSFORMER_STORAGE_SYMBOL];
}

export function getNativeValidatorEngine():
  | NativeValidatorEngineLike
  | undefined {
  const g = globalThis as Record<PropertyKey, unknown>;
  const existing = (g[NATIVE_VALIDATOR_ENGINE_SYMBOL] ??
    g[NATIVE_VALIDATOR_PACKAGE_SYMBOL]) as
    | NativeValidatorEngineLike
    | undefined;
  if (existing && typeof existing.validate === "function") {
    return existing;
  }
  if (!triedLoadingNativeValidator) {
    triedLoadingNativeValidator = true;
    const loaded = tryLoadOptionalPackage<NativeValidatorEngineLike>(
      ["@bunest/validation", "validator"],
      "/",
    );
    if (loaded && typeof loaded.validate === "function") {
      return (
        ((g[NATIVE_VALIDATOR_ENGINE_SYMBOL] ??
          g[NATIVE_VALIDATOR_PACKAGE_SYMBOL]) as
          | NativeValidatorEngineLike
          | undefined) ?? loaded
      );
    }
  }
  return (g[NATIVE_VALIDATOR_ENGINE_SYMBOL] ??
    g[NATIVE_VALIDATOR_PACKAGE_SYMBOL]) as
    | NativeValidatorEngineLike
    | undefined;
}

export function getNativeTransformerEngine(): TransformerPackage | undefined {
  const g = globalThis as Record<PropertyKey, unknown>;
  const existing = (g[NATIVE_TRANSFORMER_ENGINE_SYMBOL] ??
    g[NATIVE_TRANSFORMER_PACKAGE_SYMBOL]) as TransformerPackage | undefined;
  if (existing && typeof existing.plainToInstance === "function") {
    return existing;
  }
  if (!triedLoadingNativeTransformer) {
    triedLoadingNativeTransformer = true;
    const loaded = tryLoadOptionalPackage<TransformerPackage>(
      ["@bunest/validation", "transformer"],
      "/",
    );
    if (loaded && typeof loaded.plainToInstance === "function") {
      return (
        ((g[NATIVE_TRANSFORMER_ENGINE_SYMBOL] ??
          g[NATIVE_TRANSFORMER_PACKAGE_SYMBOL]) as
          | TransformerPackage
          | undefined) ?? loaded
      );
    }
  }
  return (g[NATIVE_TRANSFORMER_ENGINE_SYMBOL] ??
    g[NATIVE_TRANSFORMER_PACKAGE_SYMBOL]) as TransformerPackage | undefined;
}

export function getUpstreamValidatorPackage(): ValidatorPackage | undefined {
  if (cachedUpstreamValidatorPkg !== undefined) {
    return cachedUpstreamValidatorPkg ?? undefined;
  }
  const mod = tryLoadOptionalPackage<ValidatorPackage>(["class", "validator"]);
  cachedUpstreamValidatorPkg =
    mod && typeof mod.validate === "function" ? mod : null;
  return cachedUpstreamValidatorPkg ?? undefined;
}

export function getUpstreamTransformerPackage():
  | TransformerPackage
  | undefined {
  if (cachedUpstreamTransformerPkg !== undefined) {
    return cachedUpstreamTransformerPkg ?? undefined;
  }
  const mod = tryLoadOptionalPackage<TransformerPackage>([
    "class",
    "transformer",
  ]);
  cachedUpstreamTransformerPkg = mod ?? null;
  return cachedUpstreamTransformerPkg ?? undefined;
}

export function getUpstreamValidatorStorage():
  | ValidationMetadataStorageLike
  | undefined {
  const g = globalThis as Record<PropertyKey, unknown>;
  const globalStorage = g.classValidatorMetadataStorage as
    | Partial<ValidationMetadataStorageLike>
    | undefined;
  if (
    globalStorage &&
    typeof globalStorage.getTargetValidationMetadatas === "function"
  ) {
    return globalStorage as ValidationMetadataStorageLike;
  }
  const pkg = getUpstreamValidatorPackage() as
    | (ValidatorPackage & {
        getMetadataStorage?: () => ValidationMetadataStorageLike;
      })
    | undefined;
  if (pkg && typeof pkg.getMetadataStorage === "function") {
    return pkg.getMetadataStorage();
  }
  return undefined;
}

function hasStorageMetadataFor(
  storage: ValidationMetadataStorageLike | undefined,
  target: Function | undefined,
): boolean {
  if (!storage || typeof target !== "function") return false;
  if (typeof storage.hasMetadataFor === "function") {
    return storage.hasMetadataFor(target);
  }
  try {
    return (
      storage.getTargetValidationMetadatas(target, "", false, false).length > 0
    );
  } catch {
    return false;
  }
}

function hasNativeTransformerMetadataFor(target: Function | undefined): boolean {
  if (typeof target !== "function") return false;
  const storage = getNativeTransformerStorage() as
    | { hasMetadataFor?: (t: Function) => boolean }
    | undefined;
  return Boolean(storage?.hasMetadataFor?.(target));
}

interface UpstreamTransformerStorageLike {
  _typeMetadatas?: Map<Function, unknown>;
  _exposeMetadatas?: Map<Function, unknown>;
  _excludeMetadatas?: Map<Function, unknown>;
  _transformMetadatas?: Map<Function, unknown>;
}

let cachedUpstreamTransformerStorages:
  | readonly UpstreamTransformerStorageLike[]
  | undefined;

function getUpstreamTransformerStorages(): readonly UpstreamTransformerStorageLike[] {
  if (cachedUpstreamTransformerStorages !== undefined) {
    return cachedUpstreamTransformerStorages;
  }
  const storages: UpstreamTransformerStorageLike[] = [];
  for (const variant of ["cjs", "esm5"]) {
    const mod = tryLoadOptionalPackage<{
      defaultMetadataStorage?: UpstreamTransformerStorageLike;
    }>(["class-transformer", variant, "storage"], "/");
    if (mod?.defaultMetadataStorage) {
      storages.push(mod.defaultMetadataStorage);
    }
  }
  cachedUpstreamTransformerStorages = storages;
  return storages;
}

function hasUpstreamTransformerMetadataFor(
  target: Function | undefined,
): boolean {
  if (typeof target !== "function") return false;
  const ctStorages = getUpstreamTransformerStorages();
  if (ctStorages.length === 0) return false;
  let cur: Function | null = target;
  while (
    typeof cur === "function" &&
    cur !== Function.prototype &&
    cur !== Object
  ) {
    for (let i = 0; i < ctStorages.length; i += 1) {
      const s = ctStorages[i]!;
      if (
        s._typeMetadatas?.has(cur) ||
        s._exposeMetadatas?.has(cur) ||
        s._excludeMetadatas?.has(cur) ||
        s._transformMetadatas?.has(cur)
      ) {
        return true;
      }
    }
    const parent = Object.getPrototypeOf(cur);
    if (typeof parent !== "function" || parent === Function.prototype) break;
    cur = parent;
  }
  return false;
}

/**
 * Queries validation metadata for `target` across both Bunest's native
 * `Symbol.for("bunest:class-validator:storage")` and (lazily, if installed)
 * upstream `class-validator` metadata storage (ADR-015 dual-engine coexistence).
 */
export function getValidationMetadatasForTarget(
  target: Function,
  always = false,
  strictGroups = false,
  groups?: string[],
): ValidationMetadataLike[] {
  const nativeStorage = getNativeValidatorStorage();
  const nativeMetas = nativeStorage
    ? nativeStorage.getTargetValidationMetadatas(
        target,
        "",
        always,
        strictGroups,
        groups,
      )
    : [];
  const upstreamStorage = getUpstreamValidatorStorage();
  const upstreamMetas =
    upstreamStorage && upstreamStorage !== nativeStorage
      ? upstreamStorage.getTargetValidationMetadatas(
          target,
          "",
          always,
          strictGroups,
          groups,
        )
      : [];
  if (nativeMetas.length === 0) return upstreamMetas;
  if (upstreamMetas.length === 0) return nativeMetas;
  return [...nativeMetas, ...upstreamMetas];
}

/**
 * Resolves the appropriate validator engine for `target` (ADR-015 §3):
 * - Prefers Bunest's zero-dep native engine when `target` uses native decorators
 *   or when no upstream-only metadata exists.
 * - Transparently falls back to upstream `class-validator` if `target` carries
 *   metadata registered only in upstream `class-validator`.
 */
export function resolveValidatorPackageFor(
  target?: Function,
): NativeValidatorEngineLike {
  const nativeStorage = getNativeValidatorStorage();
  if (target && hasStorageMetadataFor(nativeStorage, target)) {
    const nativeEngine = getNativeValidatorEngine();
    if (nativeEngine) return nativeEngine;
  }

  if (target) {
    const upstreamStorage = getUpstreamValidatorStorage();
    if (
      upstreamStorage &&
      upstreamStorage !== nativeStorage &&
      hasStorageMetadataFor(upstreamStorage, target)
    ) {
      const upstreamPkg = getUpstreamValidatorPackage();
      if (upstreamPkg) return upstreamPkg;
    }
  }

  const nativeEngine = getNativeValidatorEngine();
  if (nativeEngine) {
    return nativeEngine;
  }

  const upstreamPkg = getUpstreamValidatorPackage();
  if (upstreamPkg) {
    return upstreamPkg;
  }

  throw new Error(
    'Missing validation engine for ValidationPipe. Install "@bunest/validation" (or "class-validator") or pass a custom "validatorPackage".',
  );
}

/**
 * Resolves the appropriate transformer engine for `target` (ADR-015 §3):
 * - Prefers Bunest's zero-dep native engine when `target` uses native decorators
 *   or when no upstream-only metadata exists.
 * - Transparently falls back to upstream `class-transformer` when `target` carries
 *   upstream `class-transformer` or `class-validator` metadata.
 */
export function resolveTransformerPackageFor(
  target?: Function,
): TransformerPackage {
  if (
    target &&
    (hasNativeTransformerMetadataFor(target) ||
      hasStorageMetadataFor(getNativeValidatorStorage(), target))
  ) {
    const nativeEngine = getNativeTransformerEngine();
    if (nativeEngine) return nativeEngine;
  }

  if (target) {
    const hasUpstreamMeta =
      hasUpstreamTransformerMetadataFor(target) ||
      hasStorageMetadataFor(getUpstreamValidatorStorage(), target);
    if (hasUpstreamMeta) {
      const upstreamPkg = getUpstreamTransformerPackage();
      if (upstreamPkg) return upstreamPkg;
    }
  }

  const nativeEngine = getNativeTransformerEngine();
  if (nativeEngine) {
    return nativeEngine;
  }

  const upstreamPkg = getUpstreamTransformerPackage();
  if (upstreamPkg) {
    return upstreamPkg;
  }

  throw new Error(
    'Missing transformer engine for ValidationPipe / ClassSerializerInterceptor. Install "@bunest/validation" (or "class-transformer") or pass a custom "transformerPackage".',
  );
}

function findNestedClassConstructors(
  value: unknown,
  out: Set<Function>,
  seen: WeakSet<object>,
  depth: number,
): void {
  if (depth > 8 || typeof value !== "object" || value === null) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      findNestedClassConstructors(value[i], out, seen, depth + 1);
    }
    return;
  }
  const ctor = value.constructor;
  if (
    typeof ctor === "function" &&
    ctor !== Object &&
    ctor !== Array &&
    ctor !== Date &&
    ctor !== RegExp &&
    ctor !== Map &&
    ctor !== Set
  ) {
    out.add(ctor);
  }
  if (value instanceof Map || value instanceof Set) {
    for (const item of value.values()) {
      findNestedClassConstructors(item, out, seen, depth + 1);
    }
    return;
  }
  if (isNonTraversableObject(value)) return;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    findNestedClassConstructors(record[key], out, seen, depth + 1);
  }
}

/**
 * Resolves the appropriate transformer engine for a runtime value (including
 * plain envelopes wrapping nested class instances, e.g. `{ data: new User() }`).
 */
export function resolveTransformerPackageForValue(
  value: unknown,
  explicitTarget?: Function,
): TransformerPackage {
  if (explicitTarget) {
    return resolveTransformerPackageFor(explicitTarget);
  }
  const ctors = new Set<Function>();
  findNestedClassConstructors(value, ctors, new WeakSet<object>(), 0);
  let hasUpstream = false;
  for (const ctor of ctors) {
    if (
      hasNativeTransformerMetadataFor(ctor) ||
      hasStorageMetadataFor(getNativeValidatorStorage(), ctor)
    ) {
      const nativeEngine = getNativeTransformerEngine();
      if (nativeEngine) return nativeEngine;
    }
    if (
      hasUpstreamTransformerMetadataFor(ctor) ||
      hasStorageMetadataFor(getUpstreamValidatorStorage(), ctor)
    ) {
      hasUpstream = true;
    }
  }
  if (hasUpstream) {
    const upstreamPkg = getUpstreamTransformerPackage();
    if (upstreamPkg) return upstreamPkg;
  }
  return resolveTransformerPackageFor(undefined);
}

export function loadDefaultValidatorPackage(
  target?: Function,
): ValidatorPackage {
  return resolveValidatorPackageFor(target);
}

export function loadDefaultTransformerPackage(
  target?: Function,
): TransformerPackage {
  return resolveTransformerPackageFor(target);
}
