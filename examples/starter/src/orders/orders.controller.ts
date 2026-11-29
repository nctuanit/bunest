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
import { CreateOrderDto } from "./create-order.dto";
import type { OrderStatus } from "./order.entity";
import { OrdersService } from "./orders.service";
import { UpdateOrderStatusDto } from "./update-order-status.dto";

@Controller("orders")
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(@Query("status") status?: OrderStatus) {
    return this.ordersService.findAll(status);
  }

  @Get("stats")
  getStats() {
    return this.ordersService.getSalesSummary();
  }

  @Get(":id")
  findOne(@Param("id", ParseIntPipe) id: number) {
    return this.ordersService.findOne(id);
  }

  @Post({ status: 201 })
  placeOrder(@Body() dto: CreateOrderDto) {
    return this.ordersService.placeOrder(dto);
  }

  @Patch(":id/status")
  updateStatus(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateStatus(id, dto.status);
  }
}
