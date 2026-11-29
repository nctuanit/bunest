import { resolve, type BunestApplication } from "@bunest/core";
import { bunHtmlViewEngine } from "./view-engine";

export const VIEWS_DIR = resolve(import.meta.dir, "..", "views");
export const PUBLIC_DIR = resolve(import.meta.dir, "..", "public");

export function configureMvcApp(app: BunestApplication): void {
  app.setBaseViewsDir(VIEWS_DIR);
  app.setViewEngine(bunHtmlViewEngine);
  app.useStaticAssets(PUBLIC_DIR, { prefix: "/static" });
}
