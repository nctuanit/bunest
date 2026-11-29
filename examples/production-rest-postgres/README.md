# Production REST API with PostgreSQL (`production-rest-postgres`)

Production-oriented reference REST API using `@bunest/core`, `@bunest/orm` (PostgreSQL), and `@bunest/validation`:

- **PostgreSQL & Expand-and-Contract Migrations (`src/database/`)**: Standalone migration runner (`src/database/migrate.ts`), additive SQL migrations (`src/database/migrations.ts`), and declarative `ItemRepository` with `@Query(...)` queries
- **Validated Items API (`src/items/`)**: Single-decorator `@Prop(...)` DTO (`src/items/dto/create-item.dto.ts`), global `ValidationPipe`, and transactional atomic operations
- **Health & Readiness Probes (`src/health/`)**: Independent `GET /live` and PostgreSQL-backed `GET /ready` (flips to `503` on DB outage or during shutdown draining)
- **Prometheus Metrics & Request Telemetry (`src/metrics/`, `src/telemetry/`)**: `GET /metrics` (optional Bearer token), rolling p95/p99 latency, event-loop lag, RSS, in-flight draining, and structured JSON logs with secret redaction (`src/config/config.ts`)
- **Graceful Shutdown & Deployment (`src/main.ts`, `Dockerfile`, `deploy/`)**: `SIGTERM`/`SIGINT` readiness delay + in-flight request draining, multi-stage Alpine Dockerfile, Caddy + Docker Compose stack, and zero-downtime rollback script (`deploy/rollback.sh`)

## Run

```bash
# Unit tests (no PostgreSQL required)
bun run --cwd examples/production-rest-postgres test
bun run --cwd examples/production-rest-postgres typecheck

# Local dev / migrations against PostgreSQL
DATABASE_URL=postgres://user:pass@127.0.0.1:5432/bunest_prod bun run --cwd examples/production-rest-postgres migrate
DATABASE_URL=postgres://user:pass@127.0.0.1:5432/bunest_prod bun run --cwd examples/production-rest-postgres dev

# Build standalone Bun bundles (dist/main.js & dist/migrate.js)
bun run --cwd examples/production-rest-postgres build

# Full PostgreSQL smoke & load tests
DATABASE_ADMIN_URL=postgres://user:pass@127.0.0.1:5432/postgres bun run --cwd examples/production-rest-postgres smoke:postgres
bun run --cwd examples/production-rest-postgres load --url=http://127.0.0.1:3000 --duration=10s --concurrency=10
```
