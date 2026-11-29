import { Module, type DynamicModule } from "@bunest/core";
import { ClientsModule, Transport } from "@bunest/microservices";
import { HeroHttpController } from "./hero-http.controller";
import { HERO_GRPC_CLIENT } from "./hero.interface";

@Module({})
export class HeroHttpGatewayModule {
  static register(grpcUrl: string): DynamicModule {
    return {
      module: HeroHttpGatewayModule,
      imports: [
        ClientsModule.registerAsync([
          {
            name: HERO_GRPC_CLIENT,
            useFactory: () => ({
              transport: Transport.GRPC,
              options: {
                package: "hero",
                url: grpcUrl,
              },
            }),
          },
        ]),
      ],
      controllers: [HeroHttpController],
    };
  }
}
