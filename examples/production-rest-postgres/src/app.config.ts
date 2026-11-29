import type { BunestApplication } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { RequestTelemetryInterceptor } from "./telemetry/request-telemetry.interceptor";

export function configureProductionApp(app: BunestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const telemetry = app.get(RequestTelemetryInterceptor);
  app.useGlobalInterceptors(telemetry);
}
