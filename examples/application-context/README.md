# Standalone Application Context (`18-context`)

Bunest counterpart of NestJS's [`sample/18-context`](https://github.com/nestjs/nest/tree/master/sample/18-context):

- **Standalone DI Container**: `BunestFactory.createApplicationContext(AppModule)` with zero HTTP server overhead (ideal for CLIs, seed scripts, and batch workers)
- **Lifecycle Hooks**: `LifecycleRecorderService` (`OnModuleInit`, `OnApplicationBootstrap`, `OnModuleDestroy`, `BeforeApplicationShutdown`)
- **DI Scopes**: `Scope.TRANSIENT` (`TransientTokenService`) and `Scope.REQUEST` (`RequestScopedJobContext`) resolved via `ContextIdFactory.create()` + `ctx.resolve()`
- **Async Context (`ClsModule`)**: `JobRunnerService` propagates `tenantId` and `jobName` across async boundaries using `ClsService`

## Run

```bash
bun run --cwd examples/application-context start
bun run --cwd examples/application-context test
bun run --cwd examples/application-context typecheck
```
