import { BODY_SANITIZED_SYMBOL } from "../constants/tokens";
import { getEntitySchema } from "../decorators/entity-schema.decorators";
import type { ArgumentMetadata } from "../interfaces/http.interface";
import type { Type } from "../interfaces/type.interface";
import type {
  ClassTransformOptions,
  TransformerPackage,
  ValidationError,
  ValidatorOptions,
} from "../interfaces/validation.interface";

import { getValidationMetadatasForTarget } from "../pipes/validation-http.util";
import {
  mergeValidationErrors,
  validateEntity,
  validateEntityDetailed,
} from "./entity-validator";
import {
  buildDangerousKeyValidationErrors,
  findDangerousKeys,
} from "./utils/sanitize.util";

export interface ValidationPipeInternal {
  isTransformEnabled: boolean;
  isDetailedOutputDisabled: boolean;
  validatorOptions: ValidatorOptions;
  transformOptions: ClassTransformOptions;
  expectedType: Type<any> | undefined;
  exceptionFactory: (errors: ValidationError[]) => any;
  validateCustomDecorators: boolean;
  toValidate(metadata: ArgumentMetadata): boolean;
  closeArrayGaps(value: unknown): void;
  loadTransformer(
    transformerPackage?: TransformerPackage,
    target?: Function,
  ): TransformerPackage | Promise<TransformerPackage>;
  validate(
    object: object,
    validatorOptions?: ValidatorOptions,
  ): Promise<ValidationError[]>;
}

interface ClassValidatorPropertyInfo {
  readonly properties: Set<string>;
  readonly optionalProperties: Set<string>;
  readonly hasRules: boolean;
}

function isNonRecordBuiltIn(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    return false;
  }
  if (
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Map ||
    value instanceof Set ||
    value instanceof WeakMap ||
    value instanceof WeakSet ||
    value instanceof Promise ||
    value instanceof Error ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value)
  ) {
    return true;
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) return true;
  if (typeof URL !== "undefined" && value instanceof URL) return true;
  if (typeof Request !== "undefined" && value instanceof Request) return true;
  if (typeof Response !== "undefined" && value instanceof Response) return true;
  if (typeof Headers !== "undefined" && value instanceof Headers) return true;
  if (typeof FormData !== "undefined" && value instanceof FormData) return true;
  if (
    typeof ReadableStream !== "undefined" &&
    value instanceof ReadableStream
  ) {
    return true;
  }
  return false;
}

function extractClassValidatorPropertyInfo(
  metatype: Function,
  validatorOptions: ValidatorOptions,
): ClassValidatorPropertyInfo {
  const properties = new Set<string>();
  const optionalProperties = new Set<string>();
  try {
    const metas = getValidationMetadatasForTarget(
      metatype,
      Boolean(validatorOptions.always),
      Boolean(validatorOptions.strictGroups),
      validatorOptions.groups,
    );
    for (let i = 0; i < metas.length; i++) {
      const meta = metas[i];
      if (!meta || !meta.propertyName) continue;
      properties.add(meta.propertyName);
      if (meta.type === "conditionalValidation") {
        optionalProperties.add(meta.propertyName);
      }
    }
  } catch {
    // Gracefully skip if validation metadata storage is unavailable
  }
  return {
    properties,
    optionalProperties,
    hasRules: properties.size > 0,
  };
}

function pickWhitelistedKeys(
  raw: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (allowedKeys.has(key)) {
      out[key] = raw[key];
    }
  }
  return out;
}

/**
 * Pure entity validation executor invoked lazily by `ValidationPipe.prototype.transform`
 * when `metatype` carries `@Entity()` schema metadata. Keeps the import graph strictly
 * acyclic (`ValidationPipe` -> `entity-validation.hook`, never the reverse) and avoids
 * top-level prototype mutation side effects.
 */
export async function transformEntityWithPipe(
  pipe: ValidationPipeInternal,
  value: unknown,
  effectiveMeta: ArgumentMetadata,
  metatype: Function,
): Promise<unknown> {
  if (
    !pipe.toValidate({
      ...effectiveMeta,
      metatype,
    })
  ) {
    return value;
  }

  const rootFieldName = effectiveMeta.data ?? effectiveMeta.type ?? "value";

  // Guard 1: Reject null, undefined, primitives, arrays, and non-record built-ins (ADR-009)
  if (
    value === null ||
    value === undefined ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    isNonRecordBuiltIn(value)
  ) {
    const rootError: ValidationError = {
      property: rootFieldName,
      children: [],
      constraints: {
        isObject: pipe.validatorOptions.dismissDefaultMessages
          ? ""
          : `${rootFieldName} must be a valid object`,
      },
    };
    throw pipe.exceptionFactory([rootError]);
  }

  // Guard 2: Reject dangerous prototype-pollution keys unless pre-sanitized (ADR-009)
  if ((value as Record<PropertyKey, unknown>)[BODY_SANITIZED_SYMBOL] !== true) {
    const dangerousViolations = findDangerousKeys(value);
    if (dangerousViolations.length > 0) {
      throw pipe.exceptionFactory(
        buildDangerousKeyValidationErrors(dangerousViolations),
      );
    }
  }

  pipe.closeArrayGaps(value);

  const isWhitelistEnabled = Boolean(pipe.validatorOptions.whitelist);
  const forbidNonWhitelisted = Boolean(
    pipe.validatorOptions.forbidNonWhitelisted,
  );
  const cvInfo = extractClassValidatorPropertyInfo(
    metatype,
    pipe.validatorOptions,
  );

  const entityOptions = {
    whitelist: isWhitelistEnabled,
    forbidNonWhitelisted,
    transform: pipe.isTransformEnabled,
    enableImplicitConversion: pipe.isTransformEnabled,
    skipMissingProperties: Boolean(pipe.validatorOptions.skipMissingProperties),
    skipNullProperties: Boolean(pipe.validatorOptions.skipNullProperties),
    skipUndefinedProperties: Boolean(
      pipe.validatorOptions.skipUndefinedProperties,
    ),
    stopAtFirstError: Boolean(pipe.validatorOptions.stopAtFirstError),
    dismissDefaultMessages: Boolean(
      pipe.validatorOptions.dismissDefaultMessages,
    ),
    extraWhitelistedProperties: cvInfo.properties,
    optionalProperties: cvInfo.optionalProperties,
    validationError: pipe.validatorOptions.validationError,
    rootFieldName,
  };

  // Fast path: pure @Entity class without class-validator rules
  if (!cvInfo.hasRules) {
    const result = validateEntity(
      metatype as Type<any>,
      value,
      entityOptions,
    );
    if (!result.valid) {
      throw pipe.exceptionFactory(result.errors);
    }
    return result.value;
  }

  // Hybrid path: class carries BOTH @Entity/@Column AND class-validator decorators
  const transformerPkg = await pipe.loadTransformer(undefined, metatype);
  const plainToInstanceFn = transformerPkg.plainToInstance;
  if (typeof plainToInstanceFn !== "function") {
    throw new Error(
      'Configured transformerPackage is missing "plainToInstance()".',
    );
  }

  const rawRecord = value as Record<string, unknown>;
  const rawKeys = Object.keys(rawRecord);
  const entitySchema = getEntitySchema(metatype);
  const allowedKeys = new Set<string>(cvInfo.properties);
  if (entitySchema) {
    for (const col of entitySchema.columns) {
      allowedKeys.add(col.propertyName);
    }
  }

  const cvInstance = plainToInstanceFn(
    metatype as Type<any>,
    value,
    pipe.transformOptions,
  ) as Record<string, unknown>;

  if (typeof cvInstance !== "object" || cvInstance === null) {
    const rootError: ValidationError = {
      property: rootFieldName,
      children: [],
      constraints: {
        isObject: pipe.validatorOptions.dismissDefaultMessages
          ? ""
          : `${rootFieldName} must be a valid object`,
      },
    };
    throw pipe.exceptionFactory([rootError]);
  }

  // Build an input record reflecting raw keys + any @Transform/@Type outputs on those keys
  // so entity validation sees transformed values without falsely treating class field initializers as extra keys.
  const hybridInput: Record<PropertyKey, unknown> = {};
  if ((value as Record<PropertyKey, unknown>)[BODY_SANITIZED_SYMBOL] === true) {
    Object.defineProperty(hybridInput, BODY_SANITIZED_SYMBOL, {
      value: true,
      enumerable: false,
    });
  }
  for (let i = 0; i < rawKeys.length; i++) {
    const key = rawKeys[i]!;
    hybridInput[key] = Object.hasOwn(cvInstance, key)
      ? cvInstance[key]
      : rawRecord[key];
  }

  const entityResult = validateEntityDetailed(
    metatype as Type<any>,
    hybridInput,
    entityOptions,
  );

  // Apply all type-valid coerced entity column values onto cvInstance before running class-validator
  // (even when another column had validation errors, preventing spurious type failures)
  if (pipe.isTransformEnabled && entityResult.resolvedValues.size > 0) {
    for (const [prop, coercedVal] of entityResult.resolvedValues.entries()) {
      if (Object.hasOwn(rawRecord, prop)) {
        cvInstance[prop] = coercedVal;
      }
    }
  }

  // Strip non-whitelisted raw keys from cvInstance when whitelist is enabled
  if (isWhitelistEnabled) {
    for (let i = 0; i < rawKeys.length; i++) {
      const key = rawKeys[i]!;
      if (!allowedKeys.has(key)) {
        delete cvInstance[key];
      }
    }
  }

  const cvErrors = await pipe.validate(cvInstance, {
    ...pipe.validatorOptions,
    whitelist: false,
    forbidNonWhitelisted: false,
    forbidUnknownValues: false,
  });

  const mergedErrors = mergeValidationErrors(
    entityResult.errors,
    cvErrors,
    Boolean(pipe.validatorOptions.stopAtFirstError),
  );
  if (mergedErrors.length > 0) {
    throw pipe.exceptionFactory(mergedErrors);
  }

  if (pipe.isTransformEnabled) {
    return cvInstance;
  }

  if (isWhitelistEnabled) {
    return pickWhitelistedKeys(rawRecord, allowedKeys);
  }

  return value;
}

/**
 * Retained as an idempotent no-op for API compatibility.
 * `@Entity()` single-source-of-truth schema validation is integrated directly
 * and lazily inside `ValidationPipe`.
 */
export function registerEntityValidationPipeHook(): void {}
