import { isNumber, sha256 } from "@bunest/core/common";

export type ResilienceSqlDialect = "postgres" | "mysql" | "sqlite";

export interface ResilienceSqlQueryResult<T = Record<string, unknown>> {
  rows?: readonly T[];
  affectedRows?: number | null;
  rowCount?: number | null;
  changes?: number | null;
  count?: number | null;
}

export interface ResilienceSqlQueryExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ):
    | Promise<ResilienceSqlQueryResult<T> | readonly T[]>
    | ResilienceSqlQueryResult<T>
    | readonly T[];
  execute?(
    sql: string,
    params?: readonly unknown[],
  ):
    | Promise<ResilienceSqlQueryResult | void>
    | ResilienceSqlQueryResult
    | void;
}

export interface ResilienceBunSqlClientLike {
  unsafe<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): PromiseLike<
    readonly T[] & {
      count?: number | null;
      affectedRows?: number | null;
    }
  >;
}

export interface ResilienceBunSqliteDatabaseLike {
  prepare(sql: string): {
    all(...params: never[]): unknown[];
    run(...params: never[]): { changes: number };
    finalize?(): void;
  };
  exec(sql: string): void;
}

export type ResilienceSqlExecutorLike =
  | ResilienceSqlQueryExecutor
  | ResilienceBunSqlClientLike
  | ResilienceBunSqliteDatabaseLike;

export interface ResilienceSqlMigrationOptions {
  readonly tablePrefix?: string;
  readonly tableName?: string;
}

export interface NormalizedSqlQueryResult<T> {
  rows: T[];
  affectedRows: number;
}

const DEFAULT_TABLE_PREFIX = "bunest_";
const SAFE_IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function resolveResilienceTableName(
  storeName: string,
  defaultTableSuffix: string,
  options: ResilienceSqlMigrationOptions = {},
): string {
  if (options.tableName !== undefined) {
    if (!SAFE_IDENTIFIER_PATTERN.test(options.tableName)) {
      throw new TypeError(
        `${storeName}: tableName must match /^[a-zA-Z_][a-zA-Z0-9_]*$/ (got ${JSON.stringify(options.tableName)})`,
      );
    }
    return options.tableName;
  }
  const prefix = options.tablePrefix ?? DEFAULT_TABLE_PREFIX;
  if (prefix !== "" && !SAFE_IDENTIFIER_PATTERN.test(prefix)) {
    throw new TypeError(
      `${storeName}: tablePrefix must match /^[a-zA-Z_][a-zA-Z0-9_]*$/ or be empty (got ${JSON.stringify(prefix)})`,
    );
  }
  return `${prefix}${defaultTableSuffix}`;
}

export function hashResilienceKey(key: string): string {
  return sha256(key);
}

export function normalizeSqlTtlMs(
  storeName: string,
  ttl: number,
  method: string,
): number {
  if (!Number.isFinite(ttl) || ttl <= 0) {
    throw new RangeError(
      `${storeName}.${method}(): ttl must be a positive finite number of milliseconds, got ${String(ttl)}`,
    );
  }
  return Math.max(1, Math.trunc(ttl));
}

export function isBunSqlClient(
  executor: unknown,
): executor is ResilienceBunSqlClientLike {
  return (
    executor !== null &&
    (typeof executor === "object" || typeof executor === "function") &&
    typeof (executor as ResilienceBunSqlClientLike).unsafe === "function"
  );
}

export function isBunSqliteDatabase(
  executor: unknown,
): executor is ResilienceBunSqliteDatabaseLike {
  return (
    executor !== null &&
    typeof executor === "object" &&
    typeof (executor as ResilienceBunSqliteDatabaseLike).prepare ===
      "function" &&
    typeof (executor as ResilienceBunSqliteDatabaseLike).exec === "function"
  );
}

/**
 * Adapts a `bun:sqlite` `Database` instance into a `ResilienceSqlQueryExecutor`
 * with zero external dependencies.
 */
export function createBunSqliteResilienceExecutor(
  db: ResilienceBunSqliteDatabaseLike,
): ResilienceSqlQueryExecutor {
  const queryDb = db as ResilienceBunSqliteDatabaseLike & {
    query?(sql: string): {
      all(...params: never[]): unknown[];
      run(...params: never[]): { changes: number };
    };
  };

  const runStatement = <T>(
    sql: string,
    params: readonly unknown[],
    expectsRows: boolean,
  ): ResilienceSqlQueryResult<T> => {
    if (typeof queryDb.query === "function") {
      const stmt = queryDb.query(sql);
      if (expectsRows) {
        const rows = Reflect.apply(stmt.all, stmt, params) as T[];
        return { rows, affectedRows: rows.length };
      }
      const res = Reflect.apply(stmt.run, stmt, params) as { changes: number };
      return { rows: [], affectedRows: res.changes, changes: res.changes };
    }
    const stmt = db.prepare(sql);
    try {
      if (expectsRows) {
        const rows = Reflect.apply(stmt.all, stmt, params) as T[];
        return { rows, affectedRows: rows.length };
      }
      const res = Reflect.apply(stmt.run, stmt, params) as { changes: number };
      return { rows: [], affectedRows: res.changes, changes: res.changes };
    } finally {
      stmt.finalize?.();
    }
  };

  return {
    query<T = Record<string, unknown>>(
      sql: string,
      params: readonly unknown[] = [],
    ): ResilienceSqlQueryResult<T> {
      const trimmed = sql.trimStart().toUpperCase();
      const expectsRows =
        trimmed.startsWith("SELECT") ||
        trimmed.startsWith("PRAGMA") ||
        /\bRETURNING\b/i.test(sql);
      return runStatement<T>(sql, params, expectsRows);
    },
    execute(
      sql: string,
      params: readonly unknown[] = [],
    ): ResilienceSqlQueryResult {
      if (params.length === 0) {
        const trimmed = sql.trimStart().toUpperCase();
        if (
          trimmed.startsWith("CREATE ") ||
          trimmed.startsWith("DROP ") ||
          trimmed.startsWith("ALTER ")
        ) {
          db.exec(sql);
          return { rows: [], affectedRows: 0 };
        }
      }
      return runStatement(sql, params, false);
    },
  };
}

export function normalizeSqlQueryResult<T>(
  raw: ResilienceSqlQueryResult<T> | readonly T[] | void,
): NormalizedSqlQueryResult<T> {
  if (!raw) {
    return { rows: [], affectedRows: 0 };
  }
  if (Array.isArray(raw)) {
    const meta = raw as readonly T[] & {
      affectedRows?: number | null;
      count?: number | null;
    };
    const affected =
      [meta.affectedRows, meta.count].find(isNumber) ?? raw.length;
    return { rows: [...raw] as T[], affectedRows: affected };
  }
  const obj = raw as ResilienceSqlQueryResult<T>;
  const rows = Array.isArray(obj.rows) ? ([...obj.rows] as T[]) : [];
  const affected =
    [obj.affectedRows, obj.rowCount, obj.changes, obj.count].find(isNumber) ??
    rows.length;
  return { rows, affectedRows: affected };
}

/**
 * Shared SQL execution & placeholder adapter for `SqlIdempotencyStore` and `SqlLockStore`.
 */
export class ResilienceSqlRunner {
  private readonly queryExecutor?: ResilienceSqlQueryExecutor;
  private readonly bunSql?: ResilienceBunSqlClientLike;
  readonly dialect: ResilienceSqlDialect;

  constructor(
    executor: ResilienceSqlExecutorLike,
    config: {
      readonly storeName: string;
      readonly executorTypeName: string;
      readonly dialect?: ResilienceSqlDialect;
    },
  ) {
    if (isBunSqlClient(executor)) {
      this.bunSql = executor;
    } else if (isBunSqliteDatabase(executor)) {
      this.queryExecutor = createBunSqliteResilienceExecutor(executor);
    } else if (
      executor !== null &&
      typeof executor === "object" &&
      typeof (executor as ResilienceSqlQueryExecutor).query === "function"
    ) {
      this.queryExecutor = executor as ResilienceSqlQueryExecutor;
    } else {
      throw new TypeError(
        `${config.storeName}: expected a ${config.executorTypeName} (Bun.SQL, bun:sqlite Database, or executor providing query(sql, params)).`,
      );
    }
    this.dialect = config.dialect ?? "postgres";
  }

  p(index: number): string {
    return this.dialect === "postgres" ? `$${index}` : "?";
  }

  async runQuery<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<NormalizedSqlQueryResult<T>> {
    const normalizedParams = params.map((v) => (v === undefined ? null : v));
    if (this.bunSql) {
      const res =
        normalizedParams.length > 0
          ? await this.bunSql.unsafe<T>(sql, normalizedParams)
          : await this.bunSql.unsafe<T>(sql);
      return normalizeSqlQueryResult<T>(res);
    }
    const res = await this.queryExecutor!.query<T>(sql, normalizedParams);
    return normalizeSqlQueryResult<T>(res);
  }

  async runWrite(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<NormalizedSqlQueryResult<Record<string, unknown>>> {
    const normalizedParams = params.map((v) => (v === undefined ? null : v));
    if (!this.bunSql && typeof this.queryExecutor?.execute === "function") {
      const res = await this.queryExecutor.execute(sql, normalizedParams);
      return normalizeSqlQueryResult(res);
    }
    return this.runQuery(sql, normalizedParams);
  }
}
