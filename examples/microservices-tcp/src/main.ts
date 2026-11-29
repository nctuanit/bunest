import { BunestFactory } from "@bunest/core";
import { TcpServer } from "@bunest/microservices";
import { MathGatewayModule } from "./gateway/math-gateway.module";
import { MathServerModule } from "./math/math-server.module";

async function bootstrap(): Promise<void> {
  const tcpHost = Bun.env.TCP_HOST ?? "127.0.0.1";
  const tcpPort = Number(Bun.env.TCP_PORT ?? 8877);
  const httpPort = Number(Bun.env.PORT ?? 3000);

  const tcpServer = new TcpServer({ host: tcpHost, port: tcpPort });
  const workerCtx = await BunestFactory.createApplicationContext(
    MathServerModule.register(tcpServer),
  );
  workerCtx.enableShutdownHooks();
  await workerCtx.init();

  const httpApp = await BunestFactory.create(
    MathGatewayModule.register(tcpHost, tcpServer.port!),
  );
  httpApp.enableShutdownHooks();
  const info = await httpApp.listen(httpPort);

  console.log(`TCP microservice listening on ${tcpHost}:${tcpServer.port}`);
  console.log(`HTTP gateway listening on ${info.url}`);
}

await bootstrap();
