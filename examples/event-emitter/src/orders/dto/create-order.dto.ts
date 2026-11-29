import { Prop } from "@bunest/validation";

export class CreateOrderDto {
  @Prop({ minLength: 2 })
  name: string;

  @Prop({ minLength: 2 })
  description: string;
}
