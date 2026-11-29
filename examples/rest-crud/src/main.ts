import { BunestFactory } from "@bunest/core";
import { configureRestCrudApp } from "./app.config";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  configureRestCrudApp(app);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  const baseUrl = info.url.replace(/\/$/, "");
  console.log(`Bunest rest-crud listening on ${baseUrl}`);
  console.log(`OpenAPI docs available at ${baseUrl}/docs`);
}

await bootstrap();
