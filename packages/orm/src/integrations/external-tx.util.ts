import type {
  ContextStorage,
  InjectionToken,
  ModuleExport,
  Provider,
  Type,
} from "@bunest/core";
import {
  emitOrmTransactionDiagnostic,
  hasOrmTransactionSubscribers,
} from "../diagnostics";
import {
  DEFAULT_ORM_DATA_SOURCE,
  getOrmTransactionalAspectToken,
} from "../di/tokens";
import {
  assertTransactionPropagation,
  completeTransactionHookCommit,
  completeTransactionHookRollback,
  createTransactionHookCollector,
  executeWithTransactionRetries,
  exitTransactionHookScope,
  isRetryableTransactionError,
  runInTransactionHookScope,
  validateTransactionPropagation,
} from "../transaction-hooks";
import type {
  OrmIsolationLevel,
  OrmTransactionPropagation,
} from "../types";

export function externalTokenKey(
  defaultToken: string,
  token?: string | symbol,
): string {
  if (token === undefined || token === defaultToken) {
    return defaultToken;
  }
  return typeof token === "symbol" ? (token.description ?? String(token)) : token;
}

export function resolveExternalClientToken(
  prefix: string,
  defaultToken: string,
  defaultSymbol: symbol,
  token?: string | symbol,
): InjectionToken {
  if (token === undefined || token === defaultToken) {
    return defaultSymbol;
  }
  if (typeof token === "symbol") {
    return token;
  }
  return `${prefix}:${token}`;
}

export function resolveExternalHostToken(
  prefix: string,
  defaultToken: string,
  defaultHostClass: InjectionToken,
  token?: string | symbol,
): InjectionToken {
  if (token === undefined || token === defaultToken) {
    return defaultHostClass;
  }
  return `${prefix}:${externalTokenKey(defaultToken, token)}`;
}

export function resolveExternalAspectToken(
  prefix: string,
  defaultToken: string,
  token?: string | symbol,
): string {
  return `${prefix}:${externalTokenKey(defaultToken, token)}`;
}

export interface ExecuteExternalTransactionParams<TTx, T> {
  readonly txStorage: ContextStorage<TTx>;
  readonly label: string;
  readonly propagation?: OrmTransactionPropagation;
  readonly isolationLevel?: OrmIsolationLevel;
  readonly dataSource?: string;
  readonly retries?: number;
  readonly retryDelayMs?: number;
  readonly fn: (tx: TTx) => Promise<T> | T;
  readonly runNever: () => Promise<T> | T;
  readonly runNested: (
    parentTx: TTx,
    runBody: (tx: TTx) => Promise<T> | T,
  ) => Promise<T>;
  readonly runTopLevel: (
    runBody: (tx: TTx) => Promise<T> | T,
  ) => Promise<T>;
}

/**
 * Shared ALS-backed transaction propagation, lifecycle hook scoping, diagnostics emission,
 * and deadlock/serialization retry loop for external ORM integrations (Drizzle, Prisma).
 */
export async function executeExternalTransaction<TTx, T>(
  params: ExecuteExternalTransactionParams<TTx, T>,
): Promise<T> {
  const propagation = validateTransactionPropagation(
    params.propagation ?? "REQUIRED",
  );
  const isolationLevel = params.isolationLevel;
  const dataSource = params.dataSource ?? params.label;
  const parentTx = params.txStorage.getStore();

  assertTransactionPropagation(propagation, parentTx !== undefined);

  if (propagation === "NEVER") {
    return await exitTransactionHookScope(() =>
      params.txStorage.exit(() => params.runNever()),
    );
  }

  // Nested transaction participation (`REQUIRED` / `MANDATORY`)
  if (
    parentTx !== undefined &&
    (propagation === "REQUIRED" || propagation === "MANDATORY")
  ) {
    const collector = createTransactionHookCollector(true);
    const trackTx = hasOrmTransactionSubscribers();
    const start = trackTx ? performance.now() : 0;

    if (trackTx) {
      emitOrmTransactionDiagnostic({
        phase: "begin",
        ...(isolationLevel !== undefined ? { isolationLevel } : {}),
        propagation,
        dataSource,
      });
    }

    let result: T;
    try {
      result = await params.runNested(parentTx, (activeTx) =>
        params.txStorage.run(activeTx, () =>
          runInTransactionHookScope(collector, () => params.fn(activeTx)),
        ),
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (trackTx) {
        emitOrmTransactionDiagnostic({
          phase: "rollback",
          ...(isolationLevel !== undefined ? { isolationLevel } : {}),
          propagation,
          durationMs: performance.now() - start,
          error,
          dataSource,
        });
      }
      await params.txStorage.exit(() =>
        completeTransactionHookRollback(collector),
      );
      throw err;
    }

    if (trackTx) {
      emitOrmTransactionDiagnostic({
        phase: "commit",
        ...(isolationLevel !== undefined ? { isolationLevel } : {}),
        propagation,
        durationMs: performance.now() - start,
        dataSource,
      });
    }
    await completeTransactionHookCommit(collector);
    return result;
  }

  // Top-level OR `REQUIRES_NEW` independent transaction
  return await executeWithTransactionRetries(
    params.retries,
    params.retryDelayMs,
    async (_attempt, isFinalAttempt) => {
      const collector = createTransactionHookCollector(false);
      const trackTx = hasOrmTransactionSubscribers();
      const start = trackTx ? performance.now() : 0;

      if (trackTx) {
        emitOrmTransactionDiagnostic({
          phase: "begin",
          ...(isolationLevel !== undefined ? { isolationLevel } : {}),
          propagation,
          dataSource,
        });
      }

      let result: T;
      try {
        result = await params.runTopLevel((tx) =>
          params.txStorage.run(tx, () =>
            runInTransactionHookScope(collector, () => params.fn(tx)),
          ),
        );
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        if (trackTx) {
          emitOrmTransactionDiagnostic({
            phase: "rollback",
            ...(isolationLevel !== undefined ? { isolationLevel } : {}),
            propagation,
            durationMs: performance.now() - start,
            error,
            dataSource,
          });
        }
        const willRetry = !isFinalAttempt && isRetryableTransactionError(err);
        if (!willRetry) {
          await params.txStorage.exit(() =>
            completeTransactionHookRollback(collector),
          );
        }
        throw err;
      }

      if (trackTx) {
        emitOrmTransactionDiagnostic({
          phase: "commit",
          ...(isolationLevel !== undefined ? { isolationLevel } : {}),
          propagation,
          durationMs: performance.now() - start,
          dataSource,
        });
      }
      await params.txStorage.exit(() =>
        completeTransactionHookCommit(collector),
      );
      return result;
    },
  );
}

export interface ExternalAsyncOptionsConfig<TOptions, TRaw, TFactory> {
  readonly moduleName: string;
  readonly rawOptionsToken: symbol;
  readonly useFactory?: (...args: never[]) => Promise<TOptions | TRaw> | TOptions | TRaw;
  readonly inject?: InjectionToken[];
  readonly useClass?: Type<TFactory>;
  readonly useExisting?: Type<TFactory>;
  readonly invokeFactory: (
    factory: TFactory,
  ) => Promise<TOptions | TRaw> | TOptions | TRaw;
  readonly normalize: (resolved: TOptions | TRaw) => TOptions;
}

export function buildExternalAsyncOptionsProviders<TOptions, TRaw, TFactory>(
  config: ExternalAsyncOptionsConfig<TOptions, TRaw, TFactory>,
): Provider[] {
  if (config.useFactory) {
    return [
      {
        provide: config.rawOptionsToken,
        useFactory: async (...args: unknown[]) => {
          const resolved = await (
            config.useFactory as (
              ...a: unknown[]
            ) => Promise<TOptions | TRaw> | TOptions | TRaw
          )(...args);
          return config.normalize(resolved);
        },
        inject: config.inject ?? [],
      },
    ];
  }
  if (config.useClass) {
    return [
      { provide: config.useClass, useClass: config.useClass },
      {
        provide: config.rawOptionsToken,
        useFactory: async (factory: TFactory) =>
          config.normalize(await config.invokeFactory(factory)),
        inject: [config.useClass],
      },
    ];
  }
  if (config.useExisting) {
    return [
      {
        provide: config.rawOptionsToken,
        useFactory: async (factory: TFactory) =>
          config.normalize(await config.invokeFactory(factory)),
        inject: [config.useExisting],
      },
    ];
  }
  throw new Error(
    `${config.moduleName}.forRootAsync() requires one of "useFactory", "useClass", or "useExisting".`,
  );
}

export function appendOptionalOrmTransactionalBinding(
  providers: Provider[],
  exportsList: ModuleExport[],
  token: string | symbol | undefined,
  aspectToken: string,
  bindTransactional: boolean | undefined,
): void {
  if (!bindTransactional) {
    return;
  }
  const dsName = typeof token === "string" ? token : DEFAULT_ORM_DATA_SOURCE;
  const ormAspectToken = getOrmTransactionalAspectToken(dsName);
  providers.push({
    provide: ormAspectToken,
    useExisting: aspectToken,
  });
  exportsList.push(ormAspectToken);
}
