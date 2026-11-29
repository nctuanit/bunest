import {
  Module,
  type BunestModule,
  type MiddlewareConsumer,
} from "@bunest/core";
import { CatsController } from "./cats/cats.controller";
import { CatsModule } from "./cats/cats.module";
import { LoggerMiddleware } from "./common/middleware/logger.middleware";

@Module({
  imports: [CatsModule],
  providers: [LoggerMiddleware],
})
export class AppModule implements BunestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(LoggerMiddleware).forRoutes(CatsController);
  }
}
