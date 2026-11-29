import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule);
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`GraphQL schema-first API listening on ${info.url}graphql`);
}

await bootstrap();
