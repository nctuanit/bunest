import { Module, type DynamicModule } from "@bunest/core";
import { OrmModule } from "@bunest/orm";
import { PasswordService, SecurityModule } from "@bunest/security";
import { AdminController } from "./admin/admin.controller";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { AUTH_SQLITE_MIGRATIONS } from "./database/auth.migrations";
import { TaskRepository } from "./tasks/task.repository";
import { TasksController } from "./tasks/tasks.controller";
import { TasksService } from "./tasks/tasks.service";
import { UserRepository } from "./users/user.repository";

export const AUTH_JWT_SECRET =
  Bun.env.JWT_SECRET ?? "bunest-demo-jwt-secret-key-min-32-chars!!";

export interface AppModuleOptions {
  readonly database?: string;
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions = {}): DynamicModule {
    const database = options.database ?? Bun.env.SQLITE_FILE ?? ":memory:";
    return {
      module: AppModule,
      imports: [
        OrmModule.forRoot({
          type: "sqlite",
          database,
          migrations: AUTH_SQLITE_MIGRATIONS,
          autoMigrate: true,
        }),
        OrmModule.forFeature([UserRepository, TaskRepository]),
        SecurityModule.forRoot({
          jwt: {
            secret: AUTH_JWT_SECRET,
            signOptions: { algorithm: "HS256" },
            verifyOptions: { algorithms: ["HS256"] },
          },
          throttler: {
            throttlers: [{ name: "default", ttl: 60_000, limit: 100 }],
          },
          globalGuards: true,
          securityHeaders: true,
        }),
      ],
      controllers: [AuthController, TasksController, AdminController],
      providers: [PasswordService, AuthService, TasksService],
    };
  }
}
