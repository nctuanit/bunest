import { Injectable } from "@bunest/core";
import { Cron } from "@bunest/jobs/serverless";

@Injectable()
export class DigestService {
  readonly sentDigests: number[] = [];

  @Cron("0 2 * * *", { name: "daily-digest" })
  sendDailyDigest(): void {
    this.sentDigests.push(Date.now());
  }
}
