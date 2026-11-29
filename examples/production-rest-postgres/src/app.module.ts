import { Module, type DynamicModule } from "@bunest/core";
import { OrmModule } from "@bunest/orm";
import { APP_CONFIG, type AppConfig } from "./config/config";
import { HealthController } from "./health/health.controller";
import { HealthService } from "./health/health.service";
import { ItemEntity } from "./items/item.entity";
import { ItemRepository } from "./items/item.repository";
import { ItemsController } from "./items/items.controller";
import { ItemsService } from "./items/items.service";
import { MetricsController } from "./metrics/metrics.controller";
import { MetricsService } from "./metrics/metrics.service";
import { RequestTelemetryInterceptor } from "./telemetry/request-telemetry.interceptor";

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        OrmModule.forRoot({
          type: "postgres",
          url: config.databaseUrl,
          entities: [ItemEntity],
          synchronize: false,
          max: config.dbPoolMax,
          connectionTimeout: config.dbConnectionTimeoutSec,
          idleTimeout: config.dbIdleTimeoutSec,
          applicationName: "bunest-production-rest-postgres",
        }),
        OrmModule.forFeature([ItemRepository]),
      ],
      controllers: [ItemsController, HealthController, MetricsController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        ItemsService,
        HealthService,
        MetricsService,
        RequestTelemetryInterceptor,
      ],
      exports: [ItemsService, HealthService, MetricsService],
    };
  }
}
