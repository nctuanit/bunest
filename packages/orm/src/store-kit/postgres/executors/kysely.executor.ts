import type { SqlExecutor } from "../../interfaces/sql-executor.interface";
import {
  createKyselyExecutor,
  type KyselyBaseLike,
} from "../../shared/sql-executors";
import { runTransactionWork } from "./transaction-work";

/** The part of a Kysely instance (or of a `Transaction`) the executor uses. */
export interface KyselyLike extends KyselyBaseLike {
  withoutPlugins(): KyselyLike;
}

const OTHER_ADAPTERS = new Map<string, string>([
  ["MysqlAdapter", "MySQL"],
  ["SqliteAdapter", "SQLite"],
  ["MssqlAdapter", "SQL Server"],
]);

/**
 * A `SqlExecutor` on a Kysely instance with a PostgreSQL dialect.
 */
export function fromKysely(db: KyselyLike): SqlExecutor<"postgres"> {
  return createKyselyExecutor(db, {
    dialect: "postgres",
    dialectName: "PostgreSQL",
    otherAdapters: OTHER_ADAPTERS,
    runWork: runTransactionWork,
  });
}
