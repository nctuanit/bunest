import { type BunestApplication } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";

export function configureCatsApp(app: BunestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
}
