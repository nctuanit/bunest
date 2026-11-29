import type { BunestApplication } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";

export function configureStarterApp(app: BunestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
