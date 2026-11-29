import { BunestFactory } from "@bunest/core";
import { configureFullstackContractApp } from "./app.config";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  configureFullstackContractApp(app);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Contract RPC server listening on ${info.url}`);
  console.log(`Swagger UI available at ${info.url}/docs`);
}

await bootstrap();
