import { CrudRepository, Query, Repository } from "@bunest/orm";
import { OrderEntity } from "./order.entity";

@Repository(OrderEntity)
export abstract class OrderRepository extends CrudRepository<
  OrderEntity,
  number
> {
  @Query("UPDATE orders SET status = :status WHERE id = :id", {
    mode: "execute",
  })
  public updateStatus: (params: {
    id: number;
    status: string;
  }) => Promise<number>;
}
