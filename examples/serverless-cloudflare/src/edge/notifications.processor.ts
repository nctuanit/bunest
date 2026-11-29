import { Processor, WorkerHost, type Job } from "@bunest/jobs/serverless";
import { EdgeAuditService } from "./edge-audit.service";

@Processor("notifications")
export class NotificationsProcessor extends WorkerHost<{ message: string }> {
  constructor(private readonly audit: EdgeAuditService) {
    super();
  }

  async process(job: Job<{ message: string }>): Promise<void> {
    if (job.data?.message === "FAIL_ME") {
      throw new Error("Simulated transient queue failure");
    }
    this.audit.processedJobs.push({ id: job.id, payload: job.data });
  }
}
