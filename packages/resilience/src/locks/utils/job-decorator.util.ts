import type {
  OnOneInstanceOptions,
  WithoutOverlappingOptions,
} from "../interfaces/job-options.interface";
import { JOB_DEFINITION } from "../locks.constants";
import {
  decoratorsOf,
  describeJob,
  jobClassName,
  jobRunners,
  type JobDefinition,
} from "./job-registry.util";
import { ttlMs } from "./ttl.util";

type Kind = "oneInstance" | "withoutOverlapping";

interface DecoratedJobMethod {
  (this: object, ...args: unknown[]): unknown;
  [JOB_DEFINITION]?: JobDefinition;
}

/** Internal: what `@OnOneInstance()` and `@WithoutOverlapping()` do, `kind` telling them apart. */
export function decorateJob(
  kind: Kind,
  decorator: string,
  options: OnOneInstanceOptions | WithoutOverlappingOptions,
): MethodDecorator {
  if (options === null || typeof options !== "object") {
    throw new TypeError(
      `${decorator} takes an options object ({ key, ttl }), got ${JSON.stringify(options)}`,
    );
  }
  const { key } = options;
  if (key !== undefined && (typeof key !== "string" || key.length === 0)) {
    throw new TypeError(
      `${decorator}: \`key\` must be a non-empty string, got ${JSON.stringify(key)}`,
    );
  }
  // Checked when the class is defined: a typo fails at import, not at 2 AM.
  const ttl =
    options.ttl === undefined
      ? undefined
      : ttlMs(options.ttl, `${decorator}: \`ttl\``);

  return (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ) => {
    const where = `${typeof target === "function" ? target.name : target.constructor.name}.${String(propertyKey)}`;
    if (typeof target === "function") {
      throw new TypeError(
        `${decorator} on ${where}: use it on an instance method of a provider, not a static method`,
      );
    }
    const method = descriptor.value as DecoratedJobMethod | undefined;
    if (typeof method !== "function") {
      throw new TypeError(`${decorator} on ${where}: use it on a method`);
    }
    const wrapper = method[JOB_DEFINITION]
      ? method
      : wrap(method, target, propertyKey);
    const definition = wrapper[JOB_DEFINITION]!;
    if (definition[kind]) {
      throw new TypeError(`${decorator} is applied twice to ${where}`);
    }
    if (key !== undefined) {
      if (definition.key !== undefined && definition.key !== key) {
        throw new TypeError(
          `${decoratorsOf(definition)} and ${decorator} on ${where} set different keys ("${definition.key}" and ` +
            `"${key}"): they share one, set it on either`,
        );
      }
      definition.key = key;
    }
    definition[kind] = { ttl };
    descriptor.value = wrapper;
    return descriptor;
  };
}

/**
 * Replaces the method with one that asks the application's runner, and carries over the
 * metadata already on it (a `@Cron()` below this decorator), so `@bunest/jobs/scheduler` /
 * `@nestjs/schedule` finds the job either way: decorators above this one write to the wrapper.
 */
function wrap(
  method: DecoratedJobMethod,
  target: object,
  propertyKey: string | symbol,
): DecoratedJobMethod {
  const definition: JobDefinition = {
    className: target.constructor.name,
    methodName: String(propertyKey),
  };

  const wrapper: DecoratedJobMethod = async function (
    this: object,
    ...args: unknown[]
  ) {
    const runner = jobRunners.get(this)?.get(definition);
    if (!runner) {
      throw new Error(
        `${describeJob(definition, this)} is decorated with ${decoratorsOf(definition)}, but LocksModule doesn't know ` +
          `this instance, so it can't tell whether this call may run. Import LocksModule in the application, and provide ` +
          `${jobClassName(definition, this)} as a singleton provider (not request-scoped or transient, not created with \`new\`).`,
      );
    }
    return runner.run(() => method.apply(this, args));
  };

  wrapper[JOB_DEFINITION] = definition;
  Object.defineProperty(wrapper, "name", {
    value: method.name,
    configurable: true,
  });

  const reflect: typeof Reflect & {
    getOwnMetadataKeys?: (target: object) => unknown[];
    getOwnMetadata?: (key: unknown, target: object) => unknown;
    defineMetadata?: (key: unknown, value: unknown, target: object) => void;
  } = Reflect;
  for (const metadataKey of reflect.getOwnMetadataKeys?.(method) ?? []) {
    reflect.defineMetadata?.(
      metadataKey,
      reflect.getOwnMetadata?.(metadataKey, method),
      wrapper,
    );
  }
  return wrapper;
}
