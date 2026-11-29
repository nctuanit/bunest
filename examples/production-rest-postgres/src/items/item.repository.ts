import { CrudRepository, Query, Repository } from "@bunest/orm";
import { ItemEntity } from "./item.entity";

@Repository(ItemEntity)
export abstract class ItemRepository extends CrudRepository<
  ItemEntity,
  number
> {
  @Query("SELECT * FROM items WHERE name = $1")
  public findByNameSql: (name: string) => Promise<ItemEntity[]>;

  @Query("SELECT * FROM items WHERE id = :id", { mode: "one" })
  public findOneByIdSql: (params: { id: number }) => Promise<ItemEntity | null>;

  @Query("UPDATE items SET quantity = quantity + :delta WHERE id = :id", {
    mode: "execute",
  })
  public adjustQuantitySql: (params: {
    id: number;
    delta: number;
  }) => Promise<number>;
}
