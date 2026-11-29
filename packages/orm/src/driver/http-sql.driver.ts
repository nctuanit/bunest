import { QueryFailedError } from "../errors";
import type {
  OrmDialect,
  OrmQueryExecutor,
  OrmQueryLogEvent,
  OrmQueryResult,
} from "../types";
import {
  emitQueryTelemetry,
  shouldTrackQuery,
  type OrmDriver,
} from "./driver.interface";

export interface HttpSqlOrmDriverOptions {
  /**
   * SQL-over-HTTP endpoint URL (e.g. `https://<project>.neon.tech/sql`) OR a
   * Neon Postgres connection string (`postgres://user:pass@ep-xxx.aws.neon.tech/db`)
   * from which the Neon HTTP `/sql` endpoint is derived automatically.
   */
  readonly url: string | URL;
  /**
   * Optional explicit Postgres connection string passed in `Neon-Connection-String`
   * header when `url` is an explicit HTTP endpoint.
   */
  readonly connectionString?: string;
  /**
   * Wire protocol flavor:
   * - `"neon"` (default): Neon Serverless SQL-over-HTTP (`{ query, params }` -> `{ rows, rowCount }`).
   * - `"generic"`: Generic JSON SQL gateway (`{ sql, params }` -> `{ rows, affectedRows }`).
   * @default "neon"
   */
  readonly format?: "neon" | "generic";
  /** SQL dialect (`"postgres"` default, or `"mysql"`). */
  readonly dialect?: "postgres" | "mysql";
  readonly authToken?: string;
  readonly headers?: Record<string, string>;
  readonly fetchImpl?: typeof fetch;
  readonly logging?: boolean | ((event: OrmQueryLogEvent) => void);
  readonly dataSourceName?: string;
}

interface HttpSqlResponsePayload<T> {
  readonly rows?: T[];
  readonly rowCount?: number | null;
  readonly affectedRows?: number | null;
  readonly lastInsertRowid?: number | string | null;
  readonly results?: Array<HttpSqlResponsePayload<T>>;
  readonly message?: string;
  readonly error?: string;
}

function resolveHttpSqlEndpoint(options: HttpSqlOrmDriverOptions): {
  readonly endpoint: string;
  readonly connectionString?: string;
} {
  const raw = String(options.url).trim();
  if (raw.startsWith("postgres://") || raw.startsWith("postgresql://")) {
    const parsed = new URL(raw);
    return {
      endpoint: `https://${parsed.hostname}/sql`,
      connectionString: options.connectionString ?? raw,
    };
  }
  return {
    endpoint: raw,
    connectionString: options.connectionString,
  };
}

/**
 * Zero-dependency SQL-over-HTTP ORM driver (Neon Serverless HTTP & generic JSON
 * SQL gateways) powered natively by Web `fetch()` — ideal for Cloudflare Workers,
 * Vercel Edge/Functions, Deno Deploy, and AWS Lambda without TCP connection pools (ADR-021).
 */
export class HttpSqlOrmDriver implements OrmDriver {
  readonly dialect: OrmDialect;
  readonly driverKind = "http-sql";
  readonly dataSourceName?: string;

  private readonly options: HttpSqlOrmDriverOptions;
  private readonly endpoint: string;
  private readonly connectionString?: string;
  private readonly format: "neon" | "generic";
  private readonly fetchImpl: typeof fetch;
  private connected = false;
  private inTx = false;

  constructor(options: HttpSqlOrmDriverOptions) {
    this.options = options;
    this.dialect = options.dialect ?? "postgres";
    this.dataSourceName = options.dataSourceName;
    this.format = options.format ?? "neon";
    this.fetchImpl = options.fetchImpl ?? fetch;
    const resolved = resolveHttpSqlEndpoint(options);
    this.endpoint = resolved.endpoint;
    this.connectionString = resolved.connectionString;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<void> {
    if (!this.endpoint) {
      throw new Error("HttpSqlOrmDriver requires a valid `url`.");
    }
    this.connected = true;
  }

  async close(): Promise<void> {
    this.connected = false;
  }

  async ping(): Promise<boolean> {
    const res = await this.query<{ ok: number }>("SELECT 1 AS ok");
    return Number(res.rows[0]?.ok) === 1;
  }

  isInTransaction(): boolean {
    return this.inTx;
  }

  private normalizeParams(params: readonly unknown[]): unknown[] {
    return params.map((p) => {
      if (p === undefined) return null;
      if (p instanceof Date) return p.toISOString();
      if (typeof p === "bigint") return p.toString();
      return p;
    });
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      ...(this.options.headers ?? {}),
    };
    if (this.connectionString && !headers["Neon-Connection-String"]) {
      headers["Neon-Connection-String"] = this.connectionString;
    }
    if (this.options.authToken && !headers.authorization && !headers.Authorization) {
      headers.Authorization = `Bearer ${this.options.authToken}`;
    }
    return headers;
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<OrmQueryResult<T>> {
    const track = shouldTrackQuery(this.options.logging);
    const start = track ? performance.now() : 0;
    const normalizedParams = this.normalizeParams(params);
    let result: OrmQueryResult<T>;
    try {
      const bodyPayload =
        this.format === "neon"
          ? { query: sql, params: normalizedParams }
          : { sql, params: normalizedParams };
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(bodyPayload),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => response.statusText);
        throw new Error(`HTTP SQL ${response.status}: ${text}`);
      }

      const data = (await response.json()) as HttpSqlResponsePayload<T>;
      if (data.error) {
        throw new Error(data.error);
      }
      const rows = Array.isArray(data.rows) ? data.rows : [];
      const affectedRows =
        data.rowCount ?? data.affectedRows ?? rows.length;
      result = {
        rows,
        affectedRows: Number(affectedRows ?? 0),
        lastInsertRowid: data.lastInsertRowid ?? null,
      };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (track) {
        emitQueryTelemetry(
          this.options.logging,
          this.dialect,
          sql,
          params,
          start,
          undefined,
          error,
          this.dataSourceName,
        );
      }
      throw new QueryFailedError(error.message, sql, params, error);
    }

    if (track) {
      emitQueryTelemetry(
        this.options.logging,
        this.dialect,
        sql,
        params,
        start,
        result.rows.length > 0 ? result.rows.length : result.affectedRows,
        undefined,
        this.dataSourceName,
      );
    }
    return result;
  }

  async execute(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<OrmQueryResult> {
    return this.query(sql, params);
  }

  async transaction<T>(
    run: (executor: OrmQueryExecutor) => Promise<T> | T,
  ): Promise<T> {
    const prev = this.inTx;
    this.inTx = true;
    try {
      return await run(this);
    } finally {
      this.inTx = prev;
    }
  }
}
