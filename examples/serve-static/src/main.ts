import { BunestFactory } from "@bunest/core";
import { configureServeStaticApp } from "./app.config";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  configureServeStaticApp(app);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Bunest serve-static listening on ${info.url}`);
}

await bootstrap();
