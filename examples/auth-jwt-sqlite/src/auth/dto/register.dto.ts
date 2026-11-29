import { Prop } from "@bunest/validation";

export class RegisterDto {
  @Prop({ email: true })
  email: string;

  @Prop({ minLength: 6 })
  password: string;

  @Prop({ optional: true, array: true, string: true, each: true })
  roles?: string[];
}
