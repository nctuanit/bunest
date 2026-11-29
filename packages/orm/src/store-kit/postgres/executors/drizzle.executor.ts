import type { SqlExecutor } from "../../interfaces/sql-executor.interface";
import {
  createDrizzleExecutor,
  type DrizzleBaseLike,
  drizzleEntityKinds,
  getDrizzleSql,
} from "../../shared/sql-executors";
import { describeValue } from "../../utils/executor.util";
import { runTransactionWork } from "./transaction-work";

/** The part of a Drizzle PostgreSQL database (or its `tx`) the executor uses. */
export interface DrizzleDatabaseLike extends DrizzleBaseLike {}

function isDatabase(value: unknown): boolean {
  return drizzleEntityKinds(value).some((kind) => /^Pg\w*Database$/.test(kind));
}

function isTransaction(value: unknown): boolean {
  return drizzleEntityKinds(value).some((kind) =>
    /^Pg\w*Transaction$/.test(kind),
  );
}

/**
 * A `SqlExecutor` on a Drizzle PostgreSQL database, whatever its driver (`drizzle-orm/node-postgres`, `/pglite`,
 * `/postgres-js`...). The transaction object is the `tx` that `db.transaction()` hands its callback.
 */
export function fromDrizzle(db: DrizzleDatabaseLike): SqlExecutor<"postgres"> {
  return createDrizzleExecutor(db, {
    dialect: "postgres",
    isDatabase,
    isTransaction,
    formatInvalidDatabaseError(value) {
      return isTransaction(value)
        ? "fromDrizzle() takes the database drizzle() returns, not a transaction: pass the tx to a store method that takes your transaction ({ transaction: tx })."
        : `fromDrizzle() takes a Drizzle PostgreSQL database (drizzle() of drizzle-orm/node-postgres, /pglite...), got ${describeValue(value)}.`;
    },
    formatInvalidTransactionError(value) {
      return isDatabase(value)
        ? "Pass the tx your db.transaction() callback receives, not the database: a statement on the database runs outside your transaction."
        : `Pass the tx your Drizzle db.transaction() callback receives, got ${describeValue(value)}.`;
    },
    async send(target, text, params) {
      const sql = await getDrizzleSql();
      const chunks: unknown[] = [];
      let last = 0;
      for (const match of text.matchAll(/\$(\d+)/g)) {
        const index = match.index ?? 0;
        chunks.push(
          sql.raw(text.slice(last, index)),
          sql.param(params[Number(match[1]) - 1]),
        );
        last = index + match[0].length;
      }
      chunks.push(sql.raw(text.slice(last)));
      return target.execute(sql.join(chunks));
    },
    extractRows<R extends object>(result: unknown): R[] {
      return (
        Array.isArray(result) ? result : (result as { rows: R[] }).rows
      ) as R[];
    },
    extractAffectedRows(result: unknown): number {
      const r = result as {
        rowCount?: number | null;
        affectedRows?: number | null;
        count?: number | null;
      };
      return r.rowCount ?? r.affectedRows ?? r.count ?? 0;
    },
    runWork: runTransactionWork,
  });
}
