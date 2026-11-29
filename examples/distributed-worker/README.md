# Distributed Worker (CQRS + SQLite + Queues + Events + W3C Tracing)

End-to-end distributed order processing pipeline with **zero external runtime dependencies**:

- **HTTP & CQRS (`@bunest/core`, `@bunest/messaging/cqrs`)**: `OrdersController` dispatches `CreateOrderCommand` to `CreateOrderHandler`
- **SQLite Persistence (`@bunest/orm`)**: `OrderEntity`, `ORDER_MIGRATIONS`, and declarative `OrderRepository` (`@Query` property syntax)
- **Background Queue Retries (`@bunest/jobs/queues`)**: `OrdersProcessor` retries transient failures and marks orders as processed
- **Domain Events (`@bunest/messaging/events`)**: `@EmitEvent("order.processed")` notifies `OrderEventAuditListener`
- **Observability (`@bunest/observability`)**: Single W3C `traceparent` propagated across HTTP -> DB `@Span` -> Queue retry `@Span`, plus `/health`, `/ready`, and Prometheus `/metrics`

## Run

```bash
bun run --cwd examples/distributed-worker dev
bun run --cwd examples/distributed-worker test
```
