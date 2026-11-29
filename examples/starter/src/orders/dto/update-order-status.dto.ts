import { Prop } from "@bunest/validation";
import type { OrderStatus } from "../order.entity";

export class UpdateOrderStatusDto {
  @Prop({
    isIn: ["PENDING", "CONFIRMED", "SHIPPED", "CANCELLED"],
    example: "CONFIRMED",
  })
  status: OrderStatus;
}
