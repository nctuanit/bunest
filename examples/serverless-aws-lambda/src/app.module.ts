import { Module } from "@bunest/core";
import { QueueModule, ScheduleModule } from "@bunest/jobs/serverless";
import { OrdersModule } from "./orders/orders.module";

@Module({
  imports: [
    ScheduleModule.forRoot({ mode: "serverless" }),
    QueueModule.forRoot({ mode: "serverless" }),
    OrdersModule,
  ],
})
export class AppModule {}
