import { Injectable } from "@bunest/core";
import { Cron } from "@bunest/jobs/serverless";

@Injectable()
export class EdgeAuditService {
  readonly cronRuns: string[] = [];
  readonly processedJobs: Array<{ id: string; payload: unknown }> = [];

  @Cron("0 * * * *", { name: "hourly-cleanup" })
  async runHourlyCleanup(): Promise<void> {
    this.cronRuns.push("hourly-cleanup");
  }
}
