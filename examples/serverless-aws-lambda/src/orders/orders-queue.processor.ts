import { Processor, WorkerHost, type Job } from "@bunest/jobs/serverless";
import type { OrderRecord } from "./order-record.interface";
import { OrdersStoreService } from "./orders-store.service";

@Processor("orders-queue")
export class OrdersQueueProcessor extends WorkerHost<OrderRecord> {
  constructor(private readonly store: OrdersStoreService) {
    super();
  }

  async process(job: Job<OrderRecord>): Promise<void> {
    if (job.data.quantity <= 0) {
      throw new Error(`Invalid order quantity for ${job.data.id}`);
    }
    this.store.orders.push(job.data);
  }
}
