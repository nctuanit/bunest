import { describe, expect, it } from "bun:test";
import { Controller, Get, Module } from "@bunest/core";
import { createCloudflareHandler } from "@bunest/core/serverless";
import {
  D1OrmDriver,
  DataSource,
  HttpSqlOrmDriver,
  OrmModule,
  type CloudflareD1DatabaseLike,
} from "../src/index";

function createMockD1(tag: string): CloudflareD1DatabaseLike {
  return {
    prepare(query: string) {
      let bound: unknown[] = [];
      return {
        bind(...values: unknown[]) {
          bound = values;
          return this;
        },
        async all<T = Record<string, unknown>>() {
          return {
            results: [{ tag, query, bound } as unknown as T],
            success: true,
            meta: { changes: 0, last_row_id: 1 },
          };
        },
        async run() {
          return { success: true, meta: { changes: 0, last_row_id: 1 } };
        },
      };
    },
  };
}

describe("Phase 4: @bunest/orm Serverless Drivers (Dynamic D1, HttpSqlOrmDriver, Pool Preset)", () => {
  it("D1OrmDriver resolves dynamic string binding ('DB') per Cloudflare Workers request without cross-request leakage", async () => {
    @Controller("/db")
    class DbController {
      constructor(private readonly ds: DataSource) {}

      @Get()
      async ping() {
        const rows = await this.ds.query<{ tag: string; bound: unknown[] }>(
          "SELECT * FROM items WHERE id = ?",
          [42],
        );
        return rows[0];
      }
    }

    @Module({
      imports: [
        OrmModule.forRoot({
          type: "d1",
          d1Binding: "DB",
        }),
      ],
      controllers: [DbController],
    })
    class D1AppModule {}

    await using worker = createCloudflareHandler<{ DB: CloudflareD1DatabaseLike }>(
      D1AppModule,
      { logger: false },
    );

    const [r1, r2] = await Promise.all([
      worker.fetch(new Request("https://edge.test/db"), { DB: createMockD1("tenant-1") }),
      worker.fetch(new Request("https://edge.test/db"), { DB: createMockD1("tenant-2") }),
    ]);

    expect(await r1.json()).toEqual({
      tag: "tenant-1",
      query: "SELECT * FROM items WHERE id = ?",
      bound: [42],
    });
    expect(await r2.json()).toEqual({
      tag: "tenant-2",
      query: "SELECT * FROM items WHERE id = ?",
      bound: [42],
    });

    // Missing binding -> BUNEST_E062 wrapped in QueryFailedError
    const driver = new D1OrmDriver({ binding: "MISSING_DB" });
    await driver.connect();
    await expect(driver.query("SELECT 1")).rejects.toThrow(/BUNEST_E062/);
  });

  it("HttpSqlOrmDriver executes Neon SQL-over-HTTP and generic HTTP SQL queries via fetch()", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(String(init?.body ?? "{}")),
      });
      return new Response(
        JSON.stringify({ rows: [{ id: 1, name: "bunest" }], rowCount: 1 }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const neonDriver = new HttpSqlOrmDriver({
      url: "postgres://user:pass@ep-cool.aws.neon.tech/neondb",
      fetchImpl: mockFetch,
    });
    await neonDriver.connect();
    const res = await neonDriver.query<{ id: number; name: string }>(
      "SELECT id, name FROM users WHERE id = $1",
      [1],
    );
    expect(res.rows).toEqual([{ id: 1, name: "bunest" }]);
    expect(res.affectedRows).toBe(1);
    expect(calls[0]!.url).toBe("https://ep-cool.aws.neon.tech/sql");
    expect(calls[0]!.headers["Neon-Connection-String"]).toBe(
      "postgres://user:pass@ep-cool.aws.neon.tech/neondb",
    );
    expect(calls[0]!.body).toEqual({
      query: "SELECT id, name FROM users WHERE id = $1",
      params: [1],
    });
  });
});
