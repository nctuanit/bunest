# Bunest Playground (`@bunest/playground`)

Interactive all-in-one Bunest showcase combining unified decorators, declarative SQLite ORM repositories, DTO validation, OpenAPI Swagger UI, health probes, Prometheus metrics, tracing, and Devtools DI graph inspection.

## Features Demonstrated

- **Unified HTTP & OpenAPI decorators** (`@bunest/core`): `@Controller("/todos", { tag: "todos" })`, `@Get`, `@Post`, `@Patch`, `@Delete` with inline summaries and status codes.
- **Decorator-first entity & repository** (`@bunest/orm`): `@Entity` + `@Column` on in-memory SQLite (`synchronize: true`), `CrudRepository` derived finders, and `@Query(...)` custom SQL fields.
- **Single-decorator DTO validation** (`@bunest/validation`): `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) with `@Prop(...)`.
- **OpenAPI 3.1 UI** (`@bunest/swagger`): Interactive Swagger UI mounted at `/docs`.
- **Observability & Devtools** (`@bunest/observability`): Tracing (`@Span`), liveness/readiness probes (`/health`, `/ready`), Prometheus metrics (`/metrics`), and DI graph (`/_devtools/graph`).

## Endpoints

| Endpoint | Description |
| --- | --- |
| `GET /todos` | List all todos |
| `GET /todos/template` | Return default todo template |
| `GET /todos/:id` | Get a todo by numeric ID |
| `POST /todos` | Create a new todo |
| `PATCH /todos/:id` | Update a todo |
| `DELETE /todos/:id` | Delete a todo (`204 No Content`) |
| `GET /docs` | Interactive Swagger UI |
| `GET /health` · `GET /ready` | Liveness and readiness probes |
| `GET /metrics` | Prometheus metrics exposition |
| `GET /_devtools/graph` | Devtools DI & module graph |

## Commands

```bash
# Run in watch mode (default port 3000, override with PORT)
bun run --cwd apps/playground dev

# Run once without watch mode
bun run --cwd apps/playground start

# Typecheck
bun run --cwd apps/playground typecheck

# Run tests
bun test apps/playground
```
