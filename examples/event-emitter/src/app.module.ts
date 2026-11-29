import { Module } from "@bunest/core";
import { EventEmitterModule } from "@bunest/messaging/events";
import { OrdersModule } from "./orders/orders.module";

@Module({
  imports: [
    EventEmitterModule.forRoot({
      wildcard: true,
      global: true,
    }),
    OrdersModule,
  ],
})
export class AppModule {}
