import { Module } from "@bunest/core";
import { CacheInterceptor, CacheModule } from "@bunest/cache";
import { AppController } from "./app.controller";
import { ProductsController } from "./products/products.controller";
import { ProductsService } from "./products/products.service";

@Module({
  imports: [
    CacheModule.register({
      isGlobal: true,
      ttl: 5000,
    }),
  ],
  controllers: [AppController, ProductsController],
  providers: [ProductsService, CacheInterceptor],
})
export class AppModule {}
