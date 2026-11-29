import { Module } from "@bunest/core";
import { QueueModule } from "@bunest/jobs/serverless";
import { OrdersController } from "./orders.controller";
import { OrdersQueueProcessor } from "./orders-queue.processor";
import { OrdersStoreService } from "./orders-store.service";

@Module({
  imports: [QueueModule.registerQueue({ name: "orders-queue" })],
  controllers: [OrdersController],
  providers: [OrdersStoreService, OrdersQueueProcessor],
  exports: [OrdersStoreService],
})
export class OrdersModule {}
