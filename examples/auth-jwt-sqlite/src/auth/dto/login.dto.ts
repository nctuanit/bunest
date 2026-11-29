import { Prop } from "@bunest/validation";

export class LoginDto {
  @Prop({ email: true })
  email: string;

  @Prop({ minLength: 1 })
  password: string;
}
