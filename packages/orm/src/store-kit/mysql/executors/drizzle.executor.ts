import {
  createDrizzleExecutor,
  type DrizzleBaseLike,
  drizzleEntityKinds,
  getDrizzleSql,
} from "../../shared/sql-executors";
import { describeValue, isMysql2Client } from "../../utils/executor.util";
import type { SqlExecutor } from "../interfaces/mysql-executor.interface";
import {
  assertFoundRows,
  checkPlaceholders,
  mysql2Flags,
} from "./mysql-client.util";

/** The part of a Drizzle MySQL database (or its `tx`) the executor uses. */
export interface DrizzleMySqlDatabaseLike extends DrizzleBaseLike {
  $client?: unknown;
}

function isDatabase(value: unknown): boolean {
  return drizzleEntityKinds(value).some((kind) =>
    /^MySql\w*Database$/.test(kind),
  );
}

function isTransaction(value: unknown): boolean {
  return drizzleEntityKinds(value).some((kind) =>
    /^MySql\w*Transaction$/.test(kind),
  );
}

function otherDatabase(value: unknown): string | undefined {
  const kinds = drizzleEntityKinds(value);
  if (kinds.some((kind) => /^Pg\w*(Database|Transaction)$/.test(kind))) {
    return "PostgreSQL";
  }
  if (kinds.some((kind) => /SQLite\w*(Database|Transaction)$/.test(kind))) {
    return "SQLite";
  }
  return undefined;
}

/**
 * A `SqlExecutor` on a Drizzle MySQL database (`drizzle-orm/mysql2`).
 */
export function fromDrizzle(db: DrizzleMySqlDatabaseLike): SqlExecutor {
  return createDrizzleExecutor(db, {
    dialect: "mysql",
    isDatabase,
    isTransaction,
    validateDatabase(target) {
      const client = target.$client;
      if (isMysql2Client(client)) {
        assertFoundRows(mysql2Flags(client), "fromDrizzle()");
      }
    },
    formatInvalidDatabaseError(value) {
      const other = otherDatabase(value);
      if (isTransaction(value)) {
        return "fromDrizzle() takes the database drizzle() returns, not a transaction: pass the tx to a store method that takes your transaction ({ transaction: tx }).";
      }
      if (other) {
        const hint =
          other === "PostgreSQL"
            ? ": a PostgreSQL store takes that, through fromDrizzle() from its package's /postgres subpath."
            : ".";
        return `fromDrizzle() takes a Drizzle MySQL database (drizzle() of drizzle-orm/mysql2), not a ${other} one${hint}`;
      }
      return `fromDrizzle() takes a Drizzle MySQL database (drizzle() of drizzle-orm/mysql2), got ${describeValue(value)}.`;
    },
    formatInvalidTransactionError(value) {
      const other = otherDatabase(value);
      if (isDatabase(value)) {
        return "Pass the tx your db.transaction() callback receives, not the database: a statement on the database runs outside your transaction.";
      }
      if (other) {
        return `Pass the tx of a Drizzle MySQL database, not of a ${other} one: the store's statements run on MySQL.`;
      }
      return `Pass the tx your Drizzle db.transaction() callback receives, got ${describeValue(value)}.`;
    },
    async send(target, text, params) {
      checkPlaceholders(text, params);
      const sql = await getDrizzleSql();
      const pieces = text.split("?");
      const chunks: unknown[] = [];
      chunks.push(sql.raw(pieces[0]!));
      for (const [i, piece] of pieces.slice(1).entries()) {
        chunks.push(sql.param(params[i]), sql.raw(piece));
      }
      const [result] = (await target.execute(sql.join(chunks))) as [unknown];
      return result;
    },
    extractRows<R extends object>(result: unknown): R[] {
      return (Array.isArray(result) ? result : []) as R[];
    },
    extractAffectedRows(result: unknown): number {
      return Array.isArray(result)
        ? 0
        : Number(
            (result as { affectedRows?: unknown } | undefined)?.affectedRows ??
              0,
          );
    },
  });
}
