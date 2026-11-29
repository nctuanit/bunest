import { ClsModule, Module } from "@bunest/core";
import { JobRunnerService } from "./context/job-runner.service";
import { LifecycleRecorderService } from "./lifecycle/lifecycle-recorder.service";
import { RequestScopedJobContext } from "./scopes/request-scoped-job-context.service";
import { TransientTokenService } from "./scopes/transient-token.service";

@Module({
  imports: [ClsModule.forRoot({ global: true })],
  providers: [
    LifecycleRecorderService,
    TransientTokenService,
    RequestScopedJobContext,
    JobRunnerService,
  ],
  exports: [
    LifecycleRecorderService,
    TransientTokenService,
    RequestScopedJobContext,
    JobRunnerService,
  ],
})
export class AppModule {}
