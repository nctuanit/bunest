import type { BunestApplication } from "@bunest/core";

export function configureServeStaticApp(app: BunestApplication): void {
  app.setGlobalPrefix("api");
}
