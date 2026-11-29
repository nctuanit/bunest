import { ConfigurableModuleBuilder } from "@bunest/core";

export interface GreetingModuleOptions {
  readonly prefix: string;
  readonly excited?: boolean;
}

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder<GreetingModuleOptions>({
    moduleName: "Greeting",
  })
    .setClassMethodName("forRoot")
    .setExtras({ isGlobal: false }, (definition, extras) => ({
      ...definition,
      global: extras.isGlobal,
    }))
    .build();
