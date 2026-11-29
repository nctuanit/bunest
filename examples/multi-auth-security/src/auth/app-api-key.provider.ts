import { Injectable } from "@bunest/core";
import {
  ApiKeyProvider,
  AuthenticationRegistry,
  type ApiKeyRecord,
} from "@bunest/security/auth";
import { IdentityStore, type AppUser } from "./identity.store";

@Injectable()
export class AppApiKeyProvider extends ApiKeyProvider<AppUser> {
  constructor(
    registry: AuthenticationRegistry,
    private readonly store: IdentityStore,
  ) {
    super({ prefix: "bnst" });
    registry.registerProvider(this, { order: 10 });
  }

  protected findKey(id: string): ApiKeyRecord<AppUser> | null {
    const keyRecord = this.store.findApiKey(id);
    if (!keyRecord) return null;
    const user = this.store.findUserById(keyRecord.userId);
    if (!user) return null;
    return { hash: keyRecord.hash, user };
  }
}
