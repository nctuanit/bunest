# CQRS — Heroes & Dragons (`cqrs`)

Bunest counterpart of NestJS's official **CQRS** recipe (`CommandBus`, `QueryBus`, `EventBus`, `AggregateRoot`, `EventPublisher`, and `@Saga()`), powered by `@bunest/messaging/cqrs` with native `async`/`await` (no RxJS):

- **Commands (`src/heroes/commands/`)**: `KillDragonCommand` / `KillDragonHandler` and `DropAncientItemCommand` / `DropAncientItemHandler`
- **Queries (`src/heroes/queries/`)**: `GetHeroesQuery` / `GetHeroesHandler`
- **AggregateRoot & Events (`src/heroes/models/`, `src/heroes/events/`)**: `Hero` applies `HeroKilledDragonEvent` & `HeroFoundItemEvent` and commits via `EventPublisher` into `HeroEventJournal`
- **Saga (`src/heroes/sagas/`)**: `HeroesGameSagas` (`@Saga()`) reacts to `HeroKilledDragonEvent` and dispatches `DropAncientItemCommand` automatically

## Run

```bash
bun run --cwd examples/cqrs dev
bun run --cwd examples/cqrs test
```
