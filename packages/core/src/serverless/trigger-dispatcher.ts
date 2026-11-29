import type { BunestApplication } from "../application/bunest-application";
import { createServerlessError } from "../common/index";

/**
 * Structural duck-typed contract for `@bunest/jobs` `SchedulerRegistry` so
 * `@bunest/core/serverless` can trigger `@Cron()` handlers with zero package coupling.
 */
export interface ServerlessSchedulerLike {
  runCronJob?(
    nameOrPattern: string,
    payload?: unknown,
  ): Promise<boolean | void>;
  getCronJobs?(): Map<string, { fireOnTick?: () => unknown; start?: () => void }>;
}

/**
 * Structural message passed into `@bunest/jobs` `QueueRegistry.dispatchServerlessBatch()`.
 */
export interface ServerlessQueueMessage {
  readonly id: string;
  readonly body: unknown;
  readonly queue?: string;
  readonly name?: string;
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly attempts?: number;
  readonly timestamp?: number;
}

export interface ServerlessBatchDispatchResult {
  readonly succeededIds: readonly string[];
  readonly failedItems: readonly {
    readonly id: string;
    readonly error: unknown;
  }[];
}

export interface ServerlessQueueRegistryLike {
  dispatchServerlessBatch?(
    queueName: string,
    messages: readonly ServerlessQueueMessage[],
  ): Promise<ServerlessBatchDispatchResult>;
}

/**
 * Locates a provider inside a bootstrapped `BunestApplication` by class name or
 * capability predicate without requiring a compile-time import of `@bunest/jobs`.
 */
export function findProviderByCapability<T>(
  app: BunestApplication,
  predicate: (instance: unknown, name: string) => boolean,
): T | undefined {
  for (const wrapper of app.getModuleContainer().discoverProviders()) {
    const inst = wrapper.instance;
    if (!inst || typeof inst !== "object") continue;
    const ctorName =
      (typeof wrapper.metatype === "function" ? wrapper.metatype.name : undefined) ??
      (typeof wrapper.token === "string" ? wrapper.token : undefined) ??
      (inst as { constructor?: { name?: string } }).constructor?.name ??
      "";
    if (predicate(inst, ctorName)) {
      return inst as T;
    }
  }
  return undefined;
}

/**
 * Dispatches a serverless scheduled/cron trigger to `@bunest/jobs` `SchedulerRegistry`.
 */
export async function dispatchCronTrigger(
  app: BunestApplication,
  nameOrPattern: string,
  payload?: unknown,
): Promise<void> {
  const registry = findProviderByCapability<ServerlessSchedulerLike>(
    app,
    (inst, name) =>
      name === "SchedulerRegistry" ||
      typeof (inst as ServerlessSchedulerLike).runCronJob === "function",
  );
  if (!registry) {
    throw createServerlessError(
      "BUNEST_E063",
      `Cannot dispatch cron trigger "${nameOrPattern}": no SchedulerRegistry provider found. Import ScheduleModule.forRoot({ mode: "serverless" }) or configure an explicit scheduled handler.`,
      { trigger: "cron", nameOrPattern },
    );
  }
  if (typeof registry.runCronJob === "function") {
    const matched = await registry.runCronJob(nameOrPattern, payload);
    if (matched === false) {
      throw createServerlessError(
        "BUNEST_E063",
        `No @Cron() handler matched "${nameOrPattern}" in SchedulerRegistry.`,
        { trigger: "cron", nameOrPattern },
      );
    }
    return;
  }
  const jobs = registry.getCronJobs?.();
  const job = jobs?.get(nameOrPattern);
  if (!job || typeof job.fireOnTick !== "function") {
    throw createServerlessError(
      "BUNEST_E063",
      `No @Cron() handler matched "${nameOrPattern}" in SchedulerRegistry.`,
      { trigger: "cron", nameOrPattern },
    );
  }
  await job.fireOnTick();
}

/**
 * Dispatches a batch of queue messages (AWS SQS / Cloudflare Queues) to `@bunest/jobs`
 * `QueueRegistry` and returns succeeded IDs + per-message failures for partial batch ack/retry.
 */
export async function dispatchQueueTrigger(
  app: BunestApplication,
  queueName: string,
  messages: readonly ServerlessQueueMessage[],
): Promise<ServerlessBatchDispatchResult> {
  const registry = findProviderByCapability<ServerlessQueueRegistryLike>(
    app,
    (inst, name) =>
      name === "QueueRegistry" ||
      typeof (inst as ServerlessQueueRegistryLike).dispatchServerlessBatch ===
        "function",
  );
  if (!registry || typeof registry.dispatchServerlessBatch !== "function") {
    throw createServerlessError(
      "BUNEST_E063",
      `Cannot dispatch queue batch for "${queueName}": no QueueRegistry provider found. Import QueueModule.forRoot({ mode: "serverless" }) or configure an explicit queue handler.`,
      { trigger: "queue", queueName },
    );
  }
  return registry.dispatchServerlessBatch(queueName, messages);
}
