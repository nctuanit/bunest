import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from "@bunest/core";
import { OrdersService, type CreateOrderInput } from "./orders.service";

/**
 * Exposes `@SoftDelete`, `@Query(..., { mapRows: false })`, `Page<T>`,
 * `runWithIgnoredScopes(["softDelete"], ...)`, and custom ORM operator
 * `IContains` over HTTP via `OrdersService` (cleanly avoiding `BUNEST_ARCH001`).
 */
@Controller("/orders", { tag: "orders" })
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get({ summary: "List paginated orders or search by order code" })
  async list(
    @Query("status") status?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("size") size?: string,
  ) {
    if (search) {
      const items = await this.ordersService.searchByCode(search);
      return { search, count: items.length, items };
    }
    return this.ordersService.listByStatus(
      status || "PAID",
      Number(page ?? 1),
      Number(size ?? 10),
    );
  }

  @Get("stats", { summary: "Get active and total order counts for a status" })
  async stats(@Query("status") status?: string) {
    return this.ordersService.countStats(status || "PAID");
  }

  @Get(":code", { summary: "Get a projected order summary by order code" })
  async summary(@Param("code") code: string) {
    return this.ordersService.findSummaryByCode(code);
  }

  @Post({ summary: "Create a new order" })
  async create(@Body() body: CreateOrderInput) {
    return this.ordersService.create(body);
  }

  @Delete(":id", { summary: "Soft-delete an order by ID" })
  async remove(@Param("id") id: string) {
    return this.ordersService.softDelete(Number(id));
  }
}
