import { BunestFactory, type BunestApplication } from "@bunest/core";
import { DocumentBuilder, SwaggerModule } from "@bunest/swagger";
import { shortenerRoutes } from "./shortener/shortener.routes";
import { ShortenerService } from "./shortener/shortener.service";

export async function createMinimalApp(options?: {
  logger?: boolean;
}): Promise<BunestApplication> {
  const app = await BunestFactory.createRoutes(shortenerRoutes, {
    providers: [ShortenerService],
    ...(options?.logger !== undefined ? { logger: options.logger } : {}),
  });

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("Bunest Minimal URL Shortener")
      .setVersion("1.0.0")
      .build(),
  );
  SwaggerModule.setup("/docs", app, doc);
  return app;
}
