# Bunest Starter Example (Sneaker Store)

Canonical Bunest starter application showcasing modular REST CRUD, relational SQLite persistence with `@bunest/orm`, declarative `CrudRepository` + `@Query(...)` SQL queries, `@Transactional()` multi-item orders with automatic rollback, and single-decorator `@Prop(...)` DTO validation.

## Entity Relations (`@bunest/orm`)

- `BrandEntity` (`1`) ↔ (`N`) `ShoeEntity` (`@OneToMany` / `@ManyToOne` + `@JoinColumn({ name: "brand_id" })`)
- `OrderEntity` (`1`) ↔ (`N`) `OrderItemEntity` (`@OneToMany(..., { cascade: true })` / `@ManyToOne(..., { onDelete: "CASCADE" })`)
- `OrderItemEntity` (`N`) → (`1`) `ShoeEntity` (`@ManyToOne` + `@JoinColumn({ name: "shoe_id" })`)

## Project Structure

```text
examples/starter/
├── bunest.json
├── bunfig.toml
├── preload.ts
├── src/
│   ├── main.ts
│   ├── app.config.ts
│   ├── app.module.ts
│   ├── health.controller.ts
│   ├── database/
│   │   └── seed.service.ts
│   ├── brands/
│   │   ├── dto/create-brand.dto.ts
│   │   ├── brand.entity.ts
│   │   ├── brand.repository.ts
│   │   ├── brands.controller.ts
│   │   ├── brands.module.ts
│   │   └── brands.service.ts
│   ├── shoes/
│   │   ├── dto/create-shoe.dto.ts
│   │   ├── dto/update-shoe.dto.ts
│   │   ├── shoe.entity.ts
│   │   ├── shoe.repository.ts
│   │   ├── shoes.controller.ts
│   │   ├── shoes.module.ts
│   │   └── shoes.service.ts
│   └── orders/
│       ├── dto/create-order.dto.ts
│       ├── dto/order-item-input.dto.ts
│       ├── dto/update-order-status.dto.ts
│       ├── order-item.entity.ts
│       ├── order.entity.ts
│       ├── order.repository.ts
│       ├── orders.controller.ts
│       ├── orders.module.ts
│       └── orders.service.ts
└── test/
    └── starter.e2e.spec.ts
```

## API Endpoints

- `GET /health` — service health and runtime probe
- `GET /brands`, `GET /brands/:id`, `POST /brands` — brands with related `shoes`
- `GET /shoes`, `GET /shoes/:id`, `POST /shoes`, `PATCH /shoes/:id`, `DELETE /shoes/:id` — sneaker catalog with related `brand` and JOIN search via `@Query(...)` (`?q=`, `?brandId=`, `?category=`, `?minPrice=`, `?maxPrice=`)
- `GET /orders`, `GET /orders/stats`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id/status` — transactional multi-item orders with atomic stock reservation (rolls back automatically if any item is out of stock) and aggregate `@Query(...)` sales summary

## Running

```bash
# Run in development watch mode
bun run --cwd examples/starter dev

# Run directly
bun run --cwd examples/starter start

# Run E2E tests
bun test examples/starter

# Typecheck & static diagnostics
bun run --cwd examples/starter typecheck
bun run --cwd examples/starter check:bunest
```
