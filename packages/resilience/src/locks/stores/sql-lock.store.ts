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
import type {
  LockAcquireResult,
  LockStore,
} from "../interfaces/lock-store.interface";
import type { LocksStorageRegisterOptions } from "../interfaces/locks-storage-register-options.interface";
import type { LocksStorage } from "../storage/locks.storage";

export type SqlLockDialect = ResilienceSqlDialect;

export interface SqlLockQueryResult<
  T = Record<string, unknown>,
> extends ResilienceSqlQueryResult<T> {}

/**
 * Structural SQL query executor compatible with `@bunest/orm`, `pg`, `mysql2`,
 * `createBunSqliteLockExecutor(db)`, and custom executors.
 */
export interface SqlLockQueryExecutor extends ResilienceSqlQueryExecutor {}

/**
 * Structural subset of Bun's native `Bun.SQL` client (`sql.unsafe(query, params)`).
 */
export interface BunSqlLockClientLike extends ResilienceBunSqlClientLike {}

/**
 * Structural subset of `bun:sqlite` `Database` accepted directly by `SqlLockStore`
 * and `createBunSqliteLockExecutor`.
 */
export interface BunSqliteLockDatabaseLike extends ResilienceBunSqliteDatabaseLike {}

/**
 * Any SQL executor accepted by `SqlLockStore`: native `Bun.SQL`, `bun:sqlite` `Database`,
 * `createBunSqliteLockExecutor(db)`, `@bunest/orm` executors, or `pg`/`mysql2` pools.
 */
export type SqlLockExecutorLike = ResilienceSqlExecutorLike;

export interface LocksMigrationOptions extends ResilienceSqlMigrationOptions {
  /**
   * Prefix applied to the locks table (default `"bunest_"` -> `"bunest_locks"`).
   * Must match `/^[a-zA-Z_][a-zA-Z0-9_]*$/` or be empty `""`.
   * Ignored when `tableName` is explicitly provided.
   * @default "bunest_"
   */
  readonly tablePrefix?: string;
  /**
   * Explicit locks table name overriding `tablePrefix`.
   * Must match `/^[a-zA-Z_][a-zA-Z0-9_]*$/`.
   */
  readonly tableName?: string;
}

export interface SqlLockStoreOptions extends LocksMigrationOptions {
  /**
   * SQL dialect controlling parameter placeholders (`$1` for postgres, `?` for sqlite/mysql)
   * and upsert/returning syntax.
   * @default "postgres"
   */
  readonly dialect?: SqlLockDialect;
  /**
   * Optional clock returning epoch milliseconds (defaults to `Date.now`).
   */
  readonly now?: () => number;
  /**
   * Optional `LockClock`-compatible clock object (`{ now(): number }`).
   * Takes precedence over `Date.now` when `now` is not supplied.
   */
  readonly clock?: { now(): number };
}

const STORE_NAME = "SqlLockStore";

/**
 * Adapts a `bun:sqlite` `Database` instance into a `SqlLockQueryExecutor`
 * with zero external dependencies.
 */
export function createBunSqliteLockExecutor(
  db: BunSqliteLockDatabaseLike,
): SqlLockQueryExecutor {
  return createBunSqliteResilienceExecutor(db);
}

/**
 * Returns the individual `CREATE TABLE IF NOT EXISTS` (and index) DDL statements
 * for `SqlLockStore` tailored to `"postgres"`, `"mysql"`, or `"sqlite"`.
 */
export function getLocksMigrationStatements(
  dialect: SqlLockDialect = "postgres",
  options: LocksMigrationOptions = {},
): string[] {
  const table = resolveResilienceTableName(STORE_NAME, "locks", options);

  if (dialect === "mysql") {
    return [
      `CREATE TABLE IF NOT EXISTS ${table} (
  key_hash CHAR(64) PRIMARY KEY,
  lock_key LONGTEXT NOT NULL,
  owner VARCHAR(255) NULL,
  fencing_token BIGINT NOT NULL,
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
  lock_key TEXT NOT NULL,
  owner TEXT,
  fencing_token ${intType} NOT NULL,
  expires_at ${intType} NOT NULL,
  renew_count ${intType} NOT NULL DEFAULT 0
);`,
    `CREATE INDEX IF NOT EXISTS idx_${table}_expires_at ON ${table} (expires_at);`,
  ];
}

/**
 * Returns ready-to-run DDL for `SqlLockStore` tailored to `"postgres"`, `"mysql"`,
 * or `"sqlite"`.
 */
export function getLocksMigrationSql(
  dialect: SqlLockDialect = "postgres",
  options: LocksMigrationOptions = {},
): string {
  return getLocksMigrationStatements(dialect, options).join("\n\n");
}

interface LockTokenRow {
  fencing_token: number | string | bigint;
}

/**
 * Production distributed `LockStore` backed by SQL (`postgres`, `mysql`, or `sqlite`
 * via `Bun.SQL`, `bun:sqlite`, `@bunest/orm`, `pg`, or `mysql2`).
 *
 * Uses strictly parameterized atomic conditional insert/update statements that:
 * - Reclaim released or expired locks while incrementing a per-key monotonic `fencing_token`
 * - Never reset a key's `fencing_token` on release or expiry
 * - Enforce owner-checked renewal and owner-checked release
 * - Keep arbitrary-length, case-sensitive, whitespace- and Unicode-distinct keys isolated via SHA-256 `key_hash`
 */
export class SqlLockStore implements LockStore {
  private readonly sql: ResilienceSqlRunner;
  private readonly table: string;
  private readonly now: () => number;

  constructor(
    executor: SqlLockExecutorLike,
    options: SqlLockStoreOptions = {},
  ) {
    this.sql = new ResilienceSqlRunner(executor, {
      storeName: STORE_NAME,
      executorTypeName: "SqlLockExecutorLike",
      dialect: options.dialect,
    });
    this.table = resolveResilienceTableName(STORE_NAME, "locks", options);
    this.now =
      options.now ??
      (options.clock ? () => options.clock!.now() : () => Date.now());
  }

  /**
   * Executes the `CREATE TABLE IF NOT EXISTS` and index statements for this store's
   * dialect and table name.
   */
  async migrate(): Promise<void> {
    const statements = getLocksMigrationStatements(this.sql.dialect, {
      tableName: this.table,
    });
    for (const stmt of statements) {
      await this.sql.runWrite(stmt, []);
    }
  }

  /**
   * Convenience helper registering this store into `LocksStorage`.
   */
  registerInto(
    storage: LocksStorage,
    options?: LocksStorageRegisterOptions,
  ): void {
    storage.registerSource(this, options);
  }

  async acquire(
    key: string,
    owner: string,
    ttl: number,
  ): Promise<LockAcquireResult> {
    const ttlMs = normalizeSqlTtlMs(STORE_NAME, ttl, "acquire");
    const now = this.now();
    const expiresAt = now + ttlMs;
    const keyHash = hashResilienceKey(key);

    if (this.sql.dialect === "mysql") {
      return this.acquireMysql(keyHash, key, owner, now, expiresAt);
    }

    const { rows } = await this.sql.runQuery<LockTokenRow>(
      `INSERT INTO ${this.table} (key_hash, lock_key, owner, fencing_token, expires_at, renew_count) ` +
        `VALUES (${this.sql.p(1)}, ${this.sql.p(2)}, ${this.sql.p(3)}, 1, ${this.sql.p(4)}, 0) ` +
        `ON CONFLICT (key_hash) DO UPDATE ` +
        `SET owner = EXCLUDED.owner, ` +
        `expires_at = EXCLUDED.expires_at, ` +
        `fencing_token = ${this.table}.fencing_token + 1, ` +
        `renew_count = 0 ` +
        `WHERE ${this.table}.owner IS NULL OR ${this.table}.expires_at <= ${this.sql.p(5)} ` +
        `RETURNING fencing_token`,
      [keyHash, key, owner, expiresAt, now],
    );

    const row = rows[0];
    if (!row) {
      return { acquired: false };
    }
    const fencingToken = Number(row.fencing_token);
    if (!Number.isSafeInteger(fencingToken) || fencingToken < 1) {
      throw new Error(
        `SqlLockStore.acquire(): invalid fencing_token returned from database (${String(row.fencing_token)})`,
      );
    }
    return { acquired: true, fencingToken };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const ttlMs = normalizeSqlTtlMs(STORE_NAME, ttl, "renew");
    const now = this.now();
    const expiresAt = now + ttlMs;
    const keyHash = hashResilienceKey(key);

    const res = await this.sql.runWrite(
      `UPDATE ${this.table} ` +
        `SET expires_at = ${this.sql.p(1)}, renew_count = renew_count + 1 ` +
        `WHERE key_hash = ${this.sql.p(2)} AND owner = ${this.sql.p(3)} AND expires_at > ${this.sql.p(4)}`,
      [expiresAt, keyHash, owner, now],
    );
    return res.affectedRows > 0;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const now = this.now();
    const keyHash = hashResilienceKey(key);

    // Clear ownership while keeping the row so fencing_token remains strictly monotonic.
    const res = await this.sql.runWrite(
      `UPDATE ${this.table} ` +
        `SET owner = NULL, expires_at = 0 ` +
        `WHERE key_hash = ${this.sql.p(1)} AND owner = ${this.sql.p(2)} AND expires_at > ${this.sql.p(3)}`,
      [keyHash, owner, now],
    );
    return res.affectedRows > 0;
  }

  private async acquireMysql(
    keyHash: string,
    key: string,
    owner: string,
    now: number,
    expiresAt: number,
  ): Promise<LockAcquireResult> {
    const inserted = await this.sql.runWrite(
      `INSERT IGNORE INTO ${this.table} (key_hash, lock_key, owner, fencing_token, expires_at, renew_count) ` +
        `VALUES (?, ?, ?, 1, ?, 0)`,
      [keyHash, key, owner, expiresAt],
    );
    if (inserted.affectedRows > 0) {
      return { acquired: true, fencingToken: 1 };
    }

    const updated = await this.sql.runWrite(
      `UPDATE ${this.table} ` +
        `SET owner = ?, expires_at = ?, fencing_token = fencing_token + 1, renew_count = 0 ` +
        `WHERE key_hash = ? AND (owner IS NULL OR expires_at <= ?)`,
      [owner, expiresAt, keyHash, now],
    );
    if (updated.affectedRows === 0) {
      return { acquired: false };
    }

    const { rows } = await this.sql.runQuery<LockTokenRow>(
      `SELECT fencing_token FROM ${this.table} WHERE key_hash = ? AND owner = ?`,
      [keyHash, owner],
    );
    const row = rows[0];
    if (!row) {
      return { acquired: false };
    }
    const fencingToken = Number(row.fencing_token);
    if (!Number.isSafeInteger(fencingToken) || fencingToken < 1) {
      throw new Error(
        `SqlLockStore.acquire(): invalid fencing_token returned from database (${String(row.fencing_token)})`,
      );
    }
    return { acquired: true, fencingToken };
  }
}
