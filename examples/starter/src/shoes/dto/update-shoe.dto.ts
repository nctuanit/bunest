import { Prop } from "@bunest/validation";

export class UpdateShoeDto {
  @Prop({ optional: true, notEmpty: true, example: "Air Jordan 1 High" })
  name?: string;

  @Prop({ optional: true, int: true, min: 1, example: 1 })
  brandId?: number;

  @Prop({ optional: true, notEmpty: true, example: "Basketball" })
  category?: string;

  @Prop({ optional: true, int: true, min: 35, max: 48, example: 42 })
  size?: number;

  @Prop({ optional: true, int: true, min: 0, example: 175 })
  price?: number;

  @Prop({ optional: true, int: true, min: 0, example: 5 })
  stock?: number;

  @Prop({ optional: true, boolean: true, example: true })
  active?: boolean;
}
