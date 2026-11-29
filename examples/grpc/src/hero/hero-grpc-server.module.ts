import { Module, type DynamicModule } from "@bunest/core";
import { GrpcServer, MicroserviceModule } from "@bunest/microservices";
import { HeroGrpcController } from "./hero-grpc.controller";

@Module({})
export class HeroGrpcServerModule {
  static register(server: GrpcServer): DynamicModule {
    return {
      module: HeroGrpcServerModule,
      imports: [MicroserviceModule.forRoot({ server })],
      controllers: [HeroGrpcController],
    };
  }
}
