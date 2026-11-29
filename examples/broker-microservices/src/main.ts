import { BunestFactory } from "@bunest/core";
import { MicroserviceHost } from "@bunest/microservices";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule.register());
  app.enableShutdownHooks();
  await app.get(MicroserviceHost).listen();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Broker Microservices HTTP+RPC app listening on ${info.url}`);
}

await bootstrap();
