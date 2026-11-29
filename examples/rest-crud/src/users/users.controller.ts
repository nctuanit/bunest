import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
} from "@bunest/core";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { UsersService, type UserRecord } from "./users.service";

@Controller("/users", { tag: "users" })
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post({
    summary: "Create a new user",
    responses: {
      201: "User created successfully",
      400: "DTO validation failed",
    },
  })
  create(@Body() dto: CreateUserDto): UserRecord {
    return this.usersService.create(dto);
  }

  @Get({
    summary: "List all users",
    responses: { 200: "Array of users" },
  })
  findAll(): UserRecord[] {
    return this.usersService.findAll();
  }

  @Get(":id", {
    summary: "Get a user by ID",
    responses: { 200: "Found user", 404: "User not found" },
  })
  findOne(@Param("id") id: string): UserRecord {
    return this.usersService.findOne(id);
  }

  @Patch(":id", {
    summary: "Update a user by ID",
    responses: { 200: "Updated user" },
  })
  update(@Param("id") id: string, @Body() dto: UpdateUserDto): UserRecord {
    return this.usersService.update(id, dto);
  }

  @Delete(":id", {
    summary: "Delete a user by ID",
    status: HttpStatus.NO_CONTENT,
    responses: { 204: "User deleted" },
  })
  remove(@Param("id") id: string): void {
    this.usersService.remove(id);
  }
}
