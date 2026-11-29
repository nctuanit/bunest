# Auth JWT + SQLite (`auth-jwt-sqlite`)

End-to-end authentication, authorization, and persistence example using `@bunest/security`, `@bunest/orm` (SQLite), and `@bunest/validation`:

- **Authentication**: Argon2id password hashing (`PasswordService`) and HS256 JWT issuance/verification (`SecurityModule.forRoot`)
- **RBAC & Security**: Global guards (`JwtAuthGuard`, `RolesGuard`, `ThrottlerGuard`), `@Public()`, `@Roles("admin")`, `@CurrentUser()`, and security response headers
- **SQLite ORM & Transactions**: Automatic SQL migrations (`src/database/auth.migrations.ts`), declarative repositories (`UserRepository`, `TaskRepository`), `@Query(...)` queries, and `@Transactional()` atomic commits/rollbacks
- **Validation**: Single-decorator `@Prop(...)` DTOs (`src/auth/dto/`, `src/tasks/dto/`) enforced via global `ValidationPipe`

## Endpoints

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | Register a user with Argon2id password hash |
| `POST` | `/auth/login` | Public | Sign in and receive a JWT `accessToken` |
| `GET` | `/auth/me` | Authenticated | Return current JWT user claims |
| `POST` | `/tasks` | Authenticated | Create a task and audit record in a transaction |
| `GET` | `/tasks` | Authenticated | List tasks owned by the current user |
| `GET` | `/admin/stats` | `admin` role | Return user/task/audit counts and applied migrations |

## Run

```bash
bun run --cwd examples/auth-jwt-sqlite dev
bun run --cwd examples/auth-jwt-sqlite test
bun run --cwd examples/auth-jwt-sqlite typecheck
```
