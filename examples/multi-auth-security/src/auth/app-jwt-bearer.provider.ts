import { Injectable } from "@bunest/core";
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from "@bunest/security/auth";
import { IdentityStore, type AppUser } from "./identity.store";

@Injectable()
export class AppJwtBearerProvider extends JwtBearerProvider<AppUser> {
  constructor(
    registry: AuthenticationRegistry,
    private readonly store: IdentityStore,
  ) {
    super();
    registry.registerProvider(this, { order: 0 });
  }

  validate(claims: JwtClaims): AppUser | null {
    if (typeof claims.sub !== "string") return null;
    return this.store.findUserById(claims.sub) ?? null;
  }
}
