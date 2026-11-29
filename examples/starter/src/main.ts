import { BunestFactory } from "@bunest/core";
import { configureStarterApp } from "./app.config";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  configureStarterApp(app);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Bunest Sneaker Store listening at ${info.url}`);
}

await bootstrap();
