import { Module, resolve, type DynamicModule } from "@bunest/core";
import { ConfigModule } from "@bunest/core/config";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { featureConfig } from "./config/feature.config";
import { EnvConfigModule } from "./env-config/env-config.module";
import { GreetingModule } from "./greeting/greeting.module";

export const DEFAULT_CONFIG_DIR = resolve(import.meta.dir, "..", "config");

@Module({
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  static forEnv(envName: string = "development"): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [featureConfig],
        }),
        EnvConfigModule.register({
          folder: DEFAULT_CONFIG_DIR,
          envName,
        }),
        GreetingModule.forRoot({
          prefix: envName === "production" ? "Welcome" : "Hi",
          excited: true,
          isGlobal: true,
        }),
      ],
    };
  }
}
