import { Prop } from "@bunest/validation";

export class CreateCatDto {
  @Prop({ minLength: 2 })
  name: string;

  @Prop({ int: true, min: 0, max: 35 })
  age: number;

  @Prop({ minLength: 2 })
  breed: string;
}
