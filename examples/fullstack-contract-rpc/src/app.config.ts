import type { BunestApplication } from "@bunest/core";
import { DocumentBuilder, SwaggerModule } from "@bunest/swagger";

export function configureFullstackContractApp(app: BunestApplication): void {
  const swaggerConfig = new DocumentBuilder()
    .setTitle("Bunest Full-Stack Contract API")
    .setDescription(
      "Auto-generated OpenAPI 3.1 directly from a shared defineContract() + s.* schema",
    )
    .setVersion("1.0.0")
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup("/docs", app, document);
}
