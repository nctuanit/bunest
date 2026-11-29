import { Prop } from "@bunest/validation";
import { OrderItemInputDto } from "./order-item-input.dto";

export class CreateOrderDto {
  @Prop({ notEmpty: true, example: "Alice Johnson" })
  customerName: string;

  @Prop({ notEmpty: true, example: "+1-555-0100" })
  customerPhone: string;

  @Prop({
    minItems: 1,
    nested: () => OrderItemInputDto,
    description: "Line items to include in the order",
  })
  items: OrderItemInputDto[];
}
