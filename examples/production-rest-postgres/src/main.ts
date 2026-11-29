import { BunestFactory } from "@bunest/core";
import { configureProductionApp } from "./app.config";
import { AppModule } from "./app.module";
import { loadAppConfig, logJson } from "./config/config";
import { HealthService } from "./health/health.service";
import { MetricsService } from "./metrics/metrics.service";

async function bootstrap(): Promise<void> {
  const config = loadAppConfig();

  const app = await BunestFactory.create(AppModule.register(config), {
    logger: false,
    bodyLimit: config.bodyLimitBytes,
    trustProxy: config.trustProxy,
  });

  configureProductionApp(app);

  const health = app.get(HealthService);
  const metrics = app.get(MetricsService);

  let shuttingDown = false;

  async function gracefulShutdown(signal: string): Promise<void> {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    health.beginShutdown();
    logJson("info", "shutdown_started", {
      signal,
      inFlight: metrics.getInFlightCount(),
      readinessDelayMs: config.shutdownReadinessDelayMs,
      drainTimeoutMs: config.shutdownDrainTimeoutMs,
    });

    try {
      if (config.shutdownReadinessDelayMs > 0) {
        await Bun.sleep(config.shutdownReadinessDelayMs);
      }
      const drained = await metrics.waitForDrain(config.shutdownDrainTimeoutMs);
      logJson("info", "shutdown_drained", {
        drained,
        remainingInFlight: metrics.getInFlightCount(),
      });
      await app.close();
      logJson("info", "shutdown_complete", { signal });
      process.exit(0);
    } catch (err) {
      logJson("error", "shutdown_error", { signal, error: err });
      process.exit(1);
    }
  }

  process.on("SIGTERM", () => {
    void gracefulShutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void gracefulShutdown("SIGINT");
  });

  const info = await app.listen(config.port, config.host);
  logJson("info", "server_listening", {
    host: config.host,
    port: info.port,
    url: info.url,
    version: config.appVersion,
    dbPoolMax: config.dbPoolMax,
    databaseUrl: config.databaseUrl,
  });
}

await bootstrap();
