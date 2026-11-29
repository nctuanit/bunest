import { describe, expect, it } from "bun:test";
import { Test } from "@bunest/testing";
import { configureRestCrudApp } from "../src/app.config";
import { AppModule } from "../src/app.module";
import { UsersService, type UserRecord } from "../src/users/users.service";

describe("REST CRUD Example (E2E)", () => {
  it("executes full Users CRUD, DTO ValidationPipe 400 checks, 404 filter, and OpenAPI /docs-json", async () => {
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = mod.createBunestApplication();
    configureRestCrudApp(app);
    const client = mod.createTestClient(app);
    await app.init();

    try {
      const usersService = mod.get(UsersService);

      // 1. Invalid DTO -> 400 with normalized validation details; handler MUST NOT be invoked
      const invalidRes = await client.post("/users", {
        json: {
          name: "A",
          email: "not-an-email",
          age: 5,
          unknownField: "evil",
        },
      });
      expect(invalidRes.status).toBe(400);
      const invalidBody = (await invalidRes.json()) as {
        statusCode: number;
        path: string;
        details?: unknown[];
      };
      expect(invalidBody.statusCode).toBe(400);
      expect(invalidBody.path).toBe("/users");
      expect(Array.isArray(invalidBody.details)).toBe(true);
      expect(invalidBody.details!.length).toBeGreaterThan(0);
      expect(usersService.createInvocations).toBe(0);

      // 2. POST /users -> 201
      const createdRes = await client.post("/users", {
        json: { name: "Ada Lovelace", email: "ada@bunest.dev", age: 36 },
      });
      expect(createdRes.status).toBe(201);
      const created = (await createdRes.json()) as UserRecord;
      expect(created.id).toBe("usr_1");
      expect(created.name).toBe("Ada Lovelace");
      expect(created.email).toBe("ada@bunest.dev");
      expect(created.age).toBe(36);

      // 3. GET /users -> 200
      const listRes = await client.get("/users");
      expect(listRes.status).toBe(200);
      expect(await listRes.json()).toHaveLength(1);

      // 4. GET /users/:id -> 200
      const getRes = await client.get(`/users/${created.id}`);
      expect(getRes.status).toBe(200);
      expect(((await getRes.json()) as UserRecord).email).toBe(
        "ada@bunest.dev",
      );

      // 5. PATCH /users/:id -> 200
      const patchRes = await client.patch(`/users/${created.id}`, {
        json: { name: "Augusta Ada", age: 37 },
      });
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as UserRecord;
      expect(patched.name).toBe("Augusta Ada");
      expect(patched.age).toBe(37);

      // 6. DELETE /users/:id -> 204
      const delRes = await client.delete(`/users/${created.id}`);
      expect(delRes.status).toBe(204);

      // 7. GET deleted user -> 404 formatted by ApiExceptionFilter
      const missingRes = await client.get(`/users/${created.id}`);
      expect(missingRes.status).toBe(404);
      const missingBody = (await missingRes.json()) as {
        statusCode: number;
        path: string;
      };
      expect(missingBody.statusCode).toBe(404);
      expect(missingBody.path).toBe(`/users/${created.id}`);

      // 8. Swagger OpenAPI 3.1 document at /docs-json & UI at /docs
      const openApiRes = await client.get("/docs-json");
      expect(openApiRes.status).toBe(200);
      const doc = (await openApiRes.json()) as {
        openapi: string;
        info: { title: string };
        paths: Record<string, any>;
        components?: { schemas?: Record<string, any> };
      };
      expect(doc.openapi).toBe("3.1.0");
      expect(doc.info.title).toBe("Bunest REST CRUD API");
      expect(doc.paths["/users"]?.post).toMatchObject({
        tags: ["users"],
        summary: "Create a new user",
      });
      expect(doc.paths["/users"]?.post?.responses?.["201"]?.description).toBe(
        "User created successfully",
      );
      expect(doc.paths["/users"]?.post?.responses?.["400"]?.description).toBe(
        "DTO validation failed",
      );
      expect(doc.paths["/users"]?.get).toMatchObject({
        tags: ["users"],
        summary: "List all users",
      });
      expect(doc.paths["/users"]?.get?.responses?.["200"]?.description).toBe(
        "Array of users",
      );
      expect(doc.paths["/users/{id}"]?.get).toMatchObject({
        tags: ["users"],
        summary: "Get a user by ID",
      });
      expect(
        doc.paths["/users/{id}"]?.get?.responses?.["404"]?.description,
      ).toBe("User not found");
      expect(doc.paths["/users/{id}"]?.patch).toMatchObject({
        tags: ["users"],
        summary: "Update a user by ID",
      });
      expect(doc.paths["/users/{id}"]?.delete).toMatchObject({
        tags: ["users"],
        summary: "Delete a user by ID",
      });
      expect(
        doc.paths["/users/{id}"]?.delete?.responses?.["204"]?.description,
      ).toBe("User deleted");
      expect(doc.components?.schemas?.CreateUserDto?.properties?.name).toMatchObject({
        type: "string",
        minLength: 2,
        example: "Ada Lovelace",
      });
      expect(doc.components?.schemas?.CreateUserDto?.properties?.email).toMatchObject({
        type: "string",
        format: "email",
        example: "ada@bunest.dev",
      });
      expect(doc.components?.schemas?.CreateUserDto?.properties?.age).toMatchObject({
        example: 36,
        minimum: 13,
        maximum: 150,
      });
      expect(doc.components?.schemas?.UpdateUserDto?.properties?.name).toBeDefined();
      expect(doc.components?.schemas?.UpdateUserDto?.required).toBeUndefined();

      const htmlRes = await client.get("/docs");
      expect(htmlRes.status).toBe(200);
      expect(await htmlRes.text()).toContain("Bunest REST CRUD API");
    } finally {
      await app.close();
    }
  });
});
