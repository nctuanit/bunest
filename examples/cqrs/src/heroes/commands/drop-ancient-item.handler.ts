import {
  CommandHandler,
  EventPublisher,
  type ICommandHandler,
} from "@bunest/messaging/cqrs";
import { HeroRepository } from "../repository/hero.repository";
import { DropAncientItemCommand } from "./drop-ancient-item.command";

@CommandHandler(DropAncientItemCommand)
export class DropAncientItemHandler implements ICommandHandler<
  DropAncientItemCommand,
  void
> {
  constructor(
    private readonly repository: HeroRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(command: DropAncientItemCommand): Promise<void> {
    const hero = this.publisher.mergeObjectContext(
      this.repository.findOneById(command.heroId),
    );
    hero.addItem(command.itemId);
    await hero.commit();
  }
}
