import { Module, type DynamicModule } from "@bunest/core";
import { MemoryQueueDriver, QueueModule } from "@bunest/jobs/queues";
import { CqrsModule } from "@bunest/messaging/cqrs";
import { EventEmitterModule } from "@bunest/messaging/events";
import {
  InMemorySpanExporter,
  ObservabilityModule,
} from "@bunest/observability";
import { OrmModule } from "@bunest/orm";
import { ORDER_MIGRATIONS } from "./orders/order.migrations";
import { OrdersModule } from "./orders/orders.module";

export interface DistributedWorkerModuleOptions {
  readonly exporter?: InMemorySpanExporter;
}

@Module({})
export class AppModule {
  static register(
    options: DistributedWorkerModuleOptions = {},
  ): DynamicModule {
    const exporter = options.exporter ?? new InMemorySpanExporter();

    return {
      module: AppModule,
      imports: [
        ObservabilityModule.forRoot({
          tracing: {
            serviceName: "bunest-distributed-worker",
            exporter,
            registerGlobalInterceptor: true,
            global: true,
          },
          metrics: {
            path: "/metrics",
            registerGlobalInterceptor: true,
            global: true,
          },
          health: {
            livenessPath: "/health",
            readinessPath: "/ready",
            global: true,
          },
        }),
        OrmModule.forRoot({
          type: "sqlite",
          database: ":memory:",
          migrations: ORDER_MIGRATIONS,
          autoMigrate: true,
        }),
        EventEmitterModule.forRoot({ global: true }),
        CqrsModule.forRoot({ global: true }),
        QueueModule.forRoot({
          driver: new MemoryQueueDriver(),
          global: true,
        }),
        OrdersModule,
      ],
    };
  }
}
