import { describe, expect, it } from "bun:test";
import vercel, { GET, POST, handleCron } from "../api/index";

describe("examples/serverless-vercel", () => {
  it("handles GET, POST, and authenticated CRON_SECRET triggers", async () => {
    const prevSecret = Bun.env.CRON_SECRET;
    Bun.env.CRON_SECRET = "super-secret-cron-token";
    try {
      const helloRes = await GET(new Request("https://app.vercel.app/api/hello"));
      expect(helloRes.status).toBe(200);
      expect(await helloRes.json()).toEqual({
        runtime: "vercel-bun",
        digestsSent: 0,
      });

      const echoRes = await POST(
        new Request("https://app.vercel.app/api/echo", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ hello: "bun" }),
        }),
      );
      expect(echoRes.status).toBe(201);
      expect(await echoRes.json()).toEqual({ received: { hello: "bun" } });

      // Unauthorized cron request -> 401
      const unauth = await handleCron(
        new Request("https://app.vercel.app/api/cron?job=daily-digest"),
      );
      expect(unauth.status).toBe(401);

      // Authorized cron request -> 200 and dispatches @Cron("0 2 * * *", { name: "daily-digest" })
      const okCron = await handleCron(
        new Request("https://app.vercel.app/api/cron?job=daily-digest", {
          headers: { authorization: "Bearer super-secret-cron-token" },
        }),
      );
      expect(okCron.status).toBe(200);

      const afterRes = await vercel.fetch(
        new Request("https://app.vercel.app/api/hello"),
      );
      expect(await afterRes.json()).toEqual({
        runtime: "vercel-bun",
        digestsSent: 1,
      });
    } finally {
      if (prevSecret === undefined) delete Bun.env.CRON_SECRET;
      else Bun.env.CRON_SECRET = prevSecret;
    }
  });
});
