import { Module } from "@bunest/core";
import { AuthenticationModule } from "@bunest/security/auth";
import { AuthorizationModule } from "@bunest/security/authz";
import { AppApiKeyProvider } from "./auth/app-api-key.provider";
import { AppJwtBearerProvider } from "./auth/app-jwt-bearer.provider";
import { AuthController } from "./auth/auth.controller";
import { IdentityStore } from "./auth/identity.store";
import { DocumentPolicy } from "./documents/document.policy";
import { DocumentsController } from "./documents/documents.controller";

const ACCESS_TOKEN_KEY =
  Bun.env.JWT_SECRET ?? "bunest-demo-jwt-signing-secret-min-32-bytes!";
const MFA_ENCRYPTION_KEY =
  Bun.env.MFA_ENCRYPTION_KEY ?? "bunest-demo-mfa-aes-gcm-key-32bytes!";

@Module({
  imports: [
    AuthenticationModule.forRoot({
      allowInMemoryStorage: true,
      accessToken: {
        key: ACCESS_TOKEN_KEY,
        ttl: "15m",
      },
      refreshToken: {
        ttl: "7d",
      },
      mfa: {
        issuer: "BunestSecurityDemo",
        encryption: { keys: [MFA_ENCRYPTION_KEY] },
      },
    }),
    AuthorizationModule.forRoot(),
  ],
  controllers: [AuthController, DocumentsController],
  providers: [
    IdentityStore,
    DocumentPolicy,
    AppJwtBearerProvider,
    AppApiKeyProvider,
  ],
})
export class AppModule {}
