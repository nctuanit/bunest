import type { SqlExecutor } from "../../interfaces/sql-executor.interface";
import {
  type BunSqlBaseLike,
  type BunSqlServiceBaseLike,
  type BunSqlTransactionBaseLike,
  createBunSqlExecutor,
} from "../../shared/sql-executors";
import { isolationSql } from "../../utils/executor.util";
import { runTransactionWork } from "./transaction-work";

/** The part of a `Bun.SQL` transaction (`TransactionSQL`) the executor uses. */
export interface BunSqlTransactionLike extends BunSqlTransactionBaseLike {}

/** The part of a `Bun.SQL` client (or `@bunest/orm` `BunSqlOrmDriver`) the executor uses. */
export interface BunSqlLike extends BunSqlBaseLike {}

/** Structural wrapper holding a native `Bun.SQL` client on `.raw`. */
export interface BunSqlServiceLike extends BunSqlServiceBaseLike<BunSqlLike> {}

function isBunSqlPostgresTransaction(
  value: unknown,
): value is BunSqlTransactionLike {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { unsafe?: unknown }).unsafe === "function" &&
    typeof (value as { savepoint?: unknown }).savepoint === "function" &&
    typeof (value as { begin?: unknown }).begin !== "function"
  );
}

/**
 * A Bun-native `SqlExecutor<'postgres'>` on `Bun.SQL` (or an `@bunest/orm` `BunSqlOrmDriver` wrapper) connected to PostgreSQL.
 * Zero external driver dependencies.
 */
export function fromBunSql(
  client: BunSqlLike | BunSqlServiceLike,
): SqlExecutor<"postgres"> {
  return createBunSqlExecutor<"postgres", BunSqlLike, BunSqlTransactionLike>(
    client,
    {
      dialect: "postgres",
      allowedAdapters: ["postgres", "postgresql"],
      dialectLabel: "PostgreSQL",
      isTransaction: isBunSqlPostgresTransaction,
      extractAffectedRows(result) {
        if (typeof result?.count === "number") {
          return result.count;
        }
        if (typeof result?.affectedRows === "number") {
          return result.affectedRows;
        }
        return 0;
      },
      runTransaction(sql, work, options, makeTransaction) {
        const inTransaction = (tx: BunSqlTransactionLike) =>
          runTransactionWork(work, makeTransaction(tx, tx));
        if (!options.isolationLevel) {
          return sql.begin(inTransaction);
        }
        return sql.begin(
          `ISOLATION LEVEL ${isolationSql(options.isolationLevel)}`,
          inTransaction,
        );
      },
    },
  );
}
