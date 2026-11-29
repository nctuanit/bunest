import type {
  OrmDialect,
  OrmDriverLike,
  OrmQueryResult,
} from "../src/index";

export interface RecordedOrmCall {
  readonly method: "query" | "execute";
  readonly sql: string;
  readonly params: readonly unknown[];
}

export interface RecordingDriverOptions {
  readonly rowsProvider?: (
    sql: string,
    params: readonly unknown[],
  ) => Record<string, unknown>[];
  readonly defaultRows?: readonly Record<string, unknown>[];
  readonly defaultLastInsertRowid?: number;
  readonly countValue?: number;
  readonly foundValue?: number;
  readonly executeAffectedRows?: number;
  readonly executeLastInsertRowid?: number;
}

export function createRecordingDriver(
  dialect: OrmDialect,
  options: RecordingDriverOptions = {},
): {
  driver: OrmDriverLike;
  calls: RecordedOrmCall[];
} {
  const calls: RecordedOrmCall[] = [];
  const defaultRows = options.defaultRows ?? [
    { id: 1, email_addr: "ada@bunest.dev", full_name: "Ada" },
  ];

  const driver: OrmDriverLike = {
    dialect,
    isConnected: true,
    connect: async () => {},
    close: async () => {},
    isInTransaction: () => false,
    transaction: async (run) => run(driver),
    query: async <T = Record<string, unknown>>(
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<OrmQueryResult<T>> => {
      calls.push({ method: "query", sql, params });
      if (options.rowsProvider) {
        const rows = options.rowsProvider(sql, params) as T[];
        return { rows, affectedRows: rows.length };
      }
      if (options.countValue !== undefined && /^SELECT COUNT/i.test(sql)) {
        return { rows: [{ count: options.countValue } as T], affectedRows: 1 };
      }
      if (options.foundValue !== undefined && /^SELECT 1 AS found/i.test(sql)) {
        return { rows: [{ found: options.foundValue } as T], affectedRows: 1 };
      }
      return {
        rows: defaultRows.map((r) => ({ ...r }) as T),
        affectedRows: defaultRows.length,
        ...(options.defaultLastInsertRowid !== undefined
          ? { lastInsertRowid: options.defaultLastInsertRowid }
          : {}),
      };
    },
    execute: async (
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<OrmQueryResult> => {
      calls.push({ method: "execute", sql, params });
      return {
        rows: [],
        affectedRows: options.executeAffectedRows ?? 1,
        lastInsertRowid: options.executeLastInsertRowid ?? 1,
      };
    },
  };

  return { driver, calls };
}
