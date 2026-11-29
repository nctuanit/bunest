import type { SqlExecutor } from "../../interfaces/sql-executor.interface";
import {
  createPrismaExecutor,
  type PrismaClientBaseLike,
  type PrismaExecutorOptions,
  type PrismaRootClientBaseLike,
} from "../../shared/sql-executors";
import { runTransactionWork } from "./transaction-work";

export type { PrismaExecutorOptions };

/** The part of a Prisma client (or of the transaction client `$transaction()` hands its callback) the executor uses. */
export interface PrismaClientLike extends PrismaClientBaseLike {}

/** The part of a Prisma client the executor uses. */
export interface PrismaRootClientLike extends PrismaRootClientBaseLike {}

/**
 * A `SqlExecutor` on a Prisma client for PostgreSQL (`$queryRawUnsafe()` and interactive transactions).
 */
export function fromPrisma(
  prisma: PrismaRootClientLike,
  options: PrismaExecutorOptions = {},
): SqlExecutor<"postgres"> {
  return createPrismaExecutor(prisma, options, {
    dialect: "postgres",
    runWork: runTransactionWork,
  });
}
