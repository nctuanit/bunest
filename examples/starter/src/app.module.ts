import { Module } from "@bunest/core";
import { OrmModule } from "@bunest/orm";
import { BrandEntity } from "./brands/brand.entity";
import { BrandsModule } from "./brands/brands.module";
import { SeedService } from "./database/seed.service";
import { HealthController } from "./health.controller";
import { OrderItemEntity } from "./orders/order-item.entity";
import { OrderEntity } from "./orders/order.entity";
import { OrdersModule } from "./orders/orders.module";
import { ShoeEntity } from "./shoes/shoe.entity";
import { ShoesModule } from "./shoes/shoes.module";

@Module({
  imports: [
    OrmModule.forRoot({
      type: "sqlite",
      database: Bun.env.DATABASE_URL ?? ":memory:",
      synchronize: true,
      entities: [BrandEntity, ShoeEntity, OrderEntity, OrderItemEntity],
    }),
    BrandsModule,
    ShoesModule,
    OrdersModule,
  ],
  controllers: [HealthController],
  providers: [SeedService],
})
export class AppModule {}
