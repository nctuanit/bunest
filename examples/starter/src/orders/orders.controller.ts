import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from "@bunest/core";
import { CreateOrderDto } from "./dto/create-order.dto";
import { UpdateOrderStatusDto } from "./dto/update-order-status.dto";
import { OrderEntity, type OrderStatus } from "./order.entity";
import type { SalesSummary } from "./order.repository";
import { OrdersService } from "./orders.service";

@Controller("/orders", { tag: "orders" })
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get({ summary: "List all orders with nested line items" })
  findAll(@Query("status") status?: OrderStatus): Promise<OrderEntity[]> {
    return this.ordersService.findAll(status);
  }

  @Get("stats", { summary: "Get aggregated sales statistics" })
  getStats(): Promise<SalesSummary> {
    return this.ordersService.getSalesSummary();
  }

  @Get(":id", {
    summary: "Get an order by ID",
    responses: { 404: "Order not found" },
  })
  findOne(@Param("id", ParseIntPipe) id: number): Promise<OrderEntity> {
    return this.ordersService.findOne(id);
  }

  @Post({
    summary: "Place a transactional multi-item order",
    responses: { 400: "Insufficient stock or invalid payload", 404: "Shoe not found" },
  })
  placeOrder(@Body() dto: CreateOrderDto): Promise<OrderEntity> {
    return this.ordersService.placeOrder(dto);
  }

  @Patch(":id/status", {
    summary: "Update order status",
    responses: { 404: "Order not found" },
  })
  updateStatus(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateOrderStatusDto,
  ): Promise<OrderEntity> {
    return this.ordersService.updateStatus(id, dto.status);
  }
}
