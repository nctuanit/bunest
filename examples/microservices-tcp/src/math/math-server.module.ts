import { Module, type DynamicModule } from "@bunest/core";
import { MicroserviceModule, TcpServer } from "@bunest/microservices";
import { MathRpcController } from "./math-rpc.controller";

@Module({})
export class MathServerModule {
  static register(server: TcpServer): DynamicModule {
    return {
      module: MathServerModule,
      imports: [MicroserviceModule.forRoot({ server })],
      controllers: [MathRpcController],
    };
  }
}
