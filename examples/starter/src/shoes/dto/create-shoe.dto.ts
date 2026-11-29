import { Prop } from "@bunest/validation";

export class CreateShoeDto {
  @Prop({ notEmpty: true, example: "JORDAN-1-42" })
  sku: string;

  @Prop({ notEmpty: true, example: "Air Jordan 1 Retro High OG" })
  name: string;

  @Prop({ int: true, min: 1, example: 1 })
  brandId: number;

  @Prop({ notEmpty: true, example: "Basketball" })
  category: string;

  @Prop({ int: true, min: 35, max: 48, example: 42 })
  size: number;

  @Prop({ int: true, min: 0, example: 180 })
  price: number;

  @Prop({ optional: true, int: true, min: 0, example: 10 })
  stock?: number;

  @Prop({ optional: true, boolean: true, example: true })
  active?: boolean;
}
