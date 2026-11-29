import type {
  SqlExecuteResult,
  SqlExecutor,
  SqlIsolationLevel,
  SqlTransaction,
  SqlTransactionOptions,
} from "../interfaces/sql-executor.interface";
import { notATransaction } from "../sql/not-a-transaction";
import { type Duration, parseDuration } from "../utils/duration.util";
import {
  describeValue,
  hasMethod,
  isolationSql,
  type UpperSqlIsolationLevel,
} from "../utils/executor.util";
import { loadOptionalModule } from "../utils/module.util";

export interface StrictSqlTransaction extends SqlTransaction {
  execute(text: string, params?: readonly unknown[]): Promise<SqlExecuteResult>;
}

export type DialectSqlTransaction<D extends "mysql" | "postgres"> =
  D extends "mysql" ? StrictSqlTransaction : SqlTransaction;

export interface DialectSqlExecutor<
  D extends "mysql" | "postgres",
> extends SqlExecutor<D> {
  readonly dialect: D;
  execute(text: string, params?: readonly unknown[]): Promise<SqlExecuteResult>;
  transaction<T>(
    work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
    options?: SqlTransactionOptions,
  ): Promise<T>;
  wrapTransaction(transaction: unknown): StrictSqlTransaction;
}

type TxWorkRunner<D extends "mysql" | "postgres"> = <T>(
  work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
  transaction: StrictSqlTransaction,
) => Promise<T>;

function directTxWork<D extends "mysql" | "postgres", T>(
  work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
  tx: StrictSqlTransaction,
): Promise<T> {
  return work(tx as DialectSqlTransaction<D>);
}

// ============================================================================
// Kysely
// ============================================================================

export interface KyselyBaseLike {
  readonly isTransaction: boolean;
  executeQuery(query: any): Promise<{
    rows: unknown[];
    numAffectedRows?: bigint;
  }>;
  withoutPlugins(): KyselyBaseLike;
  transaction(): {
    setIsolationLevel(level: SqlIsolationLevel): {
      execute<T>(work: (trx: any) => Promise<T>): Promise<T>;
    };
    execute<T>(work: (trx: any) => Promise<T>): Promise<T>;
  };
  getExecutor?(): { adapter?: object };
}

interface CompiledQueryFactory {
  raw(sql: string, parameters?: unknown[]): unknown;
}

const FALLBACK_COMPILED_QUERY: CompiledQueryFactory = {
  raw: (sql: string, parameters: unknown[] = []) =>
    Object.freeze({
      query: { kind: "RawNode", sqlFragments: [sql], parameters },
      sql,
      parameters,
    }),
};

let compiledQueryPromise: Promise<CompiledQueryFactory> | undefined;

async function getCompiledQuery(): Promise<CompiledQueryFactory> {
  if (!compiledQueryPromise) {
    compiledQueryPromise = loadOptionalModule<{
      CompiledQuery?: CompiledQueryFactory;
    }>("kysely")
      .then((mod) => mod.CompiledQuery ?? FALLBACK_COMPILED_QUERY)
      .catch(() => FALLBACK_COMPILED_QUERY);
  }
  return compiledQueryPromise;
}

function isKysely(value: unknown): value is KyselyBaseLike {
  return (
    hasMethod(value, "executeQuery") &&
    hasMethod(value, "withoutPlugins") &&
    typeof (value as { isTransaction?: unknown }).isTransaction === "boolean"
  );
}

function otherKyselyDatabase(
  db: KyselyBaseLike,
  otherAdapters: ReadonlyMap<string, string>,
): string | undefined {
  let adapter: object | undefined;
  try {
    adapter = db.getExecutor?.()?.adapter;
  } catch {
    return undefined;
  }
  for (
    let type: unknown = (adapter as { constructor?: unknown } | undefined)
      ?.constructor;
    typeof type === "function";
    type = Object.getPrototypeOf(type)
  ) {
    const database = otherAdapters.get(type.name);
    if (database) {
      return database;
    }
  }
  return undefined;
}

export interface KyselyDialectConfig<D extends "mysql" | "postgres"> {
  readonly dialect: D;
  readonly dialectName: string;
  readonly otherAdapters: ReadonlyMap<string, string>;
  readonly beforeSend?: (text: string, params: readonly unknown[]) => void;
  readonly runWork?: TxWorkRunner<D>;
}

export function createKyselyExecutor<D extends "mysql" | "postgres">(
  db: KyselyBaseLike,
  config: KyselyDialectConfig<D>,
): DialectSqlExecutor<D> {
  if (!isKysely(db) || db.isTransaction) {
    throw new TypeError(
      isKysely(db)
        ? "fromKysely() takes the Kysely instance, not a transaction: pass that to a store method that takes your transaction ({ transaction: trx })."
        : `fromKysely() takes a Kysely instance, got ${describeValue(db)}.`,
    );
  }
  const database = otherKyselyDatabase(db, config.otherAdapters);
  if (database) {
    throw new TypeError(
      `fromKysely() takes a Kysely instance with a ${config.dialectName} dialect, not a ${database} one.`,
    );
  }

  const runWork = config.runWork ?? directTxWork;

  const send = async (
    target: KyselyBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: unknown[]; numAffectedRows?: bigint }> => {
    config.beforeSend?.(text, params);
    const CompiledQuery = await getCompiledQuery();
    return target.executeQuery(CompiledQuery.raw(text, [...params]));
  };

  const run = async <R extends object>(
    target: KyselyBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<R[]> => (await send(target, text, params)).rows as R[];

  const write = async (
    target: KyselyBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<SqlExecuteResult> => ({
    affectedRows: Number(
      (await send(target, text, params)).numAffectedRows ?? 0,
    ),
  });

  const makeTransaction = (trx: KyselyBaseLike): StrictSqlTransaction => {
    const raw = trx.withoutPlugins();
    return {
      query: <R extends object = Record<string, unknown>>(
        text: string,
        params: readonly unknown[] = [],
      ) => run<R>(raw, text, params),
      execute: (text: string, params: readonly unknown[] = []) =>
        write(raw, text, params),
      native: trx,
    };
  };

  const rawRoot = db.withoutPlugins();

  return {
    dialect: config.dialect,
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(rawRoot, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(rawRoot, text, params),
    async transaction<T>(
      work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
      options: SqlTransactionOptions = {},
    ): Promise<T> {
      const builder = db.transaction();
      const inTransaction = (trx: KyselyBaseLike) =>
        runWork(work, makeTransaction(trx));
      if (!options.isolationLevel) {
        return builder.execute(inTransaction);
      }
      isolationSql(options.isolationLevel);
      return builder
        .setIsolationLevel(options.isolationLevel)
        .execute(inTransaction);
    },
    wrapTransaction(transaction: unknown): StrictSqlTransaction {
      if (!isKysely(transaction) || !transaction.isTransaction) {
        throw notATransaction(
          isKysely(transaction)
            ? "Pass the trx your db.transaction().execute() callback receives, not the Kysely instance: it runs each statement outside your transaction."
            : `Pass the trx your Kysely db.transaction().execute() callback receives, got ${describeValue(transaction)}.`,
        );
      }
      const other = otherKyselyDatabase(transaction, config.otherAdapters);
      if (other) {
        throw notATransaction(
          `Pass the trx of a Kysely instance with a ${config.dialectName} dialect, not a ${other} one: the store's statements run on ${config.dialectName}.`,
        );
      }
      return makeTransaction(transaction);
    },
  };
}

// ============================================================================
// Drizzle
// ============================================================================

const DRIZZLE_ENTITY_KIND = Symbol.for("drizzle:entityKind");

export interface DrizzleBaseLike {
  execute(query: any): PromiseLike<unknown>;
  transaction<T>(
    work: (tx: any) => Promise<T>,
    config?: {
      isolationLevel?: SqlIsolationLevel;
    },
  ): Promise<T>;
}

export interface DrizzleSqlBuilder {
  raw(text: string): unknown;
  param(value: unknown): unknown;
  join(chunks: unknown[]): unknown;
}

const FALLBACK_DRIZZLE_SQL: DrizzleSqlBuilder = {
  raw: (text: string) => ({ value: [text] }),
  param: (value: unknown) => ({ value }),
  join: (chunks: unknown[]) => ({ queryChunks: chunks }),
};

let drizzleSqlPromise: Promise<DrizzleSqlBuilder> | undefined;

export async function getDrizzleSql(): Promise<DrizzleSqlBuilder> {
  if (!drizzleSqlPromise) {
    drizzleSqlPromise = loadOptionalModule<{ sql?: DrizzleSqlBuilder }>(
      "drizzle-orm",
    )
      .then((mod) => mod.sql ?? FALLBACK_DRIZZLE_SQL)
      .catch(() => FALLBACK_DRIZZLE_SQL);
  }
  return drizzleSqlPromise;
}

export function drizzleEntityKinds(value: unknown): string[] {
  const kinds: string[] = [];
  if (typeof value !== "object" || value === null) {
    return kinds;
  }
  for (
    let type: unknown = (value as { constructor?: unknown }).constructor;
    typeof type === "function";
    type = Object.getPrototypeOf(type)
  ) {
    const kind = (type as unknown as Record<symbol, unknown>)[
      DRIZZLE_ENTITY_KIND
    ];
    if (typeof kind === "string") {
      kinds.push(kind);
    }
  }
  return kinds;
}

export interface DrizzleDialectConfig<
  D extends "mysql" | "postgres",
  TDb extends DrizzleBaseLike,
> {
  readonly dialect: D;
  readonly isDatabase: (value: unknown) => boolean;
  readonly isTransaction: (value: unknown) => boolean;
  readonly validateDatabase?: (db: TDb) => void;
  readonly formatInvalidDatabaseError: (db: unknown) => string;
  readonly formatInvalidTransactionError: (transaction: unknown) => string;
  readonly send: (
    db: TDb,
    text: string,
    params: readonly unknown[],
  ) => Promise<unknown>;
  readonly extractRows: <R extends object>(result: unknown) => R[];
  readonly extractAffectedRows: (result: unknown) => number;
  readonly runWork?: TxWorkRunner<D>;
}

export function createDrizzleExecutor<
  D extends "mysql" | "postgres",
  TDb extends DrizzleBaseLike,
>(db: TDb, config: DrizzleDialectConfig<D, TDb>): DialectSqlExecutor<D> {
  if (
    !config.isDatabase(db) ||
    config.isTransaction(db) ||
    !hasMethod(db, "execute")
  ) {
    throw new TypeError(config.formatInvalidDatabaseError(db));
  }
  config.validateDatabase?.(db);

  const runWork = config.runWork ?? directTxWork;

  const run = async <R extends object>(
    target: TDb,
    text: string,
    params: readonly unknown[],
  ): Promise<R[]> => config.extractRows<R>(await config.send(target, text, params));

  const write = async (
    target: TDb,
    text: string,
    params: readonly unknown[],
  ): Promise<SqlExecuteResult> => ({
    affectedRows: config.extractAffectedRows(
      await config.send(target, text, params),
    ),
  });

  const makeTransaction = (tx: TDb): StrictSqlTransaction => ({
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(tx, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(tx, text, params),
    native: tx,
  });

  return {
    dialect: config.dialect,
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(db, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(db, text, params),
    async transaction<T>(
      work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
      options: SqlTransactionOptions = {},
    ): Promise<T> {
      const txConfig = options.isolationLevel
        ? { isolationLevel: options.isolationLevel }
        : undefined;
      if (txConfig) {
        isolationSql(txConfig.isolationLevel);
      }
      return db.transaction(
        (tx: TDb) => runWork(work, makeTransaction(tx)),
        txConfig,
      );
    },
    wrapTransaction(transaction: unknown): StrictSqlTransaction {
      if (!config.isTransaction(transaction)) {
        throw notATransaction(
          config.formatInvalidTransactionError(transaction),
        );
      }
      return makeTransaction(transaction as TDb);
    },
  };
}

// ============================================================================
// Prisma
// ============================================================================

export interface PrismaClientBaseLike {
  $queryRawUnsafe(query: string, ...values: any[]): PromiseLike<unknown>;
  $executeRawUnsafe(query: string, ...values: any[]): PromiseLike<number>;
}

export interface PrismaRootClientBaseLike extends PrismaClientBaseLike {
  $connect(): Promise<void>;
  $transaction<T>(
    work: (tx: any) => Promise<T>,
    options?: {
      isolationLevel?: any;
      maxWait?: number;
      timeout?: number;
    },
  ): Promise<T>;
}

/**
 * What `fromPrisma()` takes besides the client: limits of the interactive transactions the store runs itself.
 */
export interface PrismaExecutorOptions {
  /** How long a transaction of the store's may wait to start (for a connection). Default: `'10s'`. */
  maxWait?: Duration;
  /** How long a transaction of the store's may run before Prisma rolls it back. Default: `'1m'`. */
  timeout?: Duration;
}

const PRISMA_ISOLATION: Record<UpperSqlIsolationLevel, string> = {
  "READ UNCOMMITTED": "ReadUncommitted",
  "READ COMMITTED": "ReadCommitted",
  "REPEATABLE READ": "RepeatableRead",
  SERIALIZABLE: "Serializable",
};

export interface PrismaDialectConfig<D extends "mysql" | "postgres"> {
  readonly dialect: D;
  readonly beforeSend?: (text: string, params: readonly unknown[]) => void;
  readonly runWork?: TxWorkRunner<D>;
}

export function createPrismaExecutor<D extends "mysql" | "postgres">(
  prisma: PrismaRootClientBaseLike,
  options: PrismaExecutorOptions,
  config: PrismaDialectConfig<D>,
): DialectSqlExecutor<D> {
  if (
    !hasMethod(prisma, "$queryRawUnsafe") ||
    !hasMethod(prisma, "$transaction") ||
    !hasMethod(prisma, "$connect")
  ) {
    throw new TypeError(
      hasMethod(prisma, "$queryRawUnsafe")
        ? "fromPrisma() takes the Prisma client, not a transaction client: pass that to a store method that takes your transaction ({ transaction: tx })."
        : `fromPrisma() takes a Prisma client, got ${describeValue(prisma)}.`,
    );
  }

  const limits = {
    maxWait: parseDuration(options.maxWait ?? "10s"),
    timeout: parseDuration(options.timeout ?? "1m"),
  };
  const runWork = config.runWork ?? directTxWork;

  const run = async <R extends object>(
    target: PrismaClientBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<R[]> => {
    config.beforeSend?.(text, params);
    return ((await target.$queryRawUnsafe(text, ...params)) ?? []) as R[];
  };

  const write = async (
    target: PrismaClientBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<SqlExecuteResult> => {
    config.beforeSend?.(text, params);
    return {
      affectedRows: Number(await target.$executeRawUnsafe(text, ...params)),
    };
  };

  const makeTransaction = (tx: PrismaClientBaseLike): StrictSqlTransaction => ({
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(tx, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(tx, text, params),
    native: tx,
  });

  return {
    dialect: config.dialect,
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(prisma, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(prisma, text, params),
    async transaction<T>(
      work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
      txOptions: SqlTransactionOptions = {},
    ): Promise<T> {
      return prisma.$transaction(
        (tx: PrismaClientBaseLike) => runWork(work, makeTransaction(tx)),
        {
          ...limits,
          ...(txOptions.isolationLevel
            ? {
                isolationLevel:
                  PRISMA_ISOLATION[isolationSql(txOptions.isolationLevel)],
              }
            : {}),
        },
      );
    },
    wrapTransaction(transaction: unknown): StrictSqlTransaction {
      if (
        !hasMethod(transaction, "$queryRawUnsafe") ||
        hasMethod(transaction, "$connect")
      ) {
        throw notATransaction(
          hasMethod(transaction, "$connect")
            ? "Pass the tx your prisma.$transaction(async (tx) => ...) callback receives, not the client: it runs each statement outside your transaction."
            : `Pass the tx your Prisma $transaction(async (tx) => ...) callback receives, got ${describeValue(transaction)}.`,
        );
      }
      return makeTransaction(transaction as PrismaClientBaseLike);
    },
  };
}

// ============================================================================
// Bun.SQL
// ============================================================================

export interface BunSqlTransactionBaseLike {
  unsafe(query: string, values?: any[]): PromiseLike<unknown>;
  savepoint?(...args: any[]): Promise<unknown>;
}

export interface BunSqlBaseLike extends BunSqlTransactionBaseLike {
  begin<T>(work: (tx: any) => Promise<T>): Promise<T>;
  begin<T>(options: string, work: (tx: any) => Promise<T>): Promise<T>;
  readonly options?: { readonly adapter?: string };
}

export interface BunSqlServiceBaseLike<
  TSql extends BunSqlBaseLike = BunSqlBaseLike,
> {
  readonly raw: TSql;
}

function unwrapBunSql(value: unknown): unknown {
  if (
    typeof value === "object" &&
    value !== null &&
    "raw" in value &&
    hasMethod((value as { raw?: unknown }).raw, "begin")
  ) {
    return (value as { raw: unknown }).raw;
  }
  return value;
}

function isBunSqlRoot(value: unknown): value is BunSqlBaseLike {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { unsafe?: unknown }).unsafe === "function" &&
    typeof (value as { begin?: unknown }).begin === "function"
  );
}

export interface BunSqlDialectConfig<
  D extends "mysql" | "postgres",
  TSql extends BunSqlBaseLike,
  TTx extends BunSqlTransactionBaseLike,
> {
  readonly dialect: D;
  readonly allowedAdapters: readonly string[];
  readonly dialectLabel: string;
  readonly isTransaction: (value: unknown) => value is TTx;
  readonly beforeSend?: (text: string, params: readonly unknown[]) => void;
  readonly extractAffectedRows: (
    result: { affectedRows?: unknown; count?: unknown } | undefined,
  ) => number;
  readonly runTransaction: <T>(
    sql: TSql,
    work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
    options: SqlTransactionOptions,
    makeTransaction: (tx: TTx, native: unknown) => StrictSqlTransaction,
  ) => Promise<T>;
}

export function createBunSqlExecutor<
  D extends "mysql" | "postgres",
  TSql extends BunSqlBaseLike,
  TTx extends BunSqlTransactionBaseLike,
>(
  client: TSql | BunSqlServiceBaseLike<TSql>,
  config: BunSqlDialectConfig<D, TSql, TTx>,
): DialectSqlExecutor<D> {
  const sql = unwrapBunSql(client);
  if (!isBunSqlRoot(sql)) {
    throw new TypeError(
      config.isTransaction(client)
        ? "fromBunSql() takes a Bun.SQL instance, not a transaction: pass the tx to a store method that takes your transaction ({ transaction: tx })."
        : `fromBunSql() takes a Bun.SQL instance (or SqlService), got ${describeValue(client)}.`,
    );
  }
  const adapter = sql.options?.adapter;
  if (adapter !== undefined && !config.allowedAdapters.includes(adapter)) {
    throw new TypeError(
      `fromBunSql() takes a Bun.SQL instance connected to ${config.dialectLabel}, not '${adapter}'.`,
    );
  }

  const run = async <R extends object>(
    db: BunSqlTransactionBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<R[]> => {
    config.beforeSend?.(text, params);
    const result = await db.unsafe(text, [...params]);
    return (Array.isArray(result) ? [...result] : []) as R[];
  };

  const write = async (
    db: BunSqlTransactionBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<SqlExecuteResult> => {
    config.beforeSend?.(text, params);
    const result = (await db.unsafe(text, [...params])) as
      | { affectedRows?: unknown; count?: unknown }
      | undefined;
    return { affectedRows: config.extractAffectedRows(result) };
  };

  const makeTransaction = (
    tx: TTx,
    native: unknown,
  ): StrictSqlTransaction => ({
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(tx, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(tx, text, params),
    native,
  });

  const unwrapTx = (value: unknown): TTx | undefined => {
    if (config.isTransaction(value)) {
      return value;
    }
    if (
      typeof value === "object" &&
      value !== null &&
      "client" in value &&
      config.isTransaction((value as { client?: unknown }).client)
    ) {
      return (value as { client: TTx }).client;
    }
    return undefined;
  };

  const typedSql = sql as TSql;

  return {
    dialect: config.dialect,
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => run<R>(typedSql, text, params),
    execute: (text: string, params: readonly unknown[] = []) =>
      write(typedSql, text, params),
    transaction<T>(
      work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
      options: SqlTransactionOptions = {},
    ): Promise<T> {
      return config.runTransaction(typedSql, work, options, makeTransaction);
    },
    wrapTransaction(transaction: unknown): StrictSqlTransaction {
      const tx = unwrapTx(transaction);
      if (!tx) {
        throw notATransaction(
          isBunSqlRoot(unwrapBunSql(transaction))
            ? "Pass the tx your sql.begin() callback receives, not the Bun.SQL instance: it runs each statement outside your transaction."
            : `Pass the tx your Bun.SQL begin() callback receives, got ${describeValue(transaction)}.`,
        );
      }
      return makeTransaction(tx, transaction);
    },
  };
}

// ============================================================================
// TypeORM
// ============================================================================

const TYPEORM_DATA_SOURCE = Symbol.for("DataSource");
const TYPEORM_ENTITY_MANAGER = Symbol.for("EntityManager");

export interface TypeOrmQueryRunnerBaseLike {
  query(
    query: string,
    parameters?: any[],
    useStructuredResult?: boolean,
  ): Promise<unknown>;
  readonly isTransactionActive: boolean;
  release(): Promise<void>;
  readonly connection?: { readonly options?: { readonly type?: string } };
}

export interface TypeOrmDataSourceBaseLike {
  createQueryRunner(): TypeOrmQueryRunnerBaseLike;
  transaction<T>(work: (manager: any) => Promise<T>): Promise<T>;
  transaction<T>(
    isolationLevel: any,
    work: (manager: any) => Promise<T>,
  ): Promise<T>;
  readonly options: {
    readonly type: string;
  };
}

export interface TypeOrmEntityManagerBaseLike<
  TDS extends TypeOrmDataSourceBaseLike = TypeOrmDataSourceBaseLike,
> {
  readonly connection: TDS;
  readonly queryRunner?: TypeOrmQueryRunnerBaseLike;
}

function isTypeOrmDataSource(value: unknown): value is TypeOrmDataSourceBaseLike {
  return (
    (value as Record<string, unknown> | null)?.["@instanceof"] ===
      TYPEORM_DATA_SOURCE && hasMethod(value, "createQueryRunner")
  );
}

function isTypeOrmEntityManager<TDS extends TypeOrmDataSourceBaseLike>(
  value: unknown,
): value is TypeOrmEntityManagerBaseLike<TDS> {
  return (
    (value as Record<string, unknown> | null)?.["@instanceof"] ===
    TYPEORM_ENTITY_MANAGER
  );
}

function isTypeOrmQueryRunner(
  value: unknown,
): value is TypeOrmQueryRunnerBaseLike {
  return (
    hasMethod(value, "query") &&
    hasMethod(value, "startTransaction") &&
    typeof (value as { isTransactionActive?: unknown }).isTransactionActive ===
      "boolean"
  );
}

export interface TypeOrmDialectConfig<
  D extends "mysql" | "postgres",
  TDS extends TypeOrmDataSourceBaseLike,
> {
  readonly dialect: D;
  readonly allowedTypes: readonly string[];
  readonly expectedTypesLabel: string;
  readonly dialectLabel: string;
  readonly validateDataSource?: (source: TDS) => void;
  readonly beforeSend?: (text: string, params: readonly unknown[]) => void;
  readonly runWork?: TxWorkRunner<D>;
}

export function createTypeOrmExecutor<
  D extends "mysql" | "postgres",
  TDS extends TypeOrmDataSourceBaseLike,
>(
  dataSource: TDS | TypeOrmEntityManagerBaseLike<TDS>,
  config: TypeOrmDialectConfig<D, TDS>,
): DialectSqlExecutor<D> {
  const source = isTypeOrmEntityManager<TDS>(dataSource)
    ? dataSource.connection
    : dataSource;
  if (
    isTypeOrmEntityManager<TDS>(dataSource) &&
    dataSource.queryRunner?.isTransactionActive
  ) {
    throw new TypeError(
      "fromTypeOrm() takes the DataSource (or its manager), not a transaction's manager: pass that to a store method that takes your transaction ({ transaction: manager }).",
    );
  }
  if (!isTypeOrmDataSource(source)) {
    throw new TypeError(
      `fromTypeOrm() takes a TypeORM DataSource (or its manager), got ${describeValue(dataSource)}.`,
    );
  }
  if (!config.allowedTypes.includes(source.options.type)) {
    throw new TypeError(
      `fromTypeOrm() takes a DataSource of type ${config.expectedTypesLabel}, not '${source.options.type}'.`,
    );
  }
  const typedSource = source as TDS;
  config.validateDataSource?.(typedSource);

  const runWork = config.runWork ?? directTxWork;

  const run = async <R extends object>(
    runner: TypeOrmQueryRunnerBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<R[]> => {
    const result = (await runner.query(text, [...params], true)) as
      | { records?: unknown }
      | undefined;
    return (Array.isArray(result?.records) ? result.records : []) as R[];
  };

  const write = async (
    runner: TypeOrmQueryRunnerBaseLike,
    text: string,
    params: readonly unknown[],
  ): Promise<SqlExecuteResult> => {
    const result = (await runner.query(text, [...params], true)) as
      | { affected?: unknown }
      | undefined;
    return { affectedRows: Number(result?.affected ?? 0) };
  };

  const makeTransaction = (
    runner: TypeOrmQueryRunnerBaseLike,
    native: unknown,
  ): StrictSqlTransaction => ({
    query: <R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ) => {
      config.beforeSend?.(text, params);
      return run<R>(runner, text, params);
    },
    execute: (text: string, params: readonly unknown[] = []) => {
      config.beforeSend?.(text, params);
      return write(runner, text, params);
    },
    native,
  });

  return {
    dialect: config.dialect,
    async query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<R[]> {
      config.beforeSend?.(text, params);
      const runner = typedSource.createQueryRunner();
      try {
        return await run<R>(runner, text, params);
      } finally {
        await runner.release();
      }
    },
    async execute(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<SqlExecuteResult> {
      config.beforeSend?.(text, params);
      const runner = typedSource.createQueryRunner();
      try {
        return await write(runner, text, params);
      } finally {
        await runner.release();
      }
    },
    async transaction<T>(
      work: (transaction: DialectSqlTransaction<D>) => Promise<T>,
      options: SqlTransactionOptions = {},
    ): Promise<T> {
      const inTransaction = (manager: TypeOrmEntityManagerBaseLike<TDS>) =>
        runWork(work, makeTransaction(manager.queryRunner!, manager));
      return options.isolationLevel
        ? typedSource.transaction(
            isolationSql(options.isolationLevel),
            inTransaction,
          )
        : typedSource.transaction(inTransaction);
    },
    wrapTransaction(transaction: unknown): StrictSqlTransaction {
      let runner: TypeOrmQueryRunnerBaseLike | undefined;
      if (isTypeOrmEntityManager<TDS>(transaction)) {
        runner = transaction.queryRunner;
      } else if (isTypeOrmQueryRunner(transaction)) {
        runner = transaction;
      }
      if (!runner?.isTransactionActive) {
        throw notATransaction(
          isTypeOrmEntityManager<TDS>(transaction) ||
            isTypeOrmQueryRunner(transaction)
            ? "Pass the EntityManager your dataSource.transaction() callback receives (or a QueryRunner after startTransaction()), not dataSource.manager or a runner outside a transaction: each statement would commit on its own."
            : `Pass the EntityManager your TypeORM dataSource.transaction() callback receives, got ${describeValue(transaction)}.`,
        );
      }
      const type = runner.connection?.options?.type;
      if (type !== undefined && !config.allowedTypes.includes(type)) {
        throw notATransaction(
          `Pass the EntityManager of a DataSource of type ${config.expectedTypesLabel}, not '${String(type)}': the store's statements run on ${config.dialectLabel}.`,
        );
      }
      return makeTransaction(runner, transaction);
    },
  };
}
