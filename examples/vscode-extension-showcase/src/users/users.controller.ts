import { Body, Controller, Delete, Get, Param, Post, Query } from "@bunest/core";
import { UsersEventsListener } from "./users.events";
import { UsersService, type CreateUserInput } from "./users.service";

/**
 * Run `bun run dev` and click the `Send GET /users` CodeLens on any route,
 * or open the Bunest sidebar -> Routes to send requests and copy URLs.
 */
@Controller("/users", { tag: "users" })
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly eventsListener: UsersEventsListener,
  ) {}

  @Get({ summary: "List users with optional minimum age filter" })
  async list(@Query("minAge") minAge?: string) {
    const users = minAge
      ? await this.usersService.findAdults(Number(minAge))
      : await this.usersService.findAll();
    return {
      banner: this.usersService.getRuntimeBanner(),
      count: users.length,
      users,
    };
  }

  @Get("audit", { summary: "Get user audit event history" })
  async auditLog() {
    return {
      channel: this.eventsListener.getAuditChannelName(),
      entries: await this.eventsListener.getAuditHistory(),
    };
  }

  @Get(":id", { summary: "Get a user by ID" })
  async getOne(@Param("id") id: string) {
    return this.usersService.findByIdOrThrow(Number(id));
  }

  @Post({ summary: "Create a new user and emit user.created event" })
  async create(@Body() body: CreateUserInput) {
    return this.usersService.create(body);
  }

  @Delete(":id", { summary: "Delete a user by ID" })
  async remove(@Param("id") id: string) {
    return this.usersService.remove(Number(id));
  }
}
