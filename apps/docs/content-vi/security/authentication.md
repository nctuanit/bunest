# Xác thực (Authentication)

**`@bunest/security/auth`** là hệ thống xác thực zero-dependency của Bunest xây dựng trực tiếp trên WebCrypto và `Bun.password` (Argon2id) — hỗ trợ phiên đăng nhập (sessions), Bearer JWT/JWKS, refresh-token rotation families kèm phát hiện dùng lại token, TOTP MFA, magic links, OIDC/OAuth2 và API keys.

## Cài đặt

```bash
bun add @bunest/security
```

## Tổng quan kiến trúc

Mọi chiến lược xác thực đều cắm vào `AuthenticationModule` thống nhất và giải mã danh tính người dùng vào `AuthenticationContext`:

| Chiến lược | Trường hợp sử dụng | Nền tảng kỹ thuật |
| --- | --- | --- |
| **Sessions** | Ứng dụng web, UI SSR, thu hồi phiên tức thì phía server | Cookie `HttpOnly` + `SameSite` + `SessionStore` |
| **JWT / JWKS** | API stateless cho mobile & SPA, hệ thống định danh liên kết | WebCrypto thuần (`HS256`, `RS256`, `ES256`, `EdDSA`) |
| **Refresh Token Families** | Phiên dài hạn có phát hiện đánh cắp/tái sử dụng token | Store xoay vòng theo family (thu hồi cả family khi bị replay) |
| **API Keys** | Tích hợp machine-to-machine & developer tokens | Kiểm tra prefix + secret đã băm |
| **TOTP MFA & Magic Links** | Xác thực 2 lớp & đăng nhập không mật khẩu | TOTP chuẩn RFC 6238 & token dùng một lần có hạn |
| **Passkeys / WebAuthn (FIDO2)** | Đăng nhập sinh trắc học / khóa phần cứng chống phishing | `WebAuthnService` thuần Bun (CBOR/COSE `ES256`, `RS256`, `EdDSA`) |
| **OIDC / OAuth2** | Đăng nhập mạng xã hội & SSO doanh nghiệp (Google, GitHub, Microsoft, Okta) | PKCE `S256` + xác thực state/nonce |
| **Tích hợp Auth hiện đại** | Cắm trực tiếp Better Auth, Clerk, Supabase, Auth0, Auth.js, Lucia | `BetterAuthModule`, `ExternalJwtAuthModule`, `WebAuthModule` |

## Cấu hình Module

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

## Bảo vệ route với `@Authenticate()` & `@CurrentSession()`

Gắn `@Authenticate()` ở mức controller hoặc handler, rồi trích xuất thông tin user/session bằng `@CurrentUser()` và `@CurrentSession()`:

Ví dụ này giả định ứng dụng đã đăng ký provider trả về user có `id`, `email` và session có `expiresAt`. `AuthenticationModule.forRoot({})` khởi tạo module và guard. Đăng ký provider để guard đọc credential. Xem [ví dụ có luồng đăng nhập](https://github.com/nctuanit/bunest/tree/main/examples/modern-auth-integrations).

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

## Băm mật khẩu an toàn với `PasswordHasher`

Luôn dùng `PasswordHasher` (sử dụng `Bun.password` Argon2id với cấu hình bộ nhớ/thời gian an toàn mặc định):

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
      throw new UnauthorizedException("Thông tin đăng nhập không hợp lệ");
    }
  }
}
```

## Xoay vòng Refresh Token & Phát hiện tái sử dụng

Bunest theo dõi refresh token đã xoay vòng theo family. Khi phát hiện một token đã dùng bị gửi lại, Bunest thu hồi family và phát sự kiện xác thực. Access token đã cấp vẫn tuân theo cơ chế xác minh và hết hạn của provider. Thu hồi refresh family riêng lẻ không làm JWT mất hiệu lực ở mọi nơi xác minh.

## Chuẩn giao thức và cấu hình triển khai

- **Phiên trình duyệt.** Dùng HTTPS và cookie `Secure`, `HttpOnly` trên production. Chọn `SameSite` phù hợp với cách triển khai và cấu hình CSRF riêng cho thao tác ghi dựa vào cookie. Dùng store chung nếu các replica cần thấy cùng phiên hoặc trạng thái thu hồi. [Cookie và CORS](/techniques/cookies-cors)
- **JWT và JWKS.** Cấu hình issuer, audience, thuật toán ký được phép và khóa xác minh hoặc URL JWKS tin cậy. Dùng access token dành cho API này. ID token của OIDC xác nhận danh tính người dùng với client và có luồng kiểm tra riêng. [JWT Best Current Practices (RFC 8725)](https://www.rfc-editor.org/rfc/rfc8725.html) · [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)
- **OAuth 2.0 và OIDC.** Dùng authorization code flow với PKCE `S256`, redirect URI khớp chính xác với URI đã đăng ký và state gắn với trình duyệt đã gửi yêu cầu. Với OIDC, kiểm tra issuer, audience, chữ ký, thời hạn và nonce nếu đã gửi nonce. API profile của nhà cung cấp OAuth 2.0 có luồng tích hợp riêng với bước xác minh ID token OIDC. [OAuth 2.0 Security Best Current Practice (RFC 9700)](https://www.rfc-editor.org/rfc/rfc9700.html) · [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)
- **Passkey.** Cấu hình relying-party ID và origin tin cậy theo môi trường triển khai. Dùng challenge ngắn hạn một lần và lưu credential qua các lần khởi động lại. Chọn yêu cầu xác minh người dùng theo thao tác. [Web Authentication (W3C)](https://www.w3.org/TR/webauthn-3/)

## Kiểm thử Custom Store (`@bunest/security/testing`)

Khi tự triển khai `SessionStore` hoặc `RefreshTokenStore` (PostgreSQL, Redis, DynamoDB), hãy chạy bộ test `authenticationStoreContract()` từ `@bunest/security/testing` để kiểm tra hết hạn, xoay vòng đồng thời và thu hồi family.

> info **Bước tiếp theo** Xem hướng dẫn cắm trực tiếp Better Auth, Clerk, Supabase, Auth0, Auth.js và Lucia tại [Tích hợp Auth hiện đại](/security/modern-auth-integrations), kết hợp phân quyền ABAC tại [Phân quyền (Authorization)](/security/authorization) và cấu hình bảo mật tổng thể tại [Security Module](/security/security-module).
