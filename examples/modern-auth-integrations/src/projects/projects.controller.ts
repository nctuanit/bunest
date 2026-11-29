import { Controller, Delete, Get, Param, Post } from "@bunest/core";
import {
  CurrentSession,
  CurrentUser,
  InjectBetterAuth,
  Public,
} from "@bunest/security/auth";
import { Can } from "@bunest/security/authz";
import type {
  BetterAuthDemoSession,
  BetterAuthDemoUser,
  DemoBetterAuthEngine,
} from "../auth/auth.instance";
import { ServiceApiKeyProvider } from "../auth/service-api-key.provider";
import { ProjectPolicy } from "./project.policy";

@Controller("/projects", { tag: "projects" })
export class ProjectsController {
  constructor(
    @InjectBetterAuth()
    private readonly auth: DemoBetterAuthEngine,
    private readonly apiKeys: ServiceApiKeyProvider,
  ) {}

  @Public()
  @Get("public-status", { summary: "Public status probe" })
  publicStatus() {
    return { status: "ok", auth: "better-auth + api-keys" };
  }

  @Can(ProjectPolicy, "read")
  @Get("me", { summary: "Return current user and session info" })
  me(
    @CurrentUser() user: BetterAuthDemoUser,
    @CurrentSession() session: BetterAuthDemoSession | { method: string },
  ) {
    return {
      user,
      session,
      totalBetterAuthSessions: this.auth.listActiveSessions().length,
    };
  }

  @Can(ProjectPolicy, "read")
  @Post("api-keys", { summary: "Mint a service API key for the current user" })
  createServiceKey(@CurrentUser() user: BetterAuthDemoUser) {
    return this.apiKeys.issueForUser(user);
  }

  @Can(ProjectPolicy, "delete")
  @Delete(":id", { summary: "Delete a project (owner policy required)" })
  remove(@Param("id") id: string, @CurrentUser() user: BetterAuthDemoUser) {
    return { deleted: id, by: user.email };
  }
}
