import { Prop } from "@bunest/validation";

export class CreateTaskDto {
  @Prop({ minLength: 1 })
  title: string;

  @Prop({ optional: true })
  failAfterInsert?: string;
}
