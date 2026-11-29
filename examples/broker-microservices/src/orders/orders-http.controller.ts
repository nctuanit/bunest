import {
  Body,
  ClsService,
  Controller,
  Get,
  Headers,
  Inject,
  Post,
} from "@bunest/core";
import {
  InMemoryClientProxy,
  type MicroserviceDeadLetterContext,
} from "@bunest/microservices";
import { Idempotent } from "@bunest/resilience/idempotency";
import { PaymentGatewayService } from "../payments/payments.service";
import {
  AUDIT_LOG_TOKEN,
  DEAD_LETTERS_TOKEN,
  ORDERS_RPC_CLIENT,
  type AuditEntry,
  type CreateOrderPayload,
  type InventoryReservation,
} from "./orders.types";

@Controller("/orders", { tag: "orders" })
export class OrdersHttpController {
  public executionCount = 0;

  constructor(
    private readonly cls: ClsService,
    private readonly payments: PaymentGatewayService,
    @Inject(ORDERS_RPC_CLIENT) private readonly rpcClient: InMemoryClientProxy,
    @Inject(AUDIT_LOG_TOKEN) private readonly auditLog: AuditEntry[],
    @Inject(DEAD_LETTERS_TOKEN)
    private readonly deadLetters: MicroserviceDeadLetterContext[],
  ) {}

  @Post({ summary: "Create an order with idempotency, CLS propagation, and resilient payments" })
  @Idempotent({ ttl: "5m" })
  async createOrder(
    @Body() body: CreateOrderPayload,
    @Headers("x-tenant-id") tenantId = "tenant-default",
    @Headers("x-correlation-id") correlationId = "corr-default",
  ) {
    this.executionCount++;
    return this.cls.run(
      async () => {
        const reservation = await this.rpcClient.send<InventoryReservation>(
          "inventory.reserve",
          { sku: body.sku, quantity: body.quantity },
        );

        const payment = body.simulateOutage
          ? await this.payments.chargeWithBreaker(true)
          : await this.payments.chargeWithRetry(body.quantity * 1500);

        const orderId = `ord_${this.executionCount}`;
        await this.rpcClient.emit(
          "orders.audit",
          { orderId },
          { metadata: { "x-origin": "orders-http" } },
        );

        return {
          orderId,
          reservation,
          payment,
        };
      },
      { tenantId, correlationId },
    );
  }

  @Post("poison", { summary: "Emit a poison event routed to the dead-letter queue" })
  async emitPoison(@Body() body: { orderId: string }) {
    await this.rpcClient.emit(
      "orders.poison",
      { orderId: body.orderId },
      { metadata: { "x-source": "dead-letter-demo" } },
    );
    return { emitted: true };
  }

  @Get("audit", { summary: "List recorded order audit events" })
  getAuditLog() {
    return this.auditLog;
  }

  @Get("dlq", { summary: "List dead-lettered microservice events" })
  getDeadLetters() {
    return this.deadLetters.map((entry) => ({
      pattern: entry.pattern,
      data: entry.data,
      metadata: entry.metadata,
      errorMessage:
        entry.error instanceof Error ? entry.error.message : String(entry.error),
      transport: entry.transport,
    }));
  }
}
