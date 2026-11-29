import { Body, Controller, Get, Param, ParseIntPipe, Post } from "@bunest/core";
import { CommandBus } from "@bunest/messaging/cqrs";
import { CreateOrderCommand } from "./create-order.command";
import type { OrderRecord } from "./order.entity";
import { OrdersService } from "./orders.service";

@Controller("/orders", { tag: "orders" })
export class OrdersController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly ordersService: OrdersService,
  ) {}

  @Post({ summary: "Create and enqueue a traced distributed order job" })
  async create(
    @Body() body: { item: string; amount: number; failOnce?: boolean },
  ): Promise<OrderRecord> {
    return this.commandBus.execute<OrderRecord>(
      new CreateOrderCommand(body.item, body.amount, body.failOnce ?? false),
    );
  }

  @Get(":id", { summary: "Get an order by ID" })
  findOne(@Param("id", ParseIntPipe) id: number): Promise<OrderRecord | null> {
    return this.ordersService.findById(id);
  }
}
