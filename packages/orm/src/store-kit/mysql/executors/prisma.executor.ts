import {
  createPrismaExecutor,
  type PrismaClientBaseLike,
  type PrismaExecutorOptions,
  type PrismaRootClientBaseLike,
} from "../../shared/sql-executors";
import type { SqlExecutor } from "../interfaces/mysql-executor.interface";
import { checkPlaceholders } from "./mysql-client.util";

/** The part of a Prisma client (or of the transaction client `$transaction()` hands its callback) the executor uses. */
export interface PrismaMySqlClientLike extends PrismaClientBaseLike {}

/** The part of a Prisma client the executor uses. */
export interface PrismaMySqlRootClientLike extends PrismaRootClientBaseLike {}

/**
 * A `SqlExecutor` on a Prisma client for MySQL (`$queryRawUnsafe()`, `$executeRawUnsafe()` and interactive transactions).
 */
export function fromPrisma(
  prisma: PrismaMySqlRootClientLike,
  options: PrismaExecutorOptions = {},
): SqlExecutor {
  return createPrismaExecutor(prisma, options, {
    dialect: "mysql",
    beforeSend: checkPlaceholders,
  });
}
