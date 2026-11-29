import {
  applyAggregateEvent,
  publishAllAggregateEvents,
  resolveAggregateEventHandler,
  resolveAggregateEventName,
} from "./aggregate-root.helpers";
import type { ApplyEventOptions, IAggregateRoot, IEvent } from "./interfaces";

export type { ApplyEventOptions };

/**
 * Domain aggregate base class buffering uncommitted domain events until `commit()`
 * dispatches them via `EventPublisher` / `@Publishable()` / `EventBus`.
 */
export abstract class AggregateRoot<
  EventBase extends IEvent = IEvent,
> implements IAggregateRoot<EventBase> {
  private readonly internalEvents: EventBase[] = [];
  private autoCommitEnabled = false;

  set autoCommit(value: boolean) {
    this.autoCommitEnabled = value;
  }

  get autoCommit(): boolean {
    return this.autoCommitEnabled;
  }

  /**
   * Applies a domain event to the aggregate, invoking an optional `on<EventName>()`
   * method and either buffering it (default) or publishing immediately when `autoCommit` is true.
   */
  apply<T extends EventBase = EventBase>(
    event: T,
    isFromHistory?: boolean,
  ): void;
  apply<T extends EventBase = EventBase>(
    event: T,
    options?: ApplyEventOptions,
  ): void;
  apply<T extends EventBase = EventBase>(
    event: T,
    optionsOrIsFromHistory: boolean | ApplyEventOptions = {},
  ): void {
    applyAggregateEvent(this, event, optionsOrIsFromHistory, {
      autoCommit: this.autoCommitEnabled,
      events: this.internalEvents,
      getEventHandler: (e) => this.getEventHandler(e),
      publish: (e) => this.publish(e),
    });
  }

  /**
   * Publishes all uncommitted events in order and clears the internal buffer.
   */
  commit(dispatcherContext?: unknown): Promise<void> | any {
    if (dispatcherContext === undefined) {
      const result = this.publishAll(this.internalEvents);
      this.internalEvents.length = 0;
      return result;
    }
    const events = [...this.internalEvents];
    const result = this.publishAll(events, dispatcherContext);
    this.internalEvents.length = 0;
    return result;
  }

  /**
   * Discards all buffered uncommitted events without publishing.
   */
  uncommit(): void {
    this.internalEvents.length = 0;
  }

  /**
   * Returns the internal array of currently buffered uncommitted events.
   */
  getUncommittedEvents(): EventBase[] {
    return this.internalEvents;
  }

  /**
   * Rehydrates aggregate state by replaying historical events without buffering them.
   */
  loadFromHistory(history: readonly EventBase[]): void {
    for (const event of history) {
      this.apply(event, { fromHistory: true });
    }
  }

  /**
   * Bound by `EventPublisher.mergeObjectContext()`, `mergeClassContext()`, or `@Publishable()`.
   */
  publish<T extends EventBase = EventBase>(
    _event: T,
    _dispatcherContext?: unknown,
  ): Promise<void> | any {
    // No-op until merged with EventPublisher or @Publishable()
  }

  /**
   * Bound by `EventPublisher.mergeObjectContext()`, `mergeClassContext()`, or `@Publishable()`.
   */
  publishAll<T extends EventBase = EventBase>(
    events: readonly T[],
    dispatcherContext?: unknown,
  ): Promise<void> {
    return publishAllAggregateEvents(
      events,
      (event, ctx) => this.publish(event, ctx),
      dispatcherContext,
    );
  }

  protected getEventHandler<T extends EventBase = EventBase>(
    event: T,
  ): ((event: T) => void) | undefined {
    return resolveAggregateEventHandler(this, event, (e) =>
      this.getEventName(e),
    );
  }

  protected getEventName(event: unknown): string {
    return resolveAggregateEventName(event);
  }
}
