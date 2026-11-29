import {
  createKyselyExecutor,
  type KyselyBaseLike,
} from "../../shared/sql-executors";
import type { SqlExecutor } from "../interfaces/mysql-executor.interface";
import { checkPlaceholders } from "./mysql-client.util";

/** The part of a Kysely instance (or of a `Transaction`) the executor uses. */
export interface KyselyMySqlLike extends KyselyBaseLike {
  withoutPlugins(): KyselyMySqlLike;
}

const OTHER_ADAPTERS = new Map<string, string>([
  ["PostgresAdapter", "PostgreSQL"],
  ["SqliteAdapter", "SQLite"],
  ["MssqlAdapter", "SQL Server"],
]);

/**
 * A `SqlExecutor` on a Kysely instance with a MySQL dialect (`MysqlDialect` on a mysql2 pool).
 */
export function fromKysely(db: KyselyMySqlLike): SqlExecutor {
  return createKyselyExecutor(db, {
    dialect: "mysql",
    dialectName: "MySQL",
    otherAdapters: OTHER_ADAPTERS,
    beforeSend: checkPlaceholders,
  });
}
