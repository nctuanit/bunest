import { Prop } from "@bunest/validation";

export class OrderItemInputDto {
  @Prop({ int: true, min: 1, example: 1 })
  shoeId: number;

  @Prop({ int: true, min: 1, example: 2 })
  quantity: number;
}
