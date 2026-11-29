import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(
    AppModule.forEnv(Bun.env.NODE_ENV ?? "development"),
  );
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Bunest dynamic-modules listening on ${info.url}`);
}

await bootstrap();
