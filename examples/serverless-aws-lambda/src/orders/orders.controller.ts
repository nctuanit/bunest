import { Body, Controller, Get, Post } from "@bunest/core";
import {
  ExecutionCtx,
  type ServerlessExecutionContext,
} from "@bunest/core/serverless";
import type { OrderRecord } from "./order-record.interface";
import { OrdersStoreService } from "./orders-store.service";

@Controller("/orders", { tag: "orders" })
export class OrdersController {
  constructor(private readonly store: OrdersStoreService) {}

  @Get({ summary: "List processed orders" })
  list(@ExecutionCtx() ctx: ServerlessExecutionContext) {
    return {
      invocationId: ctx.invocationId,
      orders: this.store.orders,
      reconciliations: this.store.cronTriggers.length,
    };
  }

  @Post({ summary: "Create an order directly via HTTP" })
  create(@Body() dto: { item: string; quantity: number }) {
    const order: OrderRecord = {
      id: `ord-${this.store.orders.length + 1}`,
      item: dto.item,
      quantity: dto.quantity,
    };
    this.store.orders.push(order);
    return order;
  }
}
