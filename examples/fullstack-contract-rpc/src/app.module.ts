import { FunctionalModule, Module } from "@bunest/core";
import { appContract } from "./shared/contract";
import { ApiKeyGuard } from "./tasks/api-key.guard";
import { TasksService } from "./tasks/tasks.service";

@Module({
  imports: [
    FunctionalModule.forContract(
      appContract,
      {
        tasks: {
          list: ({ query, get }) => get(TasksService).list(query),
          getById: ({ params, get }) => get(TasksService).getById(params.id),
          create: {
            guards: [ApiKeyGuard],
            httpCode: 201,
            handler: ({ body, get }) => get(TasksService).create(body),
          },
          update: {
            guards: [ApiKeyGuard],
            handler: ({ params, body, get }) =>
              get(TasksService).update(params.id, body),
          },
          remove: {
            guards: [ApiKeyGuard],
            handler: ({ params, get }) => get(TasksService).remove(params.id),
          },
        },
      },
      {
        providers: [TasksService, ApiKeyGuard],
      },
    ),
  ],
})
export class AppModule {}
