import { EventsHandler, type IEventHandler } from "@bunest/messaging/cqrs";
import { HeroEventJournal } from "./hero-event-journal.service";
import { HeroFoundItemEvent } from "./hero-found-item.event";

@EventsHandler(HeroFoundItemEvent)
export class HeroFoundItemHandler implements IEventHandler<HeroFoundItemEvent> {
  constructor(private readonly journal: HeroEventJournal) {}

  handle(event: HeroFoundItemEvent): void {
    this.journal.entries.push(
      `Hero ${event.heroId} obtained ${event.itemId}`,
    );
  }
}
