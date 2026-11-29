import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type Subscribable,
} from "@bunest/core";
import { BroadcastEventSubject } from "../../shared/broadcast-event-subject";
import type { OutboxEvent } from "./outbox-events.interface";
import { channels } from "./outbox.channels";

/**
 * The relay's events in this application, for metrics and alerting. Every event is also
 * published on its `node:diagnostics_channel` channel (`nestjs:outbox:<type>`), where
 * instrumentation can subscribe without depending on Bunest.
 *
 * Exposes zero-RxJS `Subscribable<OutboxEvent> & AsyncIterable<OutboxEvent>` per ADR-008.
 */
@Injectable()
export class OutboxEvents implements OnApplicationShutdown {
  private readonly logger = new Logger("OutboxEvents");
  private closed = false;
  private readonly subject = new BroadcastEventSubject<OutboxEvent>(
    this.logger,
    {
      formatNextError: () => "Outbox event subscriber threw",
      completeErrorMessage: "Outbox event subscriber completion handler threw",
    },
  );
  readonly events$: Subscribable<OutboxEvent> & AsyncIterable<OutboxEvent> =
    this.subject.asSubscribable();

  emit(event: OutboxEvent): void {
    if (this.closed) {
      return;
    }
    const target = channels[event.type];
    if (target.hasSubscribers) {
      target.publish(event);
    }
    this.subject.next(event);
  }

  // After onModuleDestroy, where the relay drains and may still emit.
  onApplicationShutdown(): void {
    this.closed = true;
    this.subject.complete();
  }
}
