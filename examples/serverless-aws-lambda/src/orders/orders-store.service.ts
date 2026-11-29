import { Injectable } from "@bunest/core";
import { Cron } from "@bunest/jobs/serverless";
import type { OrderRecord } from "./order-record.interface";

@Injectable()
export class OrdersStoreService {
  readonly orders: OrderRecord[] = [];
  readonly cronTriggers: string[] = [];

  @Cron("0 * * * *", { name: "reconcile-orders" })
  reconcile(): void {
    this.cronTriggers.push("reconcile-orders");
  }
}
