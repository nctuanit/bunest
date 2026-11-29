import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await BunestFactory.create(AppModule.register());
  app.enableCors({
    origin: [Bun.env.FRONTEND_ORIGIN ?? "http://localhost:5173"],
    credentials: true,
  });
  app.enableShutdownHooks();

  const port = Number(Bun.env.PORT ?? 3000);
  const info = await app.listen(port);
  console.log(`Modern Auth API running on ${info.url}`);
}

await bootstrap();
