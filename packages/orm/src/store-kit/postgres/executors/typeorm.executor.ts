import type { SqlExecutor } from "../../interfaces/sql-executor.interface";
import {
  createTypeOrmExecutor,
  type TypeOrmDataSourceBaseLike,
  type TypeOrmEntityManagerBaseLike,
  type TypeOrmQueryRunnerBaseLike,
} from "../../shared/sql-executors";
import { runTransactionWork } from "./transaction-work";

/** The part of a TypeORM `QueryRunner` the executor uses. */
export interface TypeOrmQueryRunnerLike extends TypeOrmQueryRunnerBaseLike {}

/** The part of a TypeORM `DataSource` the executor uses. */
export interface TypeOrmDataSourceLike extends TypeOrmDataSourceBaseLike {
  createQueryRunner(): TypeOrmQueryRunnerLike;
}

/** The part of a TypeORM `EntityManager` the executor uses. */
export interface TypeOrmEntityManagerLike
  extends TypeOrmEntityManagerBaseLike<TypeOrmDataSourceLike> {
  readonly queryRunner?: TypeOrmQueryRunnerLike;
}

/**
 * A `SqlExecutor` on a TypeORM `DataSource` for PostgreSQL (or its `manager`).
 */
export function fromTypeOrm(
  dataSource: TypeOrmDataSourceLike | TypeOrmEntityManagerLike,
): SqlExecutor<"postgres"> {
  return createTypeOrmExecutor<"postgres", TypeOrmDataSourceLike>(dataSource, {
    dialect: "postgres",
    allowedTypes: ["postgres"],
    expectedTypesLabel: "'postgres'",
    dialectLabel: "PostgreSQL",
    runWork: runTransactionWork,
  });
}
