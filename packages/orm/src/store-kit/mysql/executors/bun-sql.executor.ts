import {
  type BunSqlBaseLike,
  type BunSqlServiceBaseLike,
  type BunSqlTransactionBaseLike,
  createBunSqlExecutor,
} from "../../shared/sql-executors";
import { isolationSql } from "../../utils/executor.util";
import type { SqlExecutor } from "../interfaces/mysql-executor.interface";
import { checkPlaceholders } from "./mysql-client.util";

/** The part of a `Bun.SQL` transaction (`TransactionSQL`) the executor uses. */
export interface BunSqlMySqlTransactionLike extends BunSqlTransactionBaseLike {}

/** The part of a reserved `Bun.SQL` connection (`ReservedSQL`) the executor uses. */
export interface BunSqlMySqlReservedLike extends BunSqlMySqlTransactionLike {
  release(): void;
}

/** The part of a `Bun.SQL` client (or `@bunest/orm` `BunSqlOrmDriver`) the executor uses. */
export interface BunSqlMySqlLike extends BunSqlBaseLike {
  reserve?(): Promise<BunSqlMySqlReservedLike>;
}

/** Structural wrapper holding a native `Bun.SQL` client on `.raw`. */
export interface BunSqlMySqlServiceLike
  extends BunSqlServiceBaseLike<BunSqlMySqlLike> {}

function isBunSqlMySqlTransaction(
  value: unknown,
): value is BunSqlMySqlTransactionLike {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { unsafe?: unknown }).unsafe === "function" &&
    (typeof (value as { savepoint?: unknown }).savepoint === "function" ||
      typeof (value as { release?: unknown }).release === "function") &&
    typeof (value as { begin?: unknown }).begin !== "function"
  );
}

/**
 * A Bun-native `SqlExecutor` on `Bun.SQL` (or an `@bunest/orm` `BunSqlOrmDriver` wrapper) connected to MySQL or MariaDB.
 * Zero external driver dependencies.
 */
export function fromBunSql(
  client: BunSqlMySqlLike | BunSqlMySqlServiceLike,
): SqlExecutor {
  return createBunSqlExecutor<
    "mysql",
    BunSqlMySqlLike,
    BunSqlMySqlTransactionLike
  >(client, {
    dialect: "mysql",
    allowedAdapters: ["mysql", "mariadb"],
    dialectLabel: "MySQL or MariaDB",
    isTransaction: isBunSqlMySqlTransaction,
    beforeSend: checkPlaceholders,
    extractAffectedRows(result) {
      if (typeof result?.affectedRows === "number") {
        return result.affectedRows;
      }
      if (typeof result?.count === "number") {
        return result.count;
      }
      return 0;
    },
    async runTransaction(sql, work, options, makeTransaction) {
      if (!options.isolationLevel) {
        return sql.begin((tx: BunSqlMySqlTransactionLike) =>
          work(makeTransaction(tx, tx)),
        );
      }
      const isolation = isolationSql(options.isolationLevel);
      if (typeof sql.reserve === "function") {
        const reserved = await sql.reserve();
        try {
          await reserved.unsafe(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
          await reserved.unsafe("START TRANSACTION");
          let result;
          try {
            result = await work(makeTransaction(reserved, reserved));
          } catch (error) {
            await Promise.resolve(reserved.unsafe("ROLLBACK")).catch(
              () => undefined,
            );
            throw error;
          }
          await reserved.unsafe("COMMIT");
          return result;
        } finally {
          reserved.release();
        }
      }
      return sql.begin(isolation, (tx: BunSqlMySqlTransactionLike) =>
        work(makeTransaction(tx, tx)),
      );
    },
  });
}
