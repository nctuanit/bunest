import { BunestFactory } from "@bunest/core";
import { GrpcServer } from "@bunest/microservices";
import { HeroGrpcServerModule } from "./hero/hero-grpc-server.module";
import { HeroHttpGatewayModule } from "./hero/hero-http-gateway.module";

async function bootstrap(): Promise<void> {
  const grpcPort = Number(Bun.env.GRPC_PORT ?? 50051);
  const httpPort = Number(Bun.env.PORT ?? 3000);

  const grpcServer = new GrpcServer({
    host: "127.0.0.1",
    port: grpcPort,
    package: "hero",
  });
  const grpcCtx = await BunestFactory.createApplicationContext(
    HeroGrpcServerModule.register(grpcServer),
  );
  grpcCtx.enableShutdownHooks();
  await grpcCtx.init();

  const httpApp = await BunestFactory.create(
    HeroHttpGatewayModule.register(grpcServer.url!),
  );
  httpApp.enableShutdownHooks();
  const info = await httpApp.listen(httpPort);

  console.log(`Hero gRPC server listening on ${grpcServer.url}`);
  console.log(`HTTP gateway listening on ${info.url}`);
}

await bootstrap();
