import { Body, Controller, Get, Param, Post } from "@bunest/core";
import { CommandBus, QueryBus } from "@bunest/messaging/cqrs";
import { KillDragonCommand } from "./commands/kill-dragon.command";
import { HeroEventJournal } from "./events/hero-event-journal.service";
import { GetHeroesQuery } from "./queries/get-heroes.query";

@Controller("/hero", { tag: "hero" })
export class HeroesGameController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly journal: HeroEventJournal,
  ) {}

  @Post(":id/kill", { summary: "Dispatch a KillDragonCommand for a hero" })
  async killDragon(
    @Param("id") id: string,
    @Body() body: { dragonId: string },
  ) {
    return this.commandBus.execute(new KillDragonCommand(id, body.dragonId));
  }

  @Get({ summary: "List all heroes via QueryBus" })
  async findAll() {
    return this.queryBus.execute(new GetHeroesQuery());
  }

  @Get("events", { summary: "Read recorded domain event journal entries" })
  getEventJournal(): string[] {
    return [...this.journal.entries];
  }
}
