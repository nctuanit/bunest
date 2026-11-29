import { Module } from "@bunest/core";
import { ScheduleModule } from "@bunest/jobs/serverless";
import { DigestService } from "./digest/digest.service";
import { VercelController } from "./vercel/vercel.controller";

@Module({
  imports: [ScheduleModule.forRoot({ mode: "serverless" })],
  controllers: [VercelController],
  providers: [DigestService],
})
export class AppModule {}
