/**
 * Zero-OS-cron Edge stub for `os-cron.ts` (ADR-021).
 *
 * Selected automatically by `bunest build --preset=cloudflare` and
 * `bunest build --preset=deno-deploy` so Edge V8 isolate bundles drop
 * OS-level `Bun.cron` / crontab / launchd / Task Scheduler registration code.
 *
 * `createDefaultOsCronAdapter()` and `new OsCronService()` succeed lazily so
 * `ScheduleModule.forRoot({ mode: "serverless" })` boots cleanly; invoking any
 * OS-cron registration, removal, sync, or bootstrap operation throws `BUNEST_E061`.
 */
import {
  Inject,
  Injectable,
  Optional,
  type BunestApplicationContext,
  type BunestCreateOptions,
  type DiscoveryService,
  type IEntryNestModule,
  type InjectionToken,
  type OnModuleInit,
} from "@bunest/core";
import { createServerlessError } from "@bunest/core/common";
import { OS_CRON_ADAPTER, SCHEDULE_MODULE_OPTIONS } from "./constants";
import type {
  OsCronController,
  OsCronHandler,
  OsCronJobDefinition,
  OsCronModuleExport,
  OsCronRuntimeAdapter,
  ScheduleModuleOptions,
} from "./interfaces/scheduler.interface";

/**
 * Bun's OS-level cron title pattern (`crontab` markers, `launchd` labels,
 * Windows Task Scheduler names): alphanumeric, hyphens, and underscores only.
 */
export const OS_CRON_TITLE_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface DefineOsCronJobOptions {
  readonly onError?: (
    error: unknown,
    controller: OsCronController,
  ) => unknown | Promise<unknown>;
  readonly rethrow?: boolean;
}

export type OsCronBootstrapTarget =
  | ((
      app: BunestApplicationContext,
      controller: OsCronController,
    ) => unknown | Promise<unknown>)
  | {
      readonly provider: InjectionToken;
      readonly method: string | symbol;
    }
  | {
      readonly jobName: string;
    }
  | {
      readonly osCronTitle: string;
    };

export interface OsCronBootstrapOptions
  extends DefineOsCronJobOptions,
    Omit<BunestCreateOptions, "httpAdapter"> {
  readonly cls?: boolean;
}

export interface OsCronSyncOptions {
  readonly removeTitles?: readonly string[];
  readonly adapter?: OsCronRuntimeAdapter;
}

export interface OsCronSyncResult {
  readonly registered: readonly OsCronJobDefinition[];
  readonly removed: readonly string[];
}

function unsupportedOsCronError(operation: string, title?: string): Error {
  return createServerlessError(
    "BUNEST_E061",
    `OS cron operation "${operation}"${title ? ` ("${title}")` : ""} is not supported in Edge isolate runtimes (Cloudflare Workers / Deno Deploy). Use @Cron() with ScheduleModule.forRoot({ mode: "serverless" }) and platform Cron Triggers instead.`,
    { operation, ...(title ? { title } : {}) },
  );
}

function unsupportedOsCron(operation: string, title?: string): never {
  throw unsupportedOsCronError(operation, title);
}

export function validateOsCronTitle(title: string): string {
  unsupportedOsCron("validateOsCronTitle", title);
}

export function validateOsCronSchedule(schedule: string): string {
  unsupportedOsCron("validateOsCronSchedule", schedule);
}

export function createDefaultOsCronAdapter(): OsCronRuntimeAdapter {
  return {
    register(_path: string, _schedule: string, title: string): Promise<void> {
      return Promise.reject(
        unsupportedOsCronError("OsCronRuntimeAdapter.register", title),
      );
    },
    remove(title: string): Promise<void> {
      return Promise.reject(
        unsupportedOsCronError("OsCronRuntimeAdapter.remove", title),
      );
    },
  };
}

export function registerOsCronJob(
  definition: OsCronJobDefinition,
  _adapter?: OsCronRuntimeAdapter,
): Promise<OsCronJobDefinition> {
  return Promise.reject(
    unsupportedOsCronError("registerOsCronJob", definition?.title),
  );
}

export function removeOsCronJob(
  title: string,
  _adapter?: OsCronRuntimeAdapter,
): Promise<void> {
  return Promise.reject(unsupportedOsCronError("removeOsCronJob", title));
}

export function syncOsCronJobs(
  _definitions: readonly OsCronJobDefinition[],
  _options: OsCronSyncOptions = {},
): Promise<OsCronSyncResult> {
  return Promise.reject(unsupportedOsCronError("syncOsCronJobs"));
}

export function defineOsCronJob(
  _handler: OsCronHandler,
  _options: DefineOsCronJobOptions = {},
): OsCronModuleExport {
  unsupportedOsCron("defineOsCronJob");
}

export function bootstrapCronApplication(
  _rootModule: IEntryNestModule,
  _target: OsCronBootstrapTarget,
  _options: OsCronBootstrapOptions = {},
): OsCronModuleExport {
  unsupportedOsCron("bootstrapCronApplication");
}

@Injectable()
export class OsCronService implements OnModuleInit {
  constructor(
    @Optional()
    @Inject(OS_CRON_ADAPTER)
    _adapter?: OsCronRuntimeAdapter,
    @Optional()
    @Inject(SCHEDULE_MODULE_OPTIONS)
    private readonly moduleOptions: ScheduleModuleOptions = {},
    @Optional()
    _discoveryService?: DiscoveryService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (
      this.moduleOptions.registerOsCronOnInit === true &&
      this.moduleOptions.osCronJobs &&
      this.moduleOptions.osCronJobs.length > 0
    ) {
      await this.syncConfigured();
    }
  }

  register(definition: OsCronJobDefinition): Promise<OsCronJobDefinition> {
    return Promise.reject(
      unsupportedOsCronError("OsCronService.register", definition?.title),
    );
  }

  remove(title: string): Promise<void> {
    return Promise.reject(
      unsupportedOsCronError("OsCronService.remove", title),
    );
  }

  sync(
    _definitions: readonly OsCronJobDefinition[],
    _options: Omit<OsCronSyncOptions, "adapter"> = {},
  ): Promise<OsCronSyncResult> {
    return Promise.reject(unsupportedOsCronError("OsCronService.sync"));
  }

  syncConfigured(): Promise<OsCronSyncResult> {
    return Promise.reject(
      unsupportedOsCronError("OsCronService.syncConfigured"),
    );
  }

  discoverDecoratedJobs(_defaultPath?: string): OsCronJobDefinition[] {
    unsupportedOsCron("OsCronService.discoverDecoratedJobs");
  }

  getRegisteredJobs(): Map<string, OsCronJobDefinition> {
    return new Map();
  }

  parseNext(
    _expression: string,
    _fromDate: Date = new Date(),
    _timeZone?: string,
  ): Date {
    unsupportedOsCron("OsCronService.parseNext");
  }

  preview(
    _expression: string,
    _count = 5,
    _fromDate: Date = new Date(),
    _timeZone?: string,
  ): Date[] {
    unsupportedOsCron("OsCronService.preview");
  }
}
