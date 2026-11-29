import { createMinimalApp } from "./app";

async function bootstrap(): Promise<void> {
  const app = await createMinimalApp();
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  const baseUrl = info.url.replace(/\/$/, "");
  console.log(`Bunest functional-minimal listening on ${baseUrl}`);
  console.log(`OpenAPI docs at ${baseUrl}/docs`);
}

await bootstrap();
