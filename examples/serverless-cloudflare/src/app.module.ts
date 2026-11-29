import { Module } from "@bunest/core";
import { QueueModule, ScheduleModule } from "@bunest/jobs/serverless";
import { EdgeModule } from "./edge/edge.module";

@Module({
  imports: [
    ScheduleModule.forRoot({ mode: "serverless" }),
    QueueModule.forRoot({ mode: "serverless" }),
    EdgeModule,
  ],
})
export class AppModule {}
