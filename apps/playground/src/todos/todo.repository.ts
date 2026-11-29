import { Span } from "@bunest/observability";
import { CrudRepository, Query, Repository } from "@bunest/orm";
import { Todo } from "./todo.entity";

@Span({ kind: "CLIENT" })
@Repository(Todo)
export abstract class TodoRepository extends CrudRepository<Todo, number> {
  abstract findAllByCompleted(completed: boolean): Promise<Todo[]>;

  @Query("SELECT * FROM todos WHERE completed = $1")
  public findByCompletedSql: (completed: boolean) => Promise<Todo[]>;

  @Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })
  public findOneByIdSql: (params: { id: number }) => Promise<Todo | null>;

  @Query("UPDATE todos SET completed = :completed WHERE id = :id", {
    mode: "execute",
  })
  public markCompleted: (params: {
    id: number;
    completed: boolean;
  }) => Promise<number>;
}



