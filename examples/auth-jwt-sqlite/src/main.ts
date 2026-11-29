import { BunestFactory } from "@bunest/core";
import { configureAuthSqliteApp } from "./app.config";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule.register());
  configureAuthSqliteApp(app);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Bunest auth-jwt-sqlite listening on ${info.url}`);
}

await bootstrap();
