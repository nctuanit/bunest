# REST CRUD API (`rest-crud`)

Flagship Bunest REST CRUD API demonstrating unified route decorators, single-decorator DTO validation, OpenAPI 3.1 documentation, and custom exception formatting:

- **Unified `@Controller` & Route Options**: `@Controller("/users", { tag: "users" })` with inline `summary`, `status`, and `responses` bridged directly to `@bunest/swagger`
- **Single-Decorator DTOs (`@Prop`)**: `CreateUserDto` uses `@Prop(...)` (`@bunest/validation`) with `design:type` inference; `UpdateUserDto` uses `PartialType(CreateUserDto)` (`@bunest/swagger`)
- **Validation & Error Formatting**: Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) and `ApiExceptionFilter` configured in `src/app.config.ts`
- **OpenAPI 3.1**: Interactive UI at `/docs` and JSON spec at `/docs-json`

## Run

```bash
bun run --cwd examples/rest-crud dev
bun run --cwd examples/rest-crud test
bun run --cwd examples/rest-crud typecheck
```
