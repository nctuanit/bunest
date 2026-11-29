import { Logger, type OnModuleInit } from "@bunest/core";
import {
  columns,
  type MigrationSqlOptions,
  type MigrationStatementsOptions,
  type MySqlStoreReadiness,
  quoteIdentifier,
  quoteTable,
  retryOnDeadlock,
  type SqlExecutor,
  SqlParams,
} from "@bunest/orm/mysql";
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
import type { MySqlWebhookStoreOptions } from "./interfaces/mysql-webhook-store-options.interface";
import { mysqlWebhookStoreSchema } from "./migrations/index";
import { KEY_LENGTHS } from "./migrations/initial.migration";

const STORE = "MySqlWebhookStore";
const PRUNED_PER_TRANSACTION = 1_000;
const CLAIMED_MESSAGE_COLUMNS = MESSAGE_COLUMNS.map(
  (column) =>
    `CAST(m.${quoteIdentifier(column)} AS CHAR) AS ${quoteIdentifier(`${MESSAGE_PREFIX}${column}`)}`,
).join(", ");

/**
 * The first-party `WebhookEndpointStore` and `WebhookDeliveryStore` on MySQL (8.4 LTS and 9.x), through the client the
 * application already has (`fromMysql2()`, `fromDrizzle()`, `fromTypeOrm()`, `fromPrisma()`, `fromKysely()`).
 */
export class MySqlWebhookStore
  implements WebhookEndpointStore, WebhookDeliveryStore, OnModuleInit
{
  /** The schema version this version of the package needs: its last migration. */
  static readonly schemaVersion: number = mysqlWebhookStoreSchema.latest;

  static migrationSql(options: MigrationSqlOptions = {}): string {
    return mysqlWebhookStoreSchema.sql(options);
  }

  static migrationStatements(
    options: MigrationStatementsOptions = {},
  ): string[] {
    return mysqlWebhookStoreSchema.statements(options);
  }

  private readonly logger = new Logger("WebhooksModule");
  private readonly executor: SqlExecutor<"mysql">;
  private readonly t: WebhookTableNames;
  private readonly readiness: MySqlStoreReadiness;
  private readonly shared: ReturnType<
    typeof createWebhookSqlSharedOps<
      SqlParams,
      Pick<SqlExecutor<"mysql">, "query" | "execute">
    >
  >;

  constructor(options: MySqlWebhookStoreOptions, storage?: WebhooksStorage) {
    const resolved = mysqlWebhookStoreSchema.resolveOptions(options);
    this.executor = resolved.executor;
    const t = (table: string) => quoteTable(resolved.schema, table, STORE);
    this.t = {
      endpoints: t("endpoints"),
      messages: t("messages"),
      deliveries: t("deliveries"),
      attempts: t("delivery_attempts"),
    };
    this.readiness = mysqlWebhookStoreSchema.readiness({
      ...resolved,
      logger: this.logger,
    });
    this.shared = createWebhookSqlSharedOps<
      SqlParams,
      Pick<SqlExecutor<"mysql">, "query" | "execute">
    >({
      executor: this.executor,
      readiness: this.readiness,
      tables: this.t,
      createParams: () => new SqlParams(),
      columns,
      limitParam: (p, value) => p.limit(value),
      useSingleRowAlias: true,
      subscribedEventTypesCondition: (p, type) =>
        `(JSON_CONTAINS(e.event_types, JSON_ARRAY(${p.text(type)})) OR JSON_CONTAINS(e.event_types, '["*"]'))`,
      selectEndpointForUpdate: (cols) => columns(cols, "e"),
      inTransaction: (fn) => retryOnDeadlock(this.executor, fn),
      runWrite: async (target, sql, params) => {
        await target.execute(sql, params);
      },
    });
    storage?.registerSource({ endpoints: this, deliveries: this });
  }

  async onModuleInit(): Promise<void> {
    await this.readiness.ready();
  }

  migrate(): Promise<number[]> {
    return this.readiness.migrate();
  }

  // ---------------------------------------------------------------- endpoints

  async createEndpoint(endpoint: WebhookEndpointRecord): Promise<void> {
    checkKey("an endpoint's id", endpoint.id, KEY_LENGTHS.id);
    checkKey("an endpoint's tenant", endpoint.tenant, KEY_LENGTHS.tenant);
    await this.readiness.ready();
    const p = new SqlParams();
    await this.executor.execute(
      `INSERT INTO ${this.t.endpoints} (${names(ENDPOINT_COLUMNS)})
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
    return retryOnDeadlock(this.executor, async (tx) => {
      const p = new SqlParams();
      const set = buildEndpointUpdateSet(p, patch, now);
      const { affectedRows } = await tx.execute(
        `UPDATE ${this.t.endpoints} SET ${set.join(", ")} WHERE id = ${p.text(id)}`,
        p.values,
      );
      if (affectedRows === 0) {
        return undefined;
      }
      const r = new SqlParams();
      const [row] = await tx.query<Record<string, unknown>>(
        `SELECT ${columns(ENDPOINT_COLUMNS, "e")} FROM ${this.t.endpoints} e WHERE e.id = ${r.text(id)}`,
        r.values,
      );
      return row && toEndpointRecord(row);
    });
  }

  async deleteEndpoint(id: string): Promise<boolean> {
    await this.readiness.ready();
    const p = new SqlParams();
    const { affectedRows } = await this.executor.execute(
      `DELETE FROM ${this.t.endpoints} WHERE id = ${p.text(id)}`,
      p.values,
    );
    return affectedRows === 1;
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
    checkKey("a message's id", message.id, KEY_LENGTHS.id);
    checkKey("a message's tenant", message.tenant, KEY_LENGTHS.tenant);
    for (const delivery of deliveries) {
      checkKey("a delivery's id", delivery.id, KEY_LENGTHS.id);
      checkKey("a delivery's message id", delivery.messageId, KEY_LENGTHS.id);
      checkKey("a delivery's endpoint id", delivery.endpointId, KEY_LENGTHS.id);
      checkKey("a delivery's tenant", delivery.tenant, KEY_LENGTHS.tenant);
    }
    await this.readiness.ready();
    const unique = firstPerPair(inEndpointOrder(deliveries));
    return retryOnDeadlock(this.executor, async (tx) => {
      const m = new SqlParams();
      await tx.execute(
        `INSERT INTO ${this.t.messages} (${names(MESSAGE_COLUMNS)})
VALUES (${buildMessageInsertValues(m, message)})
ON DUPLICATE KEY UPDATE id = id`,
        m.values,
      );
      if (unique.length === 0) {
        return 0;
      }
      const e = new SqlParams();
      const existing = await tx.query<{
        message_id: string;
        endpoint_id: string;
      }>(
        `SELECT ${columns(["message_id", "endpoint_id"], "d")} FROM ${this.t.deliveries} d WHERE ${e.in(
          "d.message_id",
          [...new Set(unique.map((d) => d.messageId))],
        )}`,
        e.values,
      );
      const inserted = new Set(
        existing.map((row) => pairKey(row.message_id, row.endpoint_id)),
      );
      const missing = unique.filter(
        (d) => !inserted.has(pairKey(d.messageId, d.endpointId)),
      );
      let created = 0;
      for (
        let start = 0;
        start < missing.length;
        start += DELIVERIES_PER_INSERT
      ) {
        const p = new SqlParams();
        const rows = missing
          .slice(start, start + DELIVERIES_PER_INSERT)
          .map((d) => buildDeliveryInsertRow(p, d));
        const { affectedRows } = await tx.execute(
          `INSERT INTO ${this.t.deliveries} (${names(DELIVERY_COLUMNS)})\nVALUES ${rows.join(",\n  ")}`,
          p.values,
        );
        created += affectedRows;
      }
      return created;
    });
  }

  async claimDeliveries({
    owner,
    now,
    leaseMs,
    limit,
  }: WebhookClaimRequest): Promise<WebhookClaimedDelivery[]> {
    checkKey("a lease's owner", owner, KEY_LENGTHS.owner);
    await this.readiness.ready();
    return retryOnDeadlock(this.executor, async (tx) => {
      const p = new SqlParams();
      const due = await tx.query<{ id: string }>(
        `SELECT ${columns(["id"], "d")} FROM ${this.t.deliveries} d FORCE INDEX (deliveries_due)
WHERE d.status = 'pending' AND d.next_attempt_at <= ${ms(p, now)} AND (d.lease_until IS NULL OR d.lease_until <= ${ms(p, now)})
ORDER BY d.next_attempt_at, d.created_at, d.id
LIMIT ${p.limit(limit)}
FOR UPDATE SKIP LOCKED`,
        p.values,
      );
      if (due.length === 0) {
        return [];
      }
      const ids = due.map((row) => row.id);
      const u = new SqlParams();
      await tx.execute(
        `UPDATE ${this.t.deliveries} SET lease_owner = ${u.text(owner)}, lease_until = ${ms(u, now + leaseMs)} WHERE ${u.in("id", ids)}`,
        u.values,
      );
      const r = new SqlParams();
      const rows = await tx.query<Record<string, unknown>>(
        `SELECT ${columns(DELIVERY_COLUMNS, "d")}, ${CLAIMED_MESSAGE_COLUMNS}
FROM ${this.t.deliveries} d JOIN ${this.t.messages} m ON m.id = d.message_id
WHERE ${r.in("d.id", ids)}
ORDER BY d.next_attempt_at, d.created_at, d.id`,
        r.values,
      );
      return toClaimedDeliveries(rows);
    });
  }

  async recordDeliveryAttempt(
    id: string,
    owner: string,
    update: WebhookDeliveryUpdate,
  ): Promise<boolean> {
    await this.readiness.ready();
    const { attempt } = update;
    return retryOnDeadlock(this.executor, async (tx) => {
      const p = new SqlParams();
      const set = buildDeliveryUpdateSet(p, update);
      const { affectedRows } = await tx.execute(
        `UPDATE ${this.t.deliveries} SET ${set.join(", ")} WHERE id = ${p.text(id)} AND lease_owner = ${p.text(owner)}`,
        p.values,
      );
      if (affectedRows !== 1) {
        return false;
      }
      if (attempt) {
        const a = new SqlParams();
        await tx.execute(
          `INSERT INTO ${this.t.attempts} (${names(DELIVERY_ATTEMPT_COLUMNS)})
VALUES (${a.text(id)}, ${a.int(attempt.attempt)}, ${ms(a, attempt.at)}, ${a.int(Math.trunc(attempt.durationMs))}, ${a.int(attempt.statusCode)}, ${a.text(attempt.response)}, ${a.text(attempt.error)})`,
          a.values,
        );
      }
      return true;
    });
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
    return retryOnDeadlock(this.executor, async (tx) => {
      const p = new SqlParams();
      const postpone =
        nextAttemptAt === undefined
          ? ""
          : `, next_attempt_at = GREATEST(COALESCE(next_attempt_at, ${ms(p, nextAttemptAt)}), ${ms(p, nextAttemptAt)})`;
      const { affectedRows } = await tx.execute(
        `UPDATE ${this.t.deliveries} SET lease_owner = NULL, lease_until = NULL${postpone}
WHERE ${p.in("id", [...new Set(ids)])} AND lease_owner = ${p.text(owner)}`,
        p.values,
      );
      return affectedRows;
    });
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
    return retryOnDeadlock(this.executor, async (tx) => {
      const p = new SqlParams();
      const set = `status = 'pending', attempts = 0, next_attempt_at = ${ms(p, now)}, failure_reason = NULL, completed_at = NULL, lease_owner = NULL, lease_until = NULL`;
      const where = buildRetryDeliveriesWhere(p, filter, () => ms(p, now));
      const { affectedRows } = await tx.execute(
        `UPDATE ${this.t.deliveries} SET ${set} WHERE ${where.join(" AND ")}`,
        p.values,
      );
      return affectedRows;
    });
  }

  async deliveryStats(now: number): Promise<WebhookDeliveryStoreStats> {
    await this.readiness.ready();
    const p = new SqlParams();
    const [row] = await this.executor.query<WebhookDeliveryStatsRow>(
      `SELECT CAST(COUNT(*) AS CHAR) AS pending,
  CAST(SUM(d.next_attempt_at <= ${ms(p, now)} AND (d.lease_until IS NULL OR d.lease_until <= ${ms(p, now)})) AS CHAR) AS due,
  CAST(SUM(d.lease_until > ${ms(p, now)}) AS CHAR) AS leased,
  (SELECT CAST(COUNT(*) AS CHAR) FROM ${this.t.deliveries} f WHERE f.status = 'failed') AS failed,
  CAST(MIN(CASE WHEN d.next_attempt_at <= ${ms(p, now)} THEN d.next_attempt_at END) AS CHAR) AS oldest_due_at
FROM ${this.t.deliveries} d
WHERE d.status = 'pending'`,
      p.values,
    );
    return toDeliveryStats(row);
  }

  async pruneDeliveries(before: number): Promise<number> {
    await this.readiness.ready();
    let pruned = 0;
    for (;;) {
      const deleted = await retryOnDeadlock(this.executor, async (tx) => {
        const p = new SqlParams();
        const finished = await tx.query<{ id: string }>(
          `SELECT ${columns(["id"], "d")} FROM ${this.t.deliveries} d FORCE INDEX (deliveries_finished)
WHERE d.completed_at < ${ms(p, before)} AND d.status <> 'pending'
ORDER BY d.completed_at, d.id
LIMIT ${p.limit(PRUNED_PER_TRANSACTION)}
FOR UPDATE`,
          p.values,
        );
        if (finished.length === 0) {
          return 0;
        }
        const ids = finished.map((row) => row.id);
        const a = new SqlParams();
        await tx.execute(
          `DELETE FROM ${this.t.attempts} WHERE ${a.in("delivery_id", ids)}`,
          a.values,
        );
        const d = new SqlParams();
        return (
          await tx.execute(
            `DELETE FROM ${this.t.deliveries} WHERE ${d.in("id", ids)}`,
            d.values,
          )
        ).affectedRows;
      });
      pruned += deleted;
      if (deleted < PRUNED_PER_TRANSACTION) {
        break;
      }
    }
    for (;;) {
      const p = new SqlParams();
      const orphans = await this.executor.query<{ id: string }>(
        `SELECT ${columns(["id"], "m")} FROM ${this.t.messages} m
WHERE NOT EXISTS (SELECT 1 FROM ${this.t.deliveries} d WHERE d.message_id = m.id)
ORDER BY m.id
LIMIT ${p.limit(PRUNED_PER_TRANSACTION)}`,
        p.values,
      );
      if (orphans.length === 0) {
        break;
      }
      const ids = orphans.map((row) => row.id);
      await retryOnDeadlock(this.executor, async (tx) => {
        const l = new SqlParams();
        await tx.query(
          `SELECT ${columns(["id"], "m")} FROM ${this.t.messages} m WHERE ${l.in("m.id", ids)} ORDER BY m.id FOR UPDATE`,
          l.values,
        );
        const d = new SqlParams();
        await tx.execute(
          `DELETE FROM ${this.t.messages} WHERE ${d.in("id", ids)} AND NOT EXISTS (SELECT 1 FROM ${this.t.deliveries} d WHERE d.message_id = ${this.t.messages}.id)`,
          d.values,
        );
      });
      if (orphans.length < PRUNED_PER_TRANSACTION) {
        break;
      }
    }
    return pruned;
  }
}

function names(list: readonly string[]): string {
  return list.map((column) => quoteIdentifier(column)).join(", ");
}

function pairKey(messageId: string, endpointId: string): string {
  return JSON.stringify([messageId, endpointId]);
}

function firstPerPair(
  deliveries: readonly WebhookDelivery[],
): WebhookDelivery[] {
  const seen = new Set<string>();
  const first: WebhookDelivery[] = [];
  for (const delivery of deliveries) {
    const key = pairKey(delivery.messageId, delivery.endpointId);
    if (!seen.has(key)) {
      seen.add(key);
      first.push(delivery);
    }
  }
  return first;
}

function checkKey(what: string, value: string | null, length: number): void {
  if (value === null || value.length <= length) {
    return;
  }
  const characters = [...value].length;
  if (characters > length) {
    throw new RangeError(
      `${STORE}: ${what} is at most ${length} characters on MySQL (a key column), and this one has ${characters}.`,
    );
  }
}
