import { Body, Controller, Get, Post } from "@bunest/core";
import { CurrentUser, Public } from "@bunest/security";
import { AuthService, type AuthenticatedUser } from "./auth.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

@Controller("/auth", { tag: "auth" })
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post("/register", { summary: "Register a new user" })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post("/login", { summary: "Authenticate with email and password" })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Get("/me", { summary: "Return the authenticated user profile" })
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }
}
