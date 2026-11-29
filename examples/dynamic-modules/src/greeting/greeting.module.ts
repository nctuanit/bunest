import { Module } from "@bunest/core";
import { ConfigurableModuleClass } from "./greeting.module-definition";
import { GreetingService } from "./greeting.service";

@Module({
  providers: [GreetingService],
  exports: [GreetingService],
})
export class GreetingModule extends ConfigurableModuleClass {}
