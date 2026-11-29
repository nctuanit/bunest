import type { SqlExecutor as MySqlExecutor } from "@bunest/orm/mysql";
import type { SqlExecutor as PgExecutor } from "@bunest/orm/postgres";

export interface RecordedSqlCall {
  readonly sql: string;
  readonly params: readonly unknown[];
}

export interface MockPgExecutorOptions {
  readonly version?: number;
  readonly latestVersion?: number;
  readonly handler?: (
    sql: string,
    params: readonly unknown[],
  ) => unknown[] | undefined;
}

export interface MockMySqlExecutorOptions {
  readonly version?: number;
  readonly latestVersion?: number;
  readonly sqlMode?: string;
  readonly database?: string;
  readonly queryHandler?: (
    sql: string,
    params: readonly unknown[],
  ) => unknown[] | undefined;
  readonly execHandler?: (
    sql: string,
    params: readonly unknown[],
  ) => number | undefined;
}

function notATransactionError(): TypeError {
  const err = new TypeError("expected a transaction handle");
  (err as unknown as Record<string, unknown>).code =
    "ERR_SQL_NOT_A_TRANSACTION";
  return err;
}

export function createMockPgExecutor(options: MockPgExecutorOptions = {}) {
  const queries: RecordedSqlCall[] = [];
  const latestVersion = options.latestVersion ?? 1;
  let version = options.version ?? latestVersion;

  const run = async <Row = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<Row[]> => {
    queries.push({ sql, params });
    if (sql.includes("default_transaction_isolation")) {
      return [{ isolation: "read committed" }] as unknown as Row[];
    }
    if (sql.includes("pg_catalog.pg_class")) {
      return [{ exists: version > 0 ? "true" : "false" }] as unknown as Row[];
    }
    if (sql.includes("pg_catalog.pg_namespace")) {
      return [{ exists: version > 0 ? "true" : "false" }] as unknown as Row[];
    }
    if (sql.includes("coalesce(max(version)")) {
      return [{ version: String(version) }] as unknown as Row[];
    }
    if (sql.includes("pg_advisory_xact_lock")) {
      return [] as Row[];
    }
    if (sql.includes("INSERT INTO") && sql.includes(".migrations")) {
      version = latestVersion;
      return [] as Row[];
    }
    const handled = options.handler?.(sql, params);
    return (handled ?? []) as Row[];
  };

  const execute = async (sql: string, params: readonly unknown[] = []) => {
    await run(sql, params);
    return { affectedRows: 1 };
  };

  const txObj = {
    query: run,
    execute,
    native: {},
  };

  const executor: PgExecutor<"postgres"> = {
    dialect: "postgres",
    query: run,
    execute,
    transaction: async (fn) => fn(txObj),
    wrapTransaction: (tx: unknown) => {
      if (tx === "NOT_A_TX") {
        throw notATransactionError();
      }
      return txObj;
    },
  };

  return {
    executor,
    queries,
    calls: queries,
    setMigrated: (migrated: boolean) => {
      version = migrated ? latestVersion : 0;
    },
  };
}

export function createMockMySqlExecutor(
  options: MockMySqlExecutorOptions = {},
) {
  const queries: RecordedSqlCall[] = [];
  const latestVersion = options.latestVersion ?? 1;
  const sqlMode = options.sqlMode ?? "STRICT_TRANS_TABLES,NO_ZERO_DATE";
  const database = options.database ?? "app";
  let version = options.version ?? latestVersion;

  const query = async <Row = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<Row[]> => {
    queries.push({ sql, params });
    if (sql.includes("SELECT VERSION()")) {
      return [{ version: "8.4.0" }] as unknown as Row[];
    }
    if (sql.includes("@@session.sql_mode")) {
      return [
        {
          sql_mode: sqlMode,
          current_database: database,
        },
      ] as unknown as Row[];
    }
    if (sql.includes("information_schema.TABLES")) {
      return [{ found: version > 0 ? "1" : "0" }] as unknown as Row[];
    }
    if (sql.includes("MAX(version)")) {
      return [{ version: String(version) }] as unknown as Row[];
    }
    if (sql.includes("GET_LOCK")) {
      return [{ taken: "1", holder: null }] as unknown as Row[];
    }
    if (sql.includes("@@session.lock_wait_timeout")) {
      return [{ wait: "50" }] as unknown as Row[];
    }
    if (sql.includes("SELECT CAST(started AS CHAR)")) {
      return [{ started: "0", applied: "0" }] as unknown as Row[];
    }
    if (sql.includes("applied_at = UNIX_TIMESTAMP()")) {
      version = latestVersion;
      return [] as Row[];
    }
    const handled = options.queryHandler?.(sql, params);
    return (handled ?? []) as Row[];
  };

  const execute = async (
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<{ affectedRows: number }> => {
    queries.push({ sql, params });
    const affectedRows = options.execHandler?.(sql, params) ?? 1;
    return { affectedRows };
  };

  const txObj = {
    query,
    execute,
    native: {},
  };

  const executor: MySqlExecutor<"mysql"> = {
    dialect: "mysql",
    query,
    execute,
    transaction: async (fn) => fn(txObj),
    wrapTransaction: (tx: unknown) => {
      if (tx === "NOT_A_TX") {
        throw notATransactionError();
      }
      return txObj;
    },
  };

  return {
    executor,
    queries,
    calls: queries,
    setMigrated: (migrated: boolean) => {
      version = migrated ? latestVersion : 0;
    },
  };
}
