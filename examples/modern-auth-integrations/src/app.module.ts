import { Module, type DynamicModule } from "@bunest/core";
import {
  AuthenticationModule,
  BetterAuthModule,
} from "@bunest/security/auth";
import { AuthorizationModule } from "@bunest/security/authz";
import { createDemoBetterAuth } from "./auth/auth.instance";
import { ServiceApiKeyProvider } from "./auth/service-api-key.provider";
import { ProjectPolicy } from "./projects/project.policy";
import { ProjectsController } from "./projects/projects.controller";

@Module({})
export class AppModule {
  static register(): DynamicModule {
    const auth = createDemoBetterAuth("/api/auth");
    return {
      module: AppModule,
      imports: [
        AuthenticationModule.forRoot(),
        BetterAuthModule.forRoot({
          auth,
          basePath: "/api/auth",
          order: 0,
          registerAuthenticationModule: false,
        }),
        AuthorizationModule.forRoot(),
      ],
      controllers: [ProjectsController],
      providers: [ServiceApiKeyProvider, ProjectPolicy],
    };
  }
}
