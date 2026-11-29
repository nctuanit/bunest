import {
  createBunSqliteResilienceExecutor,
  hashResilienceKey,
  normalizeSqlTtlMs,
  ResilienceSqlRunner,
  resolveResilienceTableName,
  type ResilienceBunSqlClientLike,
  type ResilienceBunSqliteDatabaseLike,
  type ResilienceSqlDialect,
  type ResilienceSqlExecutorLike,
  type ResilienceSqlMigrationOptions,
  type ResilienceSqlQueryExecutor,
  type ResilienceSqlQueryResult,
} from "../../shared/sql-store.util";
import type { IdempotencyStorageRegisterOptions } from "../interfaces/idempotency-storage.interface";
import type {
  IdempotencyAcquireResult,
  IdempotencyStore,
  IdempotencyStoredPayload,
} from "../interfaces/idempotency-store.interface";
import type { IdempotencyStorage } from "../storage/idempotency.storage";

export type SqlIdempotencyDialect = ResilienceSqlDialect;

export interface SqlIdempotencyQueryResult<
  T = Record<string, unknown>,
> extends ResilienceSqlQueryResult<T> {}

/**
 * Structural SQL query executor compatible with `@bunest/orm`, `pg`, `mysql2`,
 * `createBunSqliteIdempotencyExecutor(db)`, and custom executors.
 */
export interface SqlIdempotencyQueryExecutor extends ResilienceSqlQueryExecutor {}

/**
 * Structural subset of Bun's native `Bun.SQL` client (`sql.unsafe(query, params)`).
 */
export interface BunSqlIdempotencyClientLike extends ResilienceBunSqlClientLike {}

/**
 * Structural subset of `bun:sqlite` `Database` accepted directly by
 * `SqlIdempotencyStore` and `createBunSqliteIdempotencyExecutor`.
 */
export interface BunSqliteIdempotencyDatabaseLike extends ResilienceBunSqliteDatabaseLike {}

/**
 * Any SQL executor accepted by `SqlIdempotencyStore`: native `Bun.SQL`, `bun:sqlite`
 * `Database`, `createBunSqliteIdempotencyExecutor(db)`, `@bunest/orm` executors,
 * or `pg`/`mysql2` pools.
 */
export type SqlIdempotencyExecutorLike = ResilienceSqlExecutorLike;

export interface IdempotencyMigrationOptions extends ResilienceSqlMigrationOptions {
  /**
   * Prefix applied to the idempotency table (default `"bunest_"` -> `"bunest_idempotency"`).
   * Must match `/^[a-zA-Z_][a-zA-Z0-9_]*$/` or be empty `""`.
   * Ignored when `tableName` is explicitly provided.
   * @default "bunest_"
   */
  readonly tablePrefix?: string;
  /**
   * Explicit idempotency table name overriding `tablePrefix`.
   * Must match `/^[a-zA-Z_][a-zA-Z0-9_]*$/`.
   */
  readonly tableName?: string;
}

export interface SqlIdempotencyStoreOptions extends IdempotencyMigrationOptions {
  /**
   * SQL dialect controlling parameter placeholders (`$1` for postgres, `?` for sqlite/mysql)
   * and upsert/returning syntax.
   * @default "postgres"
   */
  readonly dialect?: SqlIdempotencyDialect;
  /**
   * Optional clock returning epoch milliseconds (defaults to `Date.now`).
   */
  readonly now?: () => number;
}

const STORE_NAME = "SqlIdempotencyStore";
const MAX_ACQUIRE_ATTEMPTS = 8;

/**
 * Adapts a `bun:sqlite` `Database` instance into a `SqlIdempotencyQueryExecutor`
 * with zero external dependencies.
 */
export function createBunSqliteIdempotencyExecutor(
  db: BunSqliteIdempotencyDatabaseLike,
): SqlIdempotencyQueryExecutor {
  return createBunSqliteResilienceExecutor(db);
}

/**
 * Returns the individual `CREATE TABLE IF NOT EXISTS` (and index) DDL statements
 * for `SqlIdempotencyStore` tailored to `"postgres"`, `"mysql"`, or `"sqlite"`.
 */
export function getIdempotencyMigrationStatements(
  dialect: SqlIdempotencyDialect = "postgres",
  options: IdempotencyMigrationOptions = {},
): string[] {
  const table = resolveResilienceTableName(STORE_NAME, "idempotency", options);

  if (dialect === "mysql") {
    return [
      `CREATE TABLE IF NOT EXISTS ${table} (
  key_hash CHAR(64) PRIMARY KEY,
  record_key LONGTEXT NOT NULL,
  state VARCHAR(16) NOT NULL,
  owner VARCHAR(255) NULL,
  fingerprint TEXT NOT NULL,
  response_json LONGTEXT NULL,
  expires_at BIGINT NOT NULL,
  renew_count BIGINT NOT NULL DEFAULT 0,
  INDEX idx_${table}_expires_at (expires_at)
);`,
    ];
  }

  const intType = dialect === "sqlite" ? "INTEGER" : "BIGINT";
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (
  key_hash TEXT PRIMARY KEY,
  record_key TEXT NOT NULL,
  state TEXT NOT NULL,
  owner TEXT,
  fingerprint TEXT NOT NULL,
  response_json TEXT,
  expires_at ${intType} NOT NULL,
  renew_count ${intType} NOT NULL DEFAULT 0
);`,
    `CREATE INDEX IF NOT EXISTS idx_${table}_expires_at ON ${table} (expires_at);`,
  ];
}

/**
 * Returns ready-to-run DDL for `SqlIdempotencyStore` tailored to `"postgres"`,
 * `"mysql"`, or `"sqlite"`.
 */
export function getIdempotencyMigrationSql(
  dialect: SqlIdempotencyDialect = "postgres",
  options: IdempotencyMigrationOptions = {},
): string {
  return getIdempotencyMigrationStatements(dialect, options).join("\n\n");
}

interface IdempotencyRow {
  state: string;
  fingerprint: string;
  response_json: string | null;
}

/**
 * Production distributed `IdempotencyStore` backed by SQL (`postgres`, `mysql`,
 * or `sqlite` via `Bun.SQL`, `bun:sqlite`, `@bunest/orm`, `pg`, or `mysql2`).
 *
 * Uses strictly parameterized atomic conditional insert/update statements for
 * lock acquisition, compare-and-set completion (`complete`), owner-checked
 * heartbeat (`extend`), and owner-checked cleanup (`release`).
 */
export class SqlIdempotencyStore implements IdempotencyStore {
  private readonly sql: ResilienceSqlRunner;
  private readonly table: string;
  private readonly now: () => number;

  constructor(
    executor: SqlIdempotencyExecutorLike,
    options: SqlIdempotencyStoreOptions = {},
  ) {
    this.sql = new ResilienceSqlRunner(executor, {
      storeName: STORE_NAME,
      executorTypeName: "SqlIdempotencyExecutorLike",
      dialect: options.dialect,
    });
    this.table = resolveResilienceTableName(STORE_NAME, "idempotency", options);
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Executes the `CREATE TABLE IF NOT EXISTS` and index statements for this store's
   * dialect and table name.
   */
  async migrate(): Promise<void> {
    const statements = getIdempotencyMigrationStatements(this.sql.dialect, {
      tableName: this.table,
    });
    for (const stmt of statements) {
      await this.sql.runWrite(stmt, []);
    }
  }

  /**
   * Convenience helper registering this store into `IdempotencyStorage`.
   */
  registerInto(
    storage: IdempotencyStorage,
    options?: IdempotencyStorageRegisterOptions,
  ): void {
    storage.registerSource(this, options);
  }

  async acquire(
    key: string,
    owner: string,
    fingerprint: string,
    lockTtl: number,
  ): Promise<IdempotencyAcquireResult> {
    const ttlMs = normalizeSqlTtlMs(STORE_NAME, lockTtl, "acquire");
    const keyHash = hashResilienceKey(key);

    for (let attempt = 0; attempt < MAX_ACQUIRE_ATTEMPTS; attempt++) {
      const now = this.now();
      const expiresAt = now + ttlMs;

      const acquired = await this.tryClaimKey(
        keyHash,
        key,
        owner,
        fingerprint,
        now,
        expiresAt,
      );
      if (acquired) {
        return { state: "acquired" };
      }

      const { rows } = await this.sql.runQuery<IdempotencyRow>(
        `SELECT state, fingerprint, response_json FROM ${this.table} ` +
          `WHERE key_hash = ${this.sql.p(1)} AND expires_at > ${this.sql.p(2)}`,
        [keyHash, now],
      );
      const row = rows[0];
      if (!row) {
        // The competing record expired or was released between claim and read; retry.
        continue;
      }

      if (row.state === "completed") {
        if (row.response_json === null || row.response_json === undefined) {
          throw new Error(
            `SqlIdempotencyStore.acquire(): completed record for key "${key}" is missing response_json.`,
          );
        }
        return {
          state: "completed",
          fingerprint: row.fingerprint,
          response: JSON.parse(row.response_json) as IdempotencyStoredPayload,
        };
      }

      return {
        state: "in-flight",
        fingerprint: row.fingerprint,
      };
    }

    throw new Error(
      `SqlIdempotencyStore.acquire(): could not settle contention for key "${key}" after ${MAX_ACQUIRE_ATTEMPTS} attempts.`,
    );
  }

  async complete(
    key: string,
    owner: string,
    response: IdempotencyStoredPayload,
    ttl: number,
  ): Promise<boolean> {
    const ttlMs = normalizeSqlTtlMs(STORE_NAME, ttl, "complete");
    const now = this.now();
    const expiresAt = now + ttlMs;
    const keyHash = hashResilienceKey(key);
    const serialized = JSON.stringify(response);

    const res = await this.sql.runWrite(
      `UPDATE ${this.table} ` +
        `SET state = 'completed', owner = NULL, response_json = ${this.sql.p(1)}, expires_at = ${this.sql.p(2)} ` +
        `WHERE key_hash = ${this.sql.p(3)} AND state = 'in-flight' AND owner = ${this.sql.p(4)} AND expires_at > ${this.sql.p(5)}`,
      [serialized, expiresAt, keyHash, owner, now],
    );
    return res.affectedRows > 0;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const now = this.now();
    const keyHash = hashResilienceKey(key);

    const res = await this.sql.runWrite(
      `DELETE FROM ${this.table} ` +
        `WHERE key_hash = ${this.sql.p(1)} AND state = 'in-flight' AND owner = ${this.sql.p(2)} AND expires_at > ${this.sql.p(3)}`,
      [keyHash, owner, now],
    );
    return res.affectedRows > 0;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const ttlMs = normalizeSqlTtlMs(STORE_NAME, lockTtl, "extend");
    const now = this.now();
    const expiresAt = now + ttlMs;
    const keyHash = hashResilienceKey(key);

    const res = await this.sql.runWrite(
      `UPDATE ${this.table} ` +
        `SET expires_at = ${this.sql.p(1)}, renew_count = renew_count + 1 ` +
        `WHERE key_hash = ${this.sql.p(2)} AND state = 'in-flight' AND owner = ${this.sql.p(3)} AND expires_at > ${this.sql.p(4)}`,
      [expiresAt, keyHash, owner, now],
    );
    return res.affectedRows > 0;
  }

  /**
   * Deletes expired idempotency locks and completed records (`expires_at <= now`).
   * Returns the number of rows deleted.
   */
  async pruneExpired(): Promise<number> {
    const res = await this.sql.runWrite(
      `DELETE FROM ${this.table} WHERE expires_at <= ${this.sql.p(1)}`,
      [this.now()],
    );
    return res.affectedRows;
  }

  private async tryClaimKey(
    keyHash: string,
    key: string,
    owner: string,
    fingerprint: string,
    now: number,
    expiresAt: number,
  ): Promise<boolean> {
    if (this.sql.dialect === "mysql") {
      const inserted = await this.sql.runWrite(
        `INSERT IGNORE INTO ${this.table} ` +
          `(key_hash, record_key, state, owner, fingerprint, response_json, expires_at, renew_count) ` +
          `VALUES (?, ?, 'in-flight', ?, ?, NULL, ?, 0)`,
        [keyHash, key, owner, fingerprint, expiresAt],
      );
      if (inserted.affectedRows > 0) {
        return true;
      }
      const updated = await this.sql.runWrite(
        `UPDATE ${this.table} ` +
          `SET state = 'in-flight', owner = ?, fingerprint = ?, response_json = NULL, expires_at = ?, renew_count = 0 ` +
          `WHERE key_hash = ? AND expires_at <= ?`,
        [owner, fingerprint, expiresAt, keyHash, now],
      );
      return updated.affectedRows > 0;
    }

    const { rows } = await this.sql.runQuery<{ key_hash: string }>(
      `INSERT INTO ${this.table} ` +
        `(key_hash, record_key, state, owner, fingerprint, response_json, expires_at, renew_count) ` +
        `VALUES (${this.sql.p(1)}, ${this.sql.p(2)}, 'in-flight', ${this.sql.p(3)}, ${this.sql.p(4)}, NULL, ${this.sql.p(5)}, 0) ` +
        `ON CONFLICT (key_hash) DO UPDATE ` +
        `SET state = 'in-flight', ` +
        `owner = EXCLUDED.owner, ` +
        `fingerprint = EXCLUDED.fingerprint, ` +
        `response_json = NULL, ` +
        `expires_at = EXCLUDED.expires_at, ` +
        `renew_count = 0 ` +
        `WHERE ${this.table}.expires_at <= ${this.sql.p(6)} ` +
        `RETURNING key_hash`,
      [keyHash, key, owner, fingerprint, expiresAt, now],
    );
    return rows.length > 0;
  }
}
