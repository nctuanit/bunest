import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Test, type TestClient, type TestingModule } from "@bunest/testing";
import { configureStarterApp } from "../src/app.config";
import { AppModule } from "../src/app.module";

interface BrandResponse {
  id: number;
  name: string;
  country: string;
  shoes: Array<{ id: number; sku: string }>;
}

interface ShoeResponse {
  id: number;
  sku: string;
  name: string;
  price: number;
  stock: number;
  brand: { id: number; name: string };
}

interface ShoeSearchResponse {
  sku: string;
  brandName: string;
}

interface OrderResponse {
  id: number;
  orderCode: string;
  totalAmount: number;
  status: string;
  items: Array<{
    quantity: number;
    shoe: { sku: string; brand: { name: string } };
  }>;
}

describe("Bunest Starter Example (Sneaker Store E2E)", () => {
  let moduleRef: TestingModule;
  let client: TestClient;

  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = moduleRef.createBunestApplication();
    configureStarterApp(app);
    await app.init();
    client = moduleRef.createTestClient(app);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it("responds to GET /health with status and runtime metadata", async () => {
    const res = await client.get("/health");
    res.expectStatus(200);
    const body = await res.json<{ status: string; app: string; runtime: string }>();
    expect(body.status).toBe("ok");
    expect(body.app).toBe("Bunest Sneaker Store");
    expect(body.runtime).toContain("Bun");
  });

  it("loads seeded Brand <-> Shoe relations and supports JOIN search via @Query", async () => {
    const brandsRes = await client.get("/brands");
    brandsRes.expectStatus(200);
    const brands = await brandsRes.json<BrandResponse[]>();
    expect(brands).toHaveLength(5);

    const nike = brands.find((b) => b.name === "Nike");
    expect(nike).toBeDefined();
    expect(nike?.shoes.map((s) => s.sku)).toEqual(["NIKE-AF1-42"]);

    const shoesRes = await client.get("/shoes");
    shoesRes.expectStatus(200);
    const shoes = await shoesRes.json<ShoeResponse[]>();
    expect(shoes).toHaveLength(5);
    expect(shoes[0]?.brand.name).toBeTruthy();

    const searchRes = await client.get("/shoes?q=Nike&maxPrice=150");
    searchRes.expectStatus(200);
    const matches = await searchRes.json<ShoeSearchResponse[]>();
    expect(matches.map((s) => s.sku)).toEqual(["NIKE-AF1-42"]);
    expect(matches[0]?.brandName).toBe("Nike");
  });

  it("supports creating, updating, and deleting shoes with 204 No Content", async () => {
    const brands = await (await client.get("/brands")).json<BrandResponse[]>();
    const nike = brands.find((b) => b.name === "Nike");
    expect(nike).toBeDefined();
    if (!nike) throw new Error("Expected seeded Nike brand");

    const createRes = await client.post("/shoes", {
      json: {
        sku: "JORDAN-1-42",
        name: "Air Jordan 1 Retro High OG",
        brandId: nike.id,
        category: "Basketball",
        size: 42,
        price: 185,
        stock: 4,
      },
    });
    createRes.expectStatus(201);
    const created = await createRes.json<ShoeResponse>();
    expect(created.brand.name).toBe("Nike");
    expect(created.price).toBe(185);

    const patchRes = await client.patch(`/shoes/${created.id}`, {
      json: { price: 175 },
    });
    patchRes.expectStatus(200);
    const updated = await patchRes.json<ShoeResponse>();
    expect(updated.price).toBe(175);

    const deleteRes = await client.delete(`/shoes/${created.id}`);
    deleteRes.expectStatus(204);

    const missingRes = await client.get(`/shoes/${created.id}`);
    missingRes.expectStatus(404);
  });

  it("enforces @Prop() validation and forbids unknown properties", async () => {
    const badBrandRes = await client.post("/brands", {
      json: { name: "", country: "USA", unexpected: true },
    });
    badBrandRes.expectStatus(400);

    const badOrderRes = await client.post("/orders", {
      json: {
        customerName: "Alice Johnson",
        customerPhone: "+1-555-0100",
        items: [],
      },
    });
    badOrderRes.expectStatus(400);

    const badNestedRes = await client.post("/orders", {
      json: {
        customerName: "Alice Johnson",
        customerPhone: "+1-555-0100",
        items: [{ shoeId: 1, quantity: 0 }],
      },
    });
    badNestedRes.expectStatus(400);
  });

  it("places multi-item transactional orders, rolls back on insufficient stock, and computes sales stats", async () => {
    const brands = await (await client.get("/brands")).json<BrandResponse[]>();
    const nike = brands.find((b) => b.name === "Nike");
    if (!nike) throw new Error("Expected seeded Nike brand");

    const shoes = await (await client.get("/shoes")).json<ShoeResponse[]>();
    const af1 = shoes.find((s) => s.sku === "NIKE-AF1-42");
    if (!af1) throw new Error("Expected seeded NIKE-AF1-42 shoe");

    const limitedRes = await client.post("/shoes", {
      json: {
        sku: "JORDAN-1-42",
        name: "Air Jordan 1 Retro High OG",
        brandId: nike.id,
        category: "Basketball",
        size: 42,
        price: 180,
        stock: 3,
      },
    });
    limitedRes.expectStatus(201);
    const jordan = await limitedRes.json<ShoeResponse>();

    // Place multi-item order (Order -> OrderItem -> Shoe -> Brand)
    const orderRes = await client.post("/orders", {
      json: {
        customerName: "Alice Johnson",
        customerPhone: "+1-555-0100",
        items: [
          { shoeId: jordan.id, quantity: 2 },
          { shoeId: af1.id, quantity: 1 },
        ],
      },
    });
    orderRes.expectStatus(201);
    const order = await orderRes.json<OrderResponse>();
    expect(order.orderCode).toMatch(/^SNK-/);
    expect(order.totalAmount).toBe(180 * 2 + 120);
    expect(order.items).toHaveLength(2);
    expect(order.items[0]?.shoe.brand.name).toBe("Nike");

    // Verify stock decremented for both items (Jordan: 3 -> 1, AF1: 15 -> 14)
    const afterJordan = await (await client.get(`/shoes/${jordan.id}`)).json<ShoeResponse>();
    expect(afterJordan.stock).toBe(1);

    // Ordering beyond remaining stock rolls back the entire transaction
    const outOfStockRes = await client.post("/orders", {
      json: {
        customerName: "Bob Smith",
        customerPhone: "+1-555-0199",
        items: [
          { shoeId: af1.id, quantity: 1 },
          { shoeId: jordan.id, quantity: 2 },
        ],
      },
    });
    outOfStockRes.expectStatus(400);

    // AF1 stock MUST still be 14 (rolled back!)
    const afterRollbackAf1 = await (await client.get(`/shoes/${af1.id}`)).json<ShoeResponse>();
    expect(afterRollbackAf1.stock).toBe(14);

    // Confirm order & verify aggregated sales summary
    const statusRes = await client.patch(`/orders/${order.id}/status`, {
      json: { status: "CONFIRMED" },
    });
    statusRes.expectStatus(200);
    const confirmed = await statusRes.json<OrderResponse>();
    expect(confirmed.status).toBe("CONFIRMED");

    const statsRes = await client.get("/orders/stats");
    statsRes.expectStatus(200);
    expect(await statsRes.json()).toEqual({
      totalOrders: 1,
      totalPairsSold: 3,
      totalRevenue: 180 * 2 + 120,
    });
  });
});
