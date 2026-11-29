import { Field, InputType } from "@bunest/graphql";
import { Prop } from "@bunest/validation";

@InputType()
export class NewRecipeInput {
  @Field()
  @Prop({ string: true, minLength: 3 })
  title: string;

  @Field({ nullable: true })
  @Prop({ optional: true })
  description?: string;

  @Field(() => [String])
  @Prop({ array: true })
  ingredients: string[];
}
