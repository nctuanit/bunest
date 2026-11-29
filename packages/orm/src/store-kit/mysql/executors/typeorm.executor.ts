import {
  createTypeOrmExecutor,
  type TypeOrmDataSourceBaseLike,
  type TypeOrmEntityManagerBaseLike,
  type TypeOrmQueryRunnerBaseLike,
} from "../../shared/sql-executors";
import type { SqlExecutor } from "../interfaces/mysql-executor.interface";
import {
  assertFoundRows,
  checkPlaceholders,
  mysql2Flags,
} from "./mysql-client.util";

/** The part of a TypeORM `QueryRunner` the executor uses. */
export interface TypeOrmMySqlQueryRunnerLike
  extends TypeOrmQueryRunnerBaseLike {}

/** The part of a TypeORM `DataSource` the executor uses. */
export interface TypeOrmMySqlDataSourceLike extends TypeOrmDataSourceBaseLike {
  createQueryRunner(): TypeOrmMySqlQueryRunnerLike;
  readonly options: {
    readonly type: string;
    readonly flags?: unknown;
    readonly extra?: { readonly flags?: unknown };
  };
  readonly driver?: { readonly pool?: unknown };
}

/** The part of a TypeORM `EntityManager` the executor uses. */
export interface TypeOrmMySqlEntityManagerLike
  extends TypeOrmEntityManagerBaseLike<TypeOrmMySqlDataSourceLike> {
  readonly queryRunner?: TypeOrmMySqlQueryRunnerLike;
}

/**
 * A `SqlExecutor` on a TypeORM `DataSource` of type `'mysql'` or `'mariadb'` (or its `manager`).
 */
export function fromTypeOrm(
  dataSource: TypeOrmMySqlDataSourceLike | TypeOrmMySqlEntityManagerLike,
): SqlExecutor {
  return createTypeOrmExecutor<"mysql", TypeOrmMySqlDataSourceLike>(
    dataSource,
    {
      dialect: "mysql",
      allowedTypes: ["mysql", "mariadb"],
      expectedTypesLabel: "'mysql' or 'mariadb'",
      dialectLabel: "MySQL or MariaDB",
      validateDataSource(source) {
        const options = source.options;
        const flags = [options.flags, options.extra?.flags].flatMap((value) => {
          if (Array.isArray(value)) return value;
          return typeof value === "string" ? value.split(",") : [];
        });
        if (
          flags.some(
            (flag) => String(flag).trim().toUpperCase() === "-FOUND_ROWS",
          )
        ) {
          assertFoundRows(0, "fromTypeOrm()");
        }
        assertFoundRows(mysql2Flags(source.driver?.pool), "fromTypeOrm()");
      },
      beforeSend: checkPlaceholders,
    },
  );
}
