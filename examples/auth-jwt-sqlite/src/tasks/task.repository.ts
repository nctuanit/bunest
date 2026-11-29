import { CrudRepository, Query, Repository } from "@bunest/orm";
import { TaskEntity } from "./task.entity";

@Repository(TaskEntity)
export abstract class TaskRepository extends CrudRepository<
  TaskEntity,
  number
> {
  @Query(
    "SELECT id, user_id AS userId, title, created_at AS createdAt FROM tasks WHERE user_id = $1 ORDER BY id ASC",
  )
  public findAllForUser: (userId: number) => Promise<TaskEntity[]>;

  @Query(
    "INSERT INTO task_audit (task_id, action) VALUES (:taskId, :action)",
    { mode: "execute" },
  )
  public recordAudit: (params: {
    taskId: number;
    action: string;
  }) => Promise<number>;

  @Query("SELECT COUNT(*) AS count FROM task_audit", { mode: "count" })
  public countAuditEntries: () => Promise<number>;
}
