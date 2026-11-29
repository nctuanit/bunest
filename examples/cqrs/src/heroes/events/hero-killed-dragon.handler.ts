import { EventsHandler, type IEventHandler } from "@bunest/messaging/cqrs";
import { HeroEventJournal } from "./hero-event-journal.service";
import { HeroKilledDragonEvent } from "./hero-killed-dragon.event";

@EventsHandler(HeroKilledDragonEvent)
export class HeroKilledDragonHandler implements IEventHandler<HeroKilledDragonEvent> {
  constructor(private readonly journal: HeroEventJournal) {}

  handle(event: HeroKilledDragonEvent): void {
    this.journal.entries.push(
      `Hero ${event.heroId} slew dragon ${event.dragonId}`,
    );
  }
}
