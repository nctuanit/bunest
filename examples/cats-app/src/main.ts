import { BunestFactory } from "@bunest/core";
import { configureCatsApp } from "./app.config";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  configureCatsApp(app);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Bunest cats-app listening on ${info.url}`);
}

await bootstrap();
