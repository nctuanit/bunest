import { Injectable } from "@bunest/core";

@Injectable()
export class HeroEventJournal {
  public readonly entries: string[] = [];
}
