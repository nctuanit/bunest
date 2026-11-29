import { Prop } from "@bunest/validation";

export class CreateItemDto {
  @Prop({ minLength: 1, maxLength: 200 })
  name: string;

  @Prop({ optional: true, maxLength: 1000 })
  description?: string;

  @Prop({ optional: true, int: true, min: 0, max: 1_000_000 })
  quantity?: number;
}
