import { Module } from "@bunest/core";
import { QueueModule } from "@bunest/jobs/queues";
import { OrmModule } from "@bunest/orm";
import { CreateOrderHandler } from "./create-order.handler";
import { OrderEventAuditListener } from "./order-event-audit.listener";
import { OrderRepository } from "./order.repository";
import { OrdersController } from "./orders.controller";
import { OrdersProcessor } from "./orders.processor";
import { OrdersService } from "./orders.service";

@Module({
  imports: [
    OrmModule.forFeature([OrderRepository]),
    QueueModule.registerQueue({
      name: "orders",
      concurrency: 2,
    }),
  ],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    CreateOrderHandler,
    OrdersProcessor,
    OrderEventAuditListener,
  ],
})
export class OrdersModule {}
