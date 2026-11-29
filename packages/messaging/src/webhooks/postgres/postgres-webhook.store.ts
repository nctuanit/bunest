import { Logger, type OnModuleInit } from "@bunest/core";
import {
  columns,
  type MigrationSqlOptions,
  quoteSchema,
  type SqlExecutor,
  SqlParams,
  type SqlTransactionOptions,
  type StoreReadiness,
  toInt,
} from "@bunest/orm/postgres";
import type {
  WebhookClaimRequest,
  WebhookClaimedDelivery,
  WebhookDeliveryStore,
  WebhookDeliveryStoreStats,
  WebhookDeliveryUpdate,
} from "../interfaces/webhook-delivery-store.interface";
import type {
  WebhookDelivery,
  WebhookDeliveryAttempt,
  WebhookDeliveryFilter,
  WebhookDeliveryQuery,
} from "../interfaces/webhook-delivery.interface";
import type {
  WebhookEndpointFailure,
  WebhookEndpointPatch,
  WebhookEndpointRecord,
  WebhookEndpointSecret,
  WebhookEndpointStore,
} from "../interfaces/webhook-endpoint-store.interface";
import type { WebhookEndpointQuery } from "../interfaces/webhook-endpoint.interface";
import type { WebhookMessage } from "../interfaces/webhook-message.interface";
import type { WebhooksStorage } from "../storage/webhooks.storage";
import {
  DELIVERY_ATTEMPT_COLUMNS,
  DELIVERY_COLUMNS,
  ENDPOINT_COLUMNS,
  MESSAGE_COLUMNS,
  toEndpointRecord,
} from "../utils/sql-rows.util";
import {
  buildDeliveryInsertRow,
  buildDeliveryUpdateSet,
  buildEndpointInsertValues,
  buildEndpointUpdateSet,
  buildMessageInsertValues,
  buildRetryDeliveriesWhere,
  createWebhookSqlSharedOps,
  DELIVERIES_PER_INSERT,
  MESSAGE_PREFIX,
  ms,
  toClaimedDeliveries,
  toDeliveryStats,
  type WebhookDeliveryStatsRow,
  type WebhookTableNames,
} from "../utils/sql-store.util";
import { assertDeliveryFilter, inEndpointOrder } from "../utils/store-rules.util";
import type { PostgresWebhookStoreOptions } from "./interfaces/postgres-webhook-store-options.interface";
import { webhookStoreSchema } from "./migrations/index";

/** A statement that waited for a lock sees what the lock's holder committed. */
const READ_COMMITTED: SqlTransactionOptions = {
  isolationLevel: "read committed",
};

/**
 * The first-party `WebhookEndpointStore` and `WebhookDeliveryStore` on PostgreSQL, through the client the application
 * already has (`fromPg()`, `fromDrizzle()`, `fromTypeOrm()`, `fromPrisma()`, `fromKysely()`).
 */
export class PostgresWebhookStore
  implements WebhookEndpointStore, WebhookDeliveryStore, OnModuleInit
{
  /** The schema version this version of the package needs: its last migration. */
  static readonly schemaVersion: number = webhookStoreSchema.latest;

  /**
   * The SQL of the store's migrations, for teams that apply migrations with their own tool and run the store with `migrate: false`.
   */
  static migrationSql(options: MigrationSqlOptions = {}): string {
    return webhookStoreSchema.sql(options);
  }

  private readonly logger = new Logger("WebhooksModule");
  private readonly executor: SqlExecutor<"postgres">;
  private readonly t: WebhookTableNames;
  /** The schema migrated (`migrate`) or checked before the first statement: see `onModuleInit()`. */
  private readonly readiness: StoreReadiness;
  private readonly shared: ReturnType<
    typeof createWebhookSqlSharedOps<
      SqlParams,
      Pick<SqlExecutor<"postgres">, "query">
    >
  >;

  constructor(options: PostgresWebhookStoreOptions, storage?: WebhooksStorage) {
    const resolved = webhookStoreSchema.resolveOptions(options);
    this.executor = resolved.executor;
    const s = quoteSchema(resolved.schema, "PostgresWebhookStore");
    this.t = {
      endpoints: `${s}.endpoints`,
      messages: `${s}.messages`,
      deliveries: `${s}.deliveries`,
      attempts: `${s}.delivery_attempts`,
    };
    this.readiness = webhookStoreSchema.readiness({
      ...resolved,
      logger: this.logger,
    });
    this.shared = createWebhookSqlSharedOps<
      SqlParams,
      Pick<SqlExecutor<"postgres">, "query">
    >({
      executor: this.executor,
      readiness: this.readiness,
      tables: this.t,
      createParams: () => new SqlParams(),
      columns,
      limitParam: (p, value) => p.int(value),
      useSingleRowAlias: false,
      subscribedEventTypesCondition: (p, type) =>
        `(e.event_types @> jsonb_build_array(${p.text(type)}) OR e.event_types @> '["*"]')`,
      selectEndpointForUpdate: (cols) =>
        cols.map((col) => `${col}::text AS ${col}`).join(", "),
      inTransaction: (fn) => this.executor.transaction(fn, READ_COMMITTED),
      runWrite: async (target, sql, params) => {
        await target.query(sql, params);
      },
    });
    storage?.registerSource({ endpoints: this, deliveries: this });
  }

  /** Migrates the schema (`migrate`) or checks it, before the worker starts: startup fails if it can't serve. */
  async onModuleInit(): Promise<void> {
    await this.readiness.ready();
  }

  /**
   * Applies the migrations the schema hasn't had yet, whatever `migrate` says, in one transaction under an advisory
   * lock: of processes that migrate together, one applies them. Resolves to the versions it applied (`[]`: none were
   * pending).
   */
  migrate(): Promise<number[]> {
    return this.readiness.migrate();
  }

  // ---------------------------------------------------------------- endpoints

  async createEndpoint(endpoint: WebhookEndpointRecord): Promise<void> {
    await this.readiness.ready();
    const p = new SqlParams();
    await this.executor.query(
      `INSERT INTO ${this.t.endpoints} (${ENDPOINT_COLUMNS.join(", ")})
VALUES (${buildEndpointInsertValues(p, endpoint)})`,
      p.values,
    );
  }

  getEndpoint(id: string): Promise<WebhookEndpointRecord | undefined> {
    return this.shared.getEndpoint(id);
  }

  listEndpoints(
    query: WebhookEndpointQuery,
  ): Promise<WebhookEndpointRecord[]> {
    return this.shared.listEndpoints(query);
  }

  findSubscribedEndpoints(
    tenant: string | null,
    type: string,
  ): Promise<WebhookEndpointRecord[]> {
    return this.shared.findSubscribedEndpoints(tenant, type);
  }

  async updateEndpoint(
    id: string,
    patch: WebhookEndpointPatch,
    now: number,
  ): Promise<WebhookEndpointRecord | undefined> {
    await this.readiness.ready();
    const p = new SqlParams();
    const set = buildEndpointUpdateSet(p, patch, now);
    const [row] = await this.executor.query<Record<string, unknown>>(
      `UPDATE ${this.t.endpoints} e SET ${set.join(", ")} WHERE e.id = ${p.text(id)} RETURNING ${columns(ENDPOINT_COLUMNS, "e")}`,
      p.values,
    );
    return row && toEndpointRecord(row);
  }

  async deleteEndpoint(id: string): Promise<boolean> {
    await this.readiness.ready();
    const p = new SqlParams();
    const deleted = await this.executor.query<{ id: string }>(
      `DELETE FROM ${this.t.endpoints} WHERE id = ${p.text(id)} RETURNING id`,
      p.values,
    );
    return deleted.length === 1;
  }

  addEndpointSecret(
    id: string,
    secret: WebhookEndpointSecret,
    expireOthersAt: number,
    now: number,
  ): Promise<boolean> {
    return this.shared.addEndpointSecret(id, secret, expireOthersAt, now);
  }

  recordEndpointFailure(
    id: string,
    failure: WebhookEndpointFailure,
  ): Promise<boolean> {
    return this.shared.recordEndpointFailure(id, failure);
  }

  recordEndpointSuccess(id: string): Promise<void> {
    return this.shared.recordEndpointSuccess(id);
  }

  // ---------------------------------------------------------------- deliveries

  async createDeliveries(
    message: WebhookMessage,
    deliveries: readonly WebhookDelivery[],
  ): Promise<number> {
    await this.readiness.ready();
    const sorted = inEndpointOrder(deliveries);
    return this.executor.transaction(async (tx) => {
      const m = new SqlParams();
      await tx.query(
        `INSERT INTO ${this.t.messages} (${MESSAGE_COLUMNS.join(", ")})
VALUES (${buildMessageInsertValues(m, message)})
ON CONFLICT (id) DO NOTHING`,
        m.values,
      );
      let created = 0;
      for (
        let start = 0;
        start < sorted.length;
        start += DELIVERIES_PER_INSERT
      ) {
        const p = new SqlParams();
        const rows = sorted
          .slice(start, start + DELIVERIES_PER_INSERT)
          .map((d) => buildDeliveryInsertRow(p, d, storable));
        const [row] = await tx.query<{ n: string }>(
          `WITH created AS (
  INSERT INTO ${this.t.deliveries} (${DELIVERY_COLUMNS.join(", ")})
  VALUES ${rows.join(",\n    ")}
  ON CONFLICT DO NOTHING
  RETURNING 1
)
SELECT count(*)::text AS n FROM created`,
          p.values,
        );
        created += toInt(row?.n ?? null) ?? 0;
      }
      return created;
    }, READ_COMMITTED);
  }

  async claimDeliveries({
    owner,
    now,
    leaseMs,
    limit,
  }: WebhookClaimRequest): Promise<WebhookClaimedDelivery[]> {
    await this.readiness.ready();
    const p = new SqlParams();
    const at = ms(p, now);
    const message = MESSAGE_COLUMNS.map(
      (column) => `m.${column}::text AS ${MESSAGE_PREFIX}${column}`,
    ).join(", ");
    const rows = await this.executor.query<Record<string, unknown>>(
      `WITH claimed AS (
  UPDATE ${this.t.deliveries}
  SET lease_owner = ${p.text(owner)}, lease_until = ${ms(p, now + leaseMs)}
  WHERE id IN (
    SELECT d.id FROM ${this.t.deliveries} d
    WHERE d.status = 'pending' AND d.next_attempt_at <= ${at} AND (d.lease_until IS NULL OR d.lease_until <= ${at})
    ORDER BY d.next_attempt_at, d.created_at, d.id
    LIMIT ${p.int(limit)}
    FOR UPDATE SKIP LOCKED
  )
  RETURNING *
)
SELECT ${columns(DELIVERY_COLUMNS, "claimed")}, ${message}
FROM claimed JOIN ${this.t.messages} m ON m.id = claimed.message_id
ORDER BY claimed.next_attempt_at, claimed.created_at, claimed.id`,
      p.values,
    );
    return toClaimedDeliveries(rows);
  }

  async recordDeliveryAttempt(
    id: string,
    owner: string,
    update: WebhookDeliveryUpdate,
  ): Promise<boolean> {
    await this.readiness.ready();
    const { attempt } = update;
    const p = new SqlParams();
    const set = buildDeliveryUpdateSet(p, update, storable);
    const recorded = `UPDATE ${this.t.deliveries} SET ${set.join(", ")} WHERE id = ${p.text(id)} AND lease_owner = ${p.text(owner)} RETURNING id`;
    const statement = attempt
      ? `WITH recorded AS (
  ${recorded}
), logged AS (
  INSERT INTO ${this.t.attempts} (${DELIVERY_ATTEMPT_COLUMNS.join(", ")})
  SELECT recorded.id, ${p.int(attempt.attempt)}, ${ms(p, attempt.at)}, ${p.int(Math.trunc(attempt.durationMs))}, ${p.int(attempt.statusCode)},
    ${p.text(storable(attempt.response))}, ${p.text(storable(attempt.error))}
  FROM recorded
)
SELECT recorded.id FROM recorded`
      : recorded;
    const rows = await this.executor.query<{ id: string }>(statement, p.values);
    return rows.length === 1;
  }

  async releaseDeliveries(
    ids: readonly string[],
    owner: string,
    nextAttemptAt?: number,
  ): Promise<number> {
    if (ids.length === 0) {
      return 0;
    }
    await this.readiness.ready();
    const p = new SqlParams();
    const postpone =
      nextAttemptAt === undefined
        ? ""
        : `, next_attempt_at = greatest(next_attempt_at, ${ms(p, nextAttemptAt)})`;
    const released = await this.executor.query<{ id: string }>(
      `UPDATE ${this.t.deliveries} SET lease_owner = NULL, lease_until = NULL${postpone}
WHERE ${p.in("id", [...new Set(ids)])} AND lease_owner = ${p.text(owner)}
RETURNING id`,
      p.values,
    );
    return released.length;
  }

  getDelivery(id: string): Promise<WebhookDelivery | undefined> {
    return this.shared.getDelivery(id);
  }

  getMessage(id: string): Promise<WebhookMessage | undefined> {
    return this.shared.getMessage(id);
  }

  listDeliveries(query: WebhookDeliveryQuery): Promise<WebhookDelivery[]> {
    return this.shared.listDeliveries(query);
  }

  listDeliveryAttempts(deliveryId: string): Promise<WebhookDeliveryAttempt[]> {
    return this.shared.listDeliveryAttempts(deliveryId);
  }

  async retryDeliveries(
    filter: WebhookDeliveryFilter,
    now: number,
  ): Promise<number> {
    assertDeliveryFilter(filter);
    if (filter.ids !== undefined && filter.ids.length === 0) {
      return 0;
    }
    await this.readiness.ready();
    const p = new SqlParams();
    const at = ms(p, now);
    const where = buildRetryDeliveriesWhere(p, filter, () => at);
    const [row] = await this.executor.query<{ n: string }>(
      `WITH retried AS (
  UPDATE ${this.t.deliveries}
  SET status = 'pending', attempts = 0, next_attempt_at = ${at}, failure_reason = NULL, completed_at = NULL, lease_owner = NULL, lease_until = NULL
  WHERE ${where.join(" AND ")}
  RETURNING 1
)
SELECT count(*)::text AS n FROM retried`,
      p.values,
    );
    return toInt(row?.n ?? null) ?? 0;
  }

  async deliveryStats(now: number): Promise<WebhookDeliveryStoreStats> {
    await this.readiness.ready();
    const p = new SqlParams();
    const at = ms(p, now);
    const [row] = await this.executor.query<WebhookDeliveryStatsRow>(
      `SELECT count(*)::text AS pending,
  count(*) FILTER (WHERE d.next_attempt_at <= ${at} AND (d.lease_until IS NULL OR d.lease_until <= ${at}))::text AS due,
  count(*) FILTER (WHERE d.lease_until > ${at})::text AS leased,
  (SELECT count(*) FROM ${this.t.deliveries} f WHERE f.status = 'failed')::text AS failed,
  min(d.next_attempt_at) FILTER (WHERE d.next_attempt_at <= ${at})::text AS oldest_due_at
FROM ${this.t.deliveries} d
WHERE d.status = 'pending'`,
      p.values,
    );
    return toDeliveryStats(row);
  }

  async pruneDeliveries(before: number): Promise<number> {
    await this.readiness.ready();
    return this.executor.transaction(async (tx) => {
      const p = new SqlParams();
      const [row] = await tx.query<{ n: string }>(
        `WITH pruned AS (
  DELETE FROM ${this.t.deliveries} WHERE status <> 'pending' AND completed_at < ${ms(p, before)}
  RETURNING 1
)
SELECT count(*)::text AS n FROM pruned`,
        p.values,
      );
      await tx.query(
        `DELETE FROM ${this.t.messages} m WHERE NOT EXISTS (SELECT 1 FROM ${this.t.deliveries} d WHERE d.message_id = m.id)`,
      );
      return toInt(row?.n ?? null) ?? 0;
    }, READ_COMMITTED);
  }
}

/**
 * Text PostgreSQL can store: it refuses NUL, which a partner's binary response body carries. The worker, failing to
 * record the attempt, would send the webhook again every time the lease expired.
 */
function storable(text: string | null): string | null {
  return text === null ? null : text.replaceAll("\u0000", "\uFFFD");
}
