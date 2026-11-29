import { Controller, Get, ServiceUnavailableException } from "@bunest/core";
import { HealthService } from "./health.service";

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get("/live", { summary: "Process liveness probe" })
  live() {
    return this.health.liveness();
  }

  @Get("/ready", { summary: "PostgreSQL readiness probe" })
  async ready() {
    const result = await this.health.readiness();
    if (!result.ready) {
      throw new ServiceUnavailableException({ ...result });
    }
    return result;
  }
}
