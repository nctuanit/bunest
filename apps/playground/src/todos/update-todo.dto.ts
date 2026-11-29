import { Prop } from "@bunest/validation";

export class UpdateTodoDto {
  @Prop({
    optional: true,
    string: true,
    minLength: 2,
    example: "Ship Bunest v0.1",
  })
  title?: string;

  @Prop({ optional: true, boolean: true, example: true })
  completed?: boolean;
}
