import {
  Controller,
  Get,
  Headers,
  Inject,
  UnauthorizedException,
} from "@bunest/core";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { MetricsService } from "./metrics.service";

@Controller()
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get("/metrics", {
    headers: { "content-type": "text/plain; version=0.0.4; charset=utf-8" },
    summary: "Render Prometheus runtime and HTTP metrics",
  })
  getMetrics(@Headers("authorization") authorization?: string): string {
    if (this.config.metricsToken) {
      const expected = `Bearer ${this.config.metricsToken}`;
      if (authorization !== expected) {
        throw new UnauthorizedException("Invalid metrics credentials");
      }
    }
    return this.metrics.renderPrometheus();
  }
}
