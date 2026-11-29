import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule.register());
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Bunest distributed-worker listening on ${info.url}`);
  console.log("  POST /orders   - Create & trace distributed order job");
  console.log("  GET  /health   - Liveness probe");
  console.log("  GET  /metrics  - Prometheus exposition");
}

await bootstrap();
