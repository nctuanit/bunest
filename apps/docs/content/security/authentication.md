# Authentication

**`@bunest/security/auth`** is Bunest's zero-dependency identity and authentication engine built on native WebCrypto and `Bun.password` (Argon2id). It supports stateful sessions, Bearer JWT/JWKS, refresh-token rotation families with automatic reuse detection, TOTP MFA, magic links, OIDC/OAuth2, and scoped API keys.

## Installation

```bash
bun add @bunest/security
```

## Architecture Overview

Every authentication strategy plugs into a unified `AuthenticationModule` and resolves a normalized principal into `AuthenticationContext`:

| Strategy | Use Case | Backing Primitive |
| --- | --- | --- |
| **Sessions** | Web apps, server-rendered UIs, instant server-side revocation | `HttpOnly` + `SameSite` cookies + `SessionStore` |
| **JWT / JWKS** | Stateless mobile & SPA APIs, federated identity providers | Native WebCrypto (`HS256`, `RS256`, `ES256`, `EdDSA`) |
| **Refresh Token Families** | Long-lived sessions with theft/reuse detection | Rotating family store (revokes entire family on replay) |
| **API Keys** | Machine-to-machine integrations & developer tokens | Prefix + hashed secret verification |
| **TOTP MFA & Magic Links** | Step-up 2FA & passwordless sign-in | RFC 6238 TOTP & single-use expiring tokens |
| **Passkeys / WebAuthn (FIDO2)** | Phishing-resistant biometric / hardware sign-in | Native CBOR/COSE `WebAuthnService` (`ES256`, `RS256`, `EdDSA`) |
| **OIDC / OAuth2** | Social login & enterprise SSO (Google, GitHub, Microsoft, Okta) | PKCE `S256` + state/nonce verification |
| **Modern Ecosystem Adapters** | Drop-in Better Auth, Clerk, Supabase, Auth0, Auth.js, Lucia | `BetterAuthModule`, `ExternalJwtAuthModule`, `WebAuthModule` |

## Module Configuration

@@filename(app.module.ts)

```ts
import { Module } from "@bunest/core";
import { AuthenticationModule } from "@bunest/security/auth";

@Module({
  imports: [
    AuthenticationModule.forRoot({}),
  ],
})
export class AppModule {}
```

## Protecting Routes with `@Authenticate()` & `@CurrentSession()`

Apply `@Authenticate()` at the controller or handler level, and inject the resolved session or user with `@CurrentSession()` / `@CurrentUser()`:

This controller assumes a registered provider that returns a user with `id` and `email` and a session with `expiresAt`. `AuthenticationModule.forRoot({})` initializes the module and its guard. Register a credential provider for the guard to use. See the [runnable sign-in example](https://github.com/nctuanit/bunest/tree/main/examples/modern-auth-integrations).

@@filename(account.controller.ts)

```ts
import { Controller, Get } from "@bunest/core";
import { Authenticate, CurrentSession, CurrentUser, Public } from "@bunest/security/auth";

@Authenticate()
@Controller("account")
export class AccountController {
  @Get("me")
  getProfile(
    @CurrentUser() user: { id: string; email: string },
    @CurrentSession() session: { id: string; expiresAt: Date },
  ) {
    return { id: user.id, email: user.email, expiresAt: session.expiresAt };
  }

  @Public()
  @Get("status")
  status() {
    return { ok: true };
  }
}
```

## Password Hashing with `PasswordHasher`

Never roll custom password hashing. Use `PasswordHasher` (powered by `Bun.password` Argon2id with safe memory/time defaults):

@@filename(auth.service.ts)

```ts
import { Injectable, UnauthorizedException } from "@bunest/core";
import { PasswordHasher } from "@bunest/security/auth";

@Injectable()
export class AuthService {
  constructor(private readonly passwords: PasswordHasher) {}

  hashForStorage(plainPassword: string) {
    return this.passwords.hash(plainPassword);
  }

  async verifyLogin(plainPassword: string, storedHash: string) {
    const valid = await this.passwords.verify(plainPassword, storedHash);
    if (!valid) {
      throw new UnauthorizedException("Invalid credentials");
    }
  }
}
```

## Refresh-Token Rotation & Reuse Detection

Bunest tracks rotated refresh tokens by family. Presenting a previously spent token triggers family revocation and an authentication event when reuse detection identifies the replay. Treat this as a signal to investigate. Access tokens already issued follow the verification and expiry rules of their provider, so revoking a refresh family alone does not invalidate a JWT at every verifier.

## Protocol references and deployment settings

- **Browser sessions.** Use HTTPS and secure, HTTP-only cookies in production. Choose `SameSite` for the actual deployment and configure CSRF protection separately for cookie-authenticated writes. Use a shared store when replicas need to see the same sessions or revocations. [Cookies and CORS](/techniques/cookies-cors)
- **JWT and JWKS.** Configure the expected issuer, audience, permitted signing algorithm, and a trusted verification key or JWKS URL. Use access tokens intended for this API. An OIDC ID token identifies the user to its client and belongs to a separate validation flow. [JWT Best Current Practices (RFC 8725)](https://www.rfc-editor.org/rfc/rfc8725.html) · [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)
- **OAuth 2.0 and OIDC.** Use authorization code flow with PKCE `S256`, an exact registered redirect URI, and state bound to the requesting browser. For OIDC, validate the issuer, audience, signature, expiration, and nonce when one was sent. A provider's OAuth 2.0 profile endpoint is a separate integration from OIDC ID-token validation. [OAuth 2.0 Security Best Current Practice (RFC 9700)](https://www.rfc-editor.org/rfc/rfc9700.html) · [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)
- **Passkeys.** Configure the relying-party ID and trusted origin for the deployment. Keep short-lived challenges single-use and persist credential records across restarts. Choose user-verification requirements appropriate to the action. [Web Authentication (W3C)](https://www.w3.org/TR/webauthn-3/)

## Testing Custom Stores (`@bunest/security/testing`)

If you implement a custom `SessionStore` or `RefreshTokenStore` (for PostgreSQL, Redis, or DynamoDB), verify it against the `authenticationStoreContract()` suite exported from `@bunest/security/testing` to exercise expiration, concurrent rotation, and family revocation.

> info **Next Steps** Integrate external modern providers in [Modern Auth Integrations (Better Auth, Clerk, Supabase, Auth0, Auth.js, Lucia)](/security/modern-auth-integrations), add policy-based access control in [Authorization](/security/authorization), or configure hardening headers & rate limits in [Security Module](/security/security-module).
