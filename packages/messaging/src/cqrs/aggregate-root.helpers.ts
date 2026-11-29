import type { ApplyEventOptions, IEvent } from "./interfaces";

export interface ApplyAggregateEventContext<
  EventBase extends IEvent,
  T extends EventBase,
> {
  readonly autoCommit: boolean;
  readonly events: EventBase[];
  readonly getEventHandler: (event: T) => ((event: T) => void) | undefined;
  readonly publish: (event: T) => Promise<void> | unknown;
}

/**
 * Applies a domain event to an aggregate instance: invokes `on<EventName>()` unless skipped,
 * then either publishes immediately (when `autoCommit` is enabled) or buffers the event.
 */
export function applyAggregateEvent<
  EventBase extends IEvent,
  T extends EventBase = EventBase,
>(
  target: object,
  event: T,
  optionsOrIsFromHistory: boolean | ApplyEventOptions,
  context: ApplyAggregateEventContext<EventBase, T>,
): void {
  const fromHistory =
    typeof optionsOrIsFromHistory === "boolean"
      ? optionsOrIsFromHistory
      : (optionsOrIsFromHistory.fromHistory ?? false);
  const skipHandler =
    typeof optionsOrIsFromHistory === "boolean"
      ? false
      : (optionsOrIsFromHistory.skipHandler ?? false);

  // Apply internal state mutation BEFORE publishing/buffering so autoCommit
  // subscribers always observe the updated aggregate state.
  if (!skipHandler) {
    const handler = context.getEventHandler(event);
    if (handler) {
      handler.call(target, event);
    }
  }

  if (!fromHistory) {
    if (context.autoCommit) {
      void context.publish(event);
    } else {
      context.events.push(event);
    }
  }
}

export async function publishAllAggregateEvents<
  EventBase extends IEvent,
  T extends EventBase = EventBase,
>(
  events: readonly T[],
  publish: (event: T, dispatcherContext?: unknown) => Promise<void> | unknown,
  dispatcherContext?: unknown,
): Promise<void> {
  for (const event of events) {
    await publish(event, dispatcherContext);
  }
}

export function resolveAggregateEventHandler<
  EventBase extends IEvent,
  T extends EventBase = EventBase,
>(
  target: object,
  event: T,
  getEventName: (event: unknown) => string,
): ((event: T) => void) | undefined {
  const eventName = getEventName(event);
  if (!eventName) {
    return undefined;
  }
  const handler = (target as Record<string, unknown>)[`on${eventName}`];
  return typeof handler === "function"
    ? (handler as (event: T) => void)
    : undefined;
}

export function resolveAggregateEventName(event: unknown): string {
  if (!event || typeof event !== "object") {
    return "";
  }
  const proto = Object.getPrototypeOf(event) as {
    constructor?: Function;
  } | null;
  const ctor = (event as { constructor?: Function }).constructor;
  return proto?.constructor?.name ?? ctor?.name ?? "";
}
