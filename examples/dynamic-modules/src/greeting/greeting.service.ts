import { Inject, Injectable } from "@bunest/core";
import {
  MODULE_OPTIONS_TOKEN,
  type GreetingModuleOptions,
} from "./greeting.module-definition";

@Injectable()
export class GreetingService {
  constructor(
    @Inject(MODULE_OPTIONS_TOKEN)
    private readonly options: GreetingModuleOptions,
  ) {}

  format(target: string): string {
    const suffix = this.options.excited ? "!" : ".";
    return `${this.options.prefix}, ${target}${suffix}`;
  }
}
