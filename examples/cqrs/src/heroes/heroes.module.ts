import { Module } from "@bunest/core";
import { DropAncientItemHandler } from "./commands/drop-ancient-item.handler";
import { KillDragonHandler } from "./commands/kill-dragon.handler";
import { HeroEventJournal } from "./events/hero-event-journal.service";
import { HeroFoundItemHandler } from "./events/hero-found-item.handler";
import { HeroKilledDragonHandler } from "./events/hero-killed-dragon.handler";
import { HeroesGameController } from "./heroes.controller";
import { GetHeroesHandler } from "./queries/get-heroes.handler";
import { HeroRepository } from "./repository/hero.repository";
import { HeroesGameSagas } from "./sagas/heroes.sagas";

@Module({
  controllers: [HeroesGameController],
  providers: [
    HeroRepository,
    HeroEventJournal,
    KillDragonHandler,
    DropAncientItemHandler,
    HeroKilledDragonHandler,
    HeroFoundItemHandler,
    GetHeroesHandler,
    HeroesGameSagas,
  ],
})
export class HeroesGameModule {}
