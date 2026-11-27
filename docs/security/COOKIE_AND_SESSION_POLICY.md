# DORMEX — COOKIE AND SESSION SECURITY POLICY

**Institution**: Siddaganga Institute of Technology, Tumakuru  
**Document**: `docs/security/COOKIE_AND_SESSION_POLICY.md`  

---

## 1. Cookie Configuration & Security Attributes

All authenticated sessions in DORMEX are anchored to server-authoritative, cryptographically signed HttpOnly cookies:

| Attribute | Value / Behavior | Security Purpose |
|---|---|---|
| **Name** | `token` | Primary session cookie containing signed JWT |
| **HttpOnly** | `true` | Prevents token theft via Cross-Site Scripting (XSS) |
| **Secure** | `true` in production (`NODE_ENV=production`) | Enforces TLS transit; cookies never transmitted over cleartext HTTP |
| **SameSite** | `Lax` | Mitigates Cross-Site Request Forgery (CSRF) across third-party navigations |
| **Path** | `/` | Confined strictly to application paths |
| **Domain** | Omitted | Prevents unintended sub-domain cookie leakage |
| **Max-Age / Expires** | `24h` (or `15m` for restricted recovery sessions) | Aligns client storage with server-side JWT expiration |

---

## 2. Session Invalidation & Epoch Protection

1. **Epoch Versioning (`session_version`)**:
   - The authoritative `users` table maintains an integer epoch counter `session_version`.
   - Every issued JWT token includes a `ver` claim reflecting the active session epoch.
   - On password reset, authenticator recovery, administrative email changes, or global logout, `session_version = session_version + 1` is executed atomically.
   - Any prior token carrying an outdated version is rejected with `401 Unauthorized: Session revoked`.

2. **Logout Implementation**:
   - Calling `POST /api/auth/logout` clears the cookie via `Set-Cookie: token=; Max-Age=0; Path=/`.
   - When `revokeAllSessions: true` is passed, it additionally increments `session_version` in the database, invalidating all sessions across all devices.

---

## 3. CSRF Protection for State-Changing Mutations

DORMEX enforces a pre-validation mutation guard on all state-changing HTTP requests (`POST`, `PUT`, `PATCH`, `DELETE`):
- If a request is authenticated via the session cookie (`token`), its `Origin` or `Referer` header must match the whitelist configured in `corsAllowedOrigins`.
- Cross-origin mutations missing an approved origin header fail closed with `403 Forbidden: CSRF_PROTECTION_VIOLATION`.
- Public unauthenticated endpoints (login, OTP verification, password reset, account activation) are exempted.

---

## 4. Privacy & Cookie Consent Compliance

- **Essential Cookies Only**: DORMEX uses strictly essential authentication and security cookies necessary for university room booking and identity verification.
- **No Third-Party Trackers**: No advertising trackers, behavioral cookies, or analytics scripts are deployed.
- **User Notice**: A non-intrusive `CookieNoticeBanner` is displayed on initial visit informing users of essential security cookies, with an expandable details panel.
