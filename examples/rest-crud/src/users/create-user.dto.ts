import { Prop } from "@bunest/validation";

export class CreateUserDto {
  @Prop({ string: true, minLength: 2, example: "Ada Lovelace" })
  name: string;

  @Prop({ email: true, format: "email", example: "ada@bunest.dev" })
  email: string;

  @Prop({
    optional: true,
    type: () => Number,
    int: true,
    min: 13,
    max: 150,
    example: 36,
  })
  age?: number;
}
