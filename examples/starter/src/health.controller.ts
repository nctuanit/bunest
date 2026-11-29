import { Controller, Get } from "@bunest/core";

@Controller("/health", { tag: "health" })
export class HealthController {
  @Get({ summary: "Service health probe" })
  health(): { status: "ok"; app: string; runtime: string } {
    return {
      status: "ok",
      app: Bun.env.APP_NAME ?? "Bunest Sneaker Store",
      runtime: `Bun ${Bun.version}`,
    };
  }
}
