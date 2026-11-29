import { createCloudflareHandler } from "@bunest/core/serverless";
import { AppModule } from "./app.module";

export default createCloudflareHandler(AppModule);
