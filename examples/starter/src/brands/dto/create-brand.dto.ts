import { Prop } from "@bunest/validation";

export class CreateBrandDto {
  @Prop({ notEmpty: true, example: "Nike" })
  name: string;

  @Prop({ notEmpty: true, example: "USA" })
  country: string;
}
