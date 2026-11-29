import { CrudRepository, Query, Repository } from "@bunest/orm";
import { UserEntity } from "./user.entity";

@Repository(UserEntity)
export abstract class UserRepository extends CrudRepository<
  UserEntity,
  number
> {
  abstract findByEmail(email: string): Promise<UserEntity | null>;
  abstract existsByEmail(email: string): Promise<boolean>;

  @Query("SELECT COUNT(*) AS count FROM users", { mode: "count" })
  public countRegisteredUsers: () => Promise<number>;
}
