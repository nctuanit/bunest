import { toBool, toInt, toJson } from "@bunest/orm/store";
import type {
  WebhookClaimedDelivery,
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
} from "../interfaces/webhook-endpoint-store.interface";
import type { WebhookEndpointQuery } from "../interfaces/webhook-endpoint.interface";
import type { WebhookMessage } from "../interfaces/webhook-message.interface";
import {
  DELIVERY_ATTEMPT_COLUMNS,
  DELIVERY_COLUMNS,
  ENDPOINT_COLUMNS,
  MESSAGE_COLUMNS,
  toDelivery,
  toDeliveryAttempt,
  toEndpointRecord,
  toMessage,
} from "./sql-rows.util";
import {
  DEFAULT_PAGE_SIZE,
  endpointFailure,
  rotateSecrets,
  wholeMs,
} from "./store-rules.util";

/** Deliveries per multi-row insert batch (14 params each -> 14,000 params, well within PG's 65,535 limit). */
export const DELIVERIES_PER_INSERT = 1_000;
/** Column alias prefix for a claimed delivery's joined message row. */
export const MESSAGE_PREFIX = "m_";

export interface WebhookTableNames {
  readonly endpoints: string;
  readonly messages: string;
  readonly deliveries: string;
  readonly attempts: string;
}

export interface WebhookSqlParams {
  readonly values: unknown[];
  text(value: string | null): string;
  json(value: unknown): string;
  bool(value: boolean | null): string;
  int(value: number | null): string;
  bigint(value: number | bigint | null): string;
  equals(column: string, value: string | null): string;
  in(column: string, values: readonly string[]): string;
}

export interface WebhookDeliveryStatsRow {
  readonly pending?: string | null;
  readonly due?: string | null;
  readonly leased?: string | null;
  readonly failed?: string | null;
  readonly oldest_due_at?: string | null;
}

export interface WebhookSqlQueryable {
  query<Row extends object = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<Row[]>;
}

export interface WebhookSqlOpsRuntime<
  Params extends WebhookSqlParams,
  Target extends WebhookSqlQueryable = WebhookSqlQueryable,
> {
  readonly executor: Target;
  readonly readiness: { ready(): Promise<void> };
  readonly tables: WebhookTableNames;
  readonly createParams: () => Params;
  readonly columns: (list: readonly string[], alias?: string) => string;
  readonly limitParam: (p: Params, value: number) => string;
  readonly useSingleRowAlias: boolean;
  readonly subscribedEventTypesCondition: (p: Params, type: string) => string;
  readonly selectEndpointForUpdate: (cols: readonly string[]) => string;
  readonly inTransaction: <T>(fn: (tx: Target) => Promise<T>) => Promise<T>;
  readonly runWrite: (
    target: Target,
    sql: string,
    params?: readonly unknown[],
  ) => Promise<void>;
}

const identityText = (text: string | null): string | null => text;

/** Epoch milliseconds as a `bigint` parameter, truncated to whole ms. */
export function ms(p: WebhookSqlParams, value: number | null): string {
  return p.bigint(wholeMs(value));
}

/** `column = value` for an integer column, or `column IS NULL` for `null`. */
export function equalsInt(
  p: WebhookSqlParams,
  column: string,
  value: number | null,
): string {
  return value === null ? `${column} IS NULL` : `${column} = ${p.int(value)}`;
}

export function buildEndpointInsertValues(
  p: WebhookSqlParams,
  endpoint: WebhookEndpointRecord,
): string {
  return `${p.text(endpoint.id)}, ${p.text(endpoint.tenant)}, ${p.text(endpoint.url)}, ${p.json(endpoint.eventTypes)}, ${p.text(endpoint.description)},
  ${p.bool(endpoint.enabled)}, ${p.text(endpoint.disabledReason)}, ${ms(p, endpoint.failingSince)}, ${p.json(endpoint.secrets)},
  ${ms(p, endpoint.createdAt)}, ${ms(p, endpoint.updatedAt)}`;
}

export function buildEndpointUpdateSet(
  p: WebhookSqlParams,
  patch: WebhookEndpointPatch,
  now: number,
): string[] {
  return [
    ...(patch.url !== undefined ? [`url = ${p.text(patch.url)}`] : []),
    ...(patch.eventTypes !== undefined
      ? [`event_types = ${p.json(patch.eventTypes)}`]
      : []),
    ...(patch.description !== undefined
      ? [`description = ${p.text(patch.description)}`]
      : []),
    ...(patch.enabled !== undefined
      ? [`enabled = ${p.bool(patch.enabled)}`]
      : []),
    ...(patch.disabledReason !== undefined
      ? [`disabled_reason = ${p.text(patch.disabledReason)}`]
      : []),
    ...(patch.failingSince !== undefined
      ? [`failing_since = ${ms(p, patch.failingSince)}`]
      : []),
    `updated_at = ${ms(p, now)}`,
  ];
}

export function buildMessageInsertValues(
  p: WebhookSqlParams,
  message: WebhookMessage,
): string {
  return `${p.text(message.id)}, ${p.text(message.type)}, ${p.text(message.tenant)}, ${p.text(message.body)}, ${ms(p, message.createdAt)}`;
}

export function buildDeliveryInsertRow(
  p: WebhookSqlParams,
  delivery: WebhookDelivery,
  sanitizeText: (text: string | null) => string | null = identityText,
): string {
  return (
    `(${p.text(delivery.id)}, ${p.text(delivery.messageId)}, ${p.text(delivery.endpointId)}, ${p.text(delivery.tenant)}, ${p.text(delivery.type)}, ${p.text(delivery.status)}, ` +
    `${p.int(delivery.attempts)}, ${ms(p, delivery.nextAttemptAt)}, ${ms(p, delivery.lastAttemptAt)}, ${p.int(delivery.lastStatusCode)}, ${p.text(sanitizeText(delivery.lastError))}, ` +
    `${p.text(delivery.failureReason)}, ${ms(p, delivery.createdAt)}, ${ms(p, delivery.completedAt)})`
  );
}

export function buildDeliveryUpdateSet(
  p: WebhookSqlParams,
  update: WebhookDeliveryUpdate,
  sanitizeText: (text: string | null) => string | null = identityText,
): string[] {
  const { attempt } = update;
  const set = [
    `status = ${p.text(update.status)}`,
    `attempts = ${p.int(update.attempts)}`,
    `next_attempt_at = ${ms(p, update.nextAttemptAt)}`,
    `failure_reason = ${p.text(update.failureReason)}`,
    `completed_at = ${ms(p, update.completedAt)}`,
    "lease_owner = NULL",
    "lease_until = NULL",
  ];
  if (attempt) {
    set.push(
      `last_attempt_at = ${ms(p, attempt.at)}`,
      `last_status_code = ${p.int(attempt.statusCode)}`,
      `last_error = ${p.text(sanitizeText(attempt.error))}`,
    );
  } else if (update.error !== undefined) {
    set.push(`last_error = ${p.text(sanitizeText(update.error))}`);
  }
  return set;
}

export function buildListDeliveriesWhere(
  p: WebhookSqlParams,
  query: WebhookDeliveryQuery,
): string[] {
  const {
    tenant,
    endpointId,
    messageId,
    status,
    type,
    failureReason,
    lastStatusCode,
  } = query;
  return [
    ...(tenant !== undefined ? [p.equals("d.tenant", tenant)] : []),
    ...(endpointId !== undefined
      ? [`d.endpoint_id = ${p.text(endpointId)}`]
      : []),
    ...(messageId !== undefined ? [`d.message_id = ${p.text(messageId)}`] : []),
    ...(status !== undefined ? [`d.status = ${p.text(status)}`] : []),
    ...(type !== undefined ? [`d.type = ${p.text(type)}`] : []),
    ...(failureReason !== undefined
      ? [p.equals("d.failure_reason", failureReason)]
      : []),
    ...(lastStatusCode !== undefined
      ? [equalsInt(p, "d.last_status_code", lastStatusCode)]
      : []),
  ];
}

export function buildRetryDeliveriesWhere(
  p: WebhookSqlParams,
  filter: WebhookDeliveryFilter,
  leaseThresholdSql: () => string,
): string[] {
  const {
    ids,
    endpointId,
    tenant,
    status,
    since,
    failureReason,
    lastStatusCode,
  } = filter;
  return [
    ...(ids !== undefined ? [p.in("id", [...ids])] : []),
    ...(endpointId !== undefined ? [`endpoint_id = ${p.text(endpointId)}`] : []),
    ...(tenant !== undefined ? [p.equals("tenant", tenant)] : []),
    ...(status !== undefined ? [`status = ${p.text(status)}`] : []),
    ...(since !== undefined ? [`created_at >= ${ms(p, +since)}`] : []),
    ...(failureReason !== undefined
      ? [p.equals("failure_reason", failureReason)]
      : []),
    ...(lastStatusCode !== undefined
      ? [equalsInt(p, "last_status_code", lastStatusCode)]
      : []),
    `(lease_until IS NULL OR lease_until <= ${leaseThresholdSql()})`,
  ];
}

export function toClaimedDeliveries(
  rows: readonly Record<string, unknown>[],
): WebhookClaimedDelivery[] {
  return rows.map((row) => ({
    delivery: toDelivery(row),
    message: toMessage(row, MESSAGE_PREFIX),
  }));
}

export function toDeliveryStats(
  row: WebhookDeliveryStatsRow | undefined,
): WebhookDeliveryStoreStats {
  return {
    pending: toInt(row?.pending ?? null) ?? 0,
    due: toInt(row?.due ?? null) ?? 0,
    leased: toInt(row?.leased ?? null) ?? 0,
    failed: toInt(row?.failed ?? null) ?? 0,
    oldestDueAt: toInt(row?.oldest_due_at ?? null),
  };
}

/**
 * Shared dialect-parameterized operations common to `MySqlWebhookStore` and `PostgresWebhookStore`.
 */
export function createWebhookSqlSharedOps<
  Params extends WebhookSqlParams,
  Target extends WebhookSqlQueryable,
>(rt: WebhookSqlOpsRuntime<Params, Target>) {
  const selectById = async <T>(
    table: string,
    cols: readonly string[],
    alias: string,
    id: string,
    mapper: (row: Record<string, unknown>) => T,
  ): Promise<T | undefined> => {
    await rt.readiness.ready();
    const p = rt.createParams();
    const sql = rt.useSingleRowAlias
      ? `SELECT ${rt.columns(cols, alias)} FROM ${table} ${alias} WHERE ${alias}.id = ${p.text(id)}`
      : `SELECT ${rt.columns(cols)} FROM ${table} WHERE id = ${p.text(id)}`;
    const [row] = await rt.executor.query<Record<string, unknown>>(
      sql,
      p.values,
    );
    return row && mapper(row);
  };

  return {
    getEndpoint(id: string): Promise<WebhookEndpointRecord | undefined> {
      return selectById(
        rt.tables.endpoints,
        ENDPOINT_COLUMNS,
        "e",
        id,
        toEndpointRecord,
      );
    },

    async listEndpoints({
      tenant,
      limit = DEFAULT_PAGE_SIZE,
      offset = 0,
    }: WebhookEndpointQuery): Promise<WebhookEndpointRecord[]> {
      await rt.readiness.ready();
      const p = rt.createParams();
      const where =
        tenant === undefined ? "" : ` WHERE ${p.equals("e.tenant", tenant)}`;
      const rows = await rt.executor.query<Record<string, unknown>>(
        `SELECT ${rt.columns(ENDPOINT_COLUMNS, "e")} FROM ${rt.tables.endpoints} e${where}
ORDER BY e.created_at DESC, e.id DESC LIMIT ${rt.limitParam(p, limit)} OFFSET ${rt.limitParam(p, offset)}`,
        p.values,
      );
      return rows.map(toEndpointRecord);
    },

    async findSubscribedEndpoints(
      tenant: string | null,
      type: string,
    ): Promise<WebhookEndpointRecord[]> {
      await rt.readiness.ready();
      const p = rt.createParams();
      const rows = await rt.executor.query<Record<string, unknown>>(
        `SELECT ${rt.columns(ENDPOINT_COLUMNS, "e")} FROM ${rt.tables.endpoints} e
WHERE e.enabled AND ${p.equals("e.tenant", tenant)} AND ${rt.subscribedEventTypesCondition(p, type)}
ORDER BY e.created_at, e.id`,
        p.values,
      );
      return rows.map(toEndpointRecord);
    },

    async addEndpointSecret(
      id: string,
      secret: WebhookEndpointSecret,
      expireOthersAt: number,
      now: number,
    ): Promise<boolean> {
      await rt.readiness.ready();
      return rt.inTransaction(async (tx) => {
        const p = rt.createParams();
        const selectSql = rt.useSingleRowAlias
          ? `SELECT ${rt.selectEndpointForUpdate(["secrets"])} FROM ${rt.tables.endpoints} e WHERE e.id = ${p.text(id)} FOR UPDATE`
          : `SELECT ${rt.selectEndpointForUpdate(["secrets"])} FROM ${rt.tables.endpoints} WHERE id = ${p.text(id)} FOR UPDATE`;
        const [row] = await tx.query<{ secrets: string }>(selectSql, p.values);
        if (!row) {
          return false;
        }
        const secrets = rotateSecrets(
          (toJson(row.secrets) as WebhookEndpointSecret[] | null) ?? [],
          secret,
          expireOthersAt,
          now,
        );
        const u = rt.createParams();
        await rt.runWrite(
          tx,
          `UPDATE ${rt.tables.endpoints} SET secrets = ${u.json(secrets)} WHERE id = ${u.text(id)}`,
          u.values,
        );
        return true;
      });
    },

    async recordEndpointFailure(
      id: string,
      failure: WebhookEndpointFailure,
    ): Promise<boolean> {
      await rt.readiness.ready();
      return rt.inTransaction(async (tx) => {
        const p = rt.createParams();
        const selectSql = rt.useSingleRowAlias
          ? `SELECT ${rt.selectEndpointForUpdate(["enabled", "failing_since"])} FROM ${rt.tables.endpoints} e WHERE e.id = ${p.text(id)} FOR UPDATE`
          : `SELECT ${rt.selectEndpointForUpdate(["enabled", "failing_since"])} FROM ${rt.tables.endpoints} WHERE id = ${p.text(id)} FOR UPDATE`;
        const [row] = await tx.query<{
          enabled: string;
          failing_since: string | null;
        }>(selectSql, p.values);
        if (!row) {
          return false;
        }
        const failingSince = toInt(row.failing_since);
        const outcome = endpointFailure(
          { enabled: toBool(row.enabled) ?? false, failingSince },
          failure,
        );
        if (outcome.failingSince === failingSince && !outcome.disable) {
          return false;
        }
        const u = rt.createParams();
        const set = [
          `failing_since = ${ms(u, outcome.failingSince)}`,
          ...(outcome.disable
            ? [
                `enabled = ${u.bool(false)}`,
                `disabled_reason = ${u.text(failure.reason)}`,
                `updated_at = ${ms(u, failure.at)}`,
              ]
            : []),
        ];
        await rt.runWrite(
          tx,
          `UPDATE ${rt.tables.endpoints} SET ${set.join(", ")} WHERE id = ${u.text(id)}`,
          u.values,
        );
        return outcome.disable;
      });
    },

    async recordEndpointSuccess(id: string): Promise<void> {
      await rt.readiness.ready();
      const p = rt.createParams();
      await rt.runWrite(
        rt.executor,
        `UPDATE ${rt.tables.endpoints} SET failing_since = NULL WHERE id = ${p.text(id)} AND failing_since IS NOT NULL`,
        p.values,
      );
    },

    getDelivery(id: string): Promise<WebhookDelivery | undefined> {
      return selectById(
        rt.tables.deliveries,
        DELIVERY_COLUMNS,
        "d",
        id,
        toDelivery,
      );
    },

    getMessage(id: string): Promise<WebhookMessage | undefined> {
      return selectById(
        rt.tables.messages,
        MESSAGE_COLUMNS,
        "m",
        id,
        toMessage,
      );
    },

    async listDeliveries(
      query: WebhookDeliveryQuery,
    ): Promise<WebhookDelivery[]> {
      await rt.readiness.ready();
      const { limit = DEFAULT_PAGE_SIZE, offset = 0 } = query;
      const p = rt.createParams();
      const where = buildListDeliveriesWhere(p, query);
      const rows = await rt.executor.query<Record<string, unknown>>(
        `SELECT ${rt.columns(DELIVERY_COLUMNS, "d")} FROM ${rt.tables.deliveries} d${where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""}
ORDER BY d.created_at DESC, d.id DESC LIMIT ${rt.limitParam(p, limit)} OFFSET ${rt.limitParam(p, offset)}`,
        p.values,
      );
      return rows.map(toDelivery);
    },

    async listDeliveryAttempts(
      deliveryId: string,
    ): Promise<WebhookDeliveryAttempt[]> {
      await rt.readiness.ready();
      const p = rt.createParams();
      const rows = await rt.executor.query<Record<string, unknown>>(
        `SELECT ${rt.columns(DELIVERY_ATTEMPT_COLUMNS, "a")} FROM ${rt.tables.attempts} a WHERE a.delivery_id = ${p.text(deliveryId)} ORDER BY a.at, a.attempt, a.seq`,
        p.values,
      );
      return rows.map(toDeliveryAttempt);
    },
  };
}
