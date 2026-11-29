import {
  createLambdaHandler,
  createLambdaStreamingHandler,
  startLambdaRuntime,
} from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export const handler = createLambdaHandler(AppModule);
export const streamingHandler = createLambdaStreamingHandler(AppModule);

if (Bun.env.AWS_LAMBDA_RUNTIME_API) {
  await startLambdaRuntime(handler);
}
