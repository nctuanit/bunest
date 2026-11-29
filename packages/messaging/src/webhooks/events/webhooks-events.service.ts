import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type Subscribable,
} from "@bunest/core";
import { BroadcastEventSubject } from "../../shared/broadcast-event-subject";
import type { WebhooksEvent } from "./webhooks-events.interface";
import { channels } from "./webhooks.channels";

/**
 * The package's events in this application, for metrics and alerting. Every event is also
 * published on its `node:diagnostics_channel` channel (`nestjs:webhooks:<type>`).
 *
 * Exposes zero-RxJS `Subscribable<WebhooksEvent> & AsyncIterable<WebhooksEvent>` stream
 * (`events$`) per ADR-008.
 */
@Injectable()
export class WebhooksEvents implements OnApplicationShutdown {
  private readonly logger = new Logger("Webhooks");
  private closed = false;
  private readonly subject = new BroadcastEventSubject<WebhooksEvent>(
    this.logger,
    {
      formatNextError: (value) =>
        `A subscriber to the "${value.type}" events threw`,
      completeErrorMessage: "A subscriber completion handler threw",
    },
  );
  readonly events$: Subscribable<WebhooksEvent> & AsyncIterable<WebhooksEvent> =
    this.subject.asSubscribable();

  /** Called by the worker and the verifier. */
  emit(event: WebhooksEvent): void {
    if (this.closed) {
      return;
    }
    const target = channels[event.type];
    if (target.hasSubscribers) {
      target.publish(event);
    }
    this.subject.next(event);
  }

  // After onModuleDestroy, where the worker drains and may still emit.
  onApplicationShutdown(): void {
    this.closed = true;
    this.subject.complete();
  }
}
