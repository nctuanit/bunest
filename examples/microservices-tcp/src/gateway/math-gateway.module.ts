import { Module, type DynamicModule } from "@bunest/core";
import { ClientsModule, Transport } from "@bunest/microservices";
import { MATH_SERVICE } from "../math/math.constants";
import { MathGatewayController } from "./math-gateway.controller";

@Module({})
export class MathGatewayModule {
  static register(host: string, port: number): DynamicModule {
    return {
      module: MathGatewayModule,
      imports: [
        ClientsModule.registerAsync([
          {
            name: MATH_SERVICE,
            useFactory: () => ({
              transport: Transport.TCP,
              options: { host, port },
            }),
          },
        ]),
      ],
      controllers: [MathGatewayController],
    };
  }
}
