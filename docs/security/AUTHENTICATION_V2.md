# DORMEX — AUTHENTICATION V2 SPECIFICATION & ARCHITECTURE

**Institution**: Siddaganga Institute of Technology, Tumakuru  
**Document**: `docs/security/AUTHENTICATION_V2.md`  
**Security Level**: High-Assurance Institutional Identity & Allocation  

---

## 1. Overview & Architectural Principles

DORMEX Authentication V2 delivers a hardened, production-ready multi-factor authentication (MFA) and account recovery lifecycle. It retains complete backwards compatibility with existing institutional identity models (`students`, `users`, and `user_mfa_settings`) while eliminating single-factor bypasses, credential enumeration, and session reuse vulnerabilities.

Key architectural tenets:
1. **Never create a fully authenticated session before MFA verification**: Passwords verify identity to produce an ephemeral, tightly-scoped challenge token, never an active session cookie.
2. **Two-Method Verification Hierarchy**:
   - Accounts enrolled in authenticator apps (TOTP) receive a 6-digit RFC 6238 time-step challenge.
   - Accounts without an enrolled authenticator receive a cryptographically secure 6-digit Email OTP sent strictly to their verified institutional email.
3. **Strict Role-Based MFA Policy**:
   - Privileged roles (`SUPER_ADMIN`, `CHIEF_WARDEN`, `WARDEN`, `DEPUTY_WARDEN`) strictly mandate RFC 6238 TOTP. Unenrolled privileged accounts are forced into an immediate enrollment gate (`TOTP_ENROLLMENT`) before accessing administrative endpoints.
   - Student and Office roles support both TOTP and verified Email OTP.
4. **Anti-Replay & Ephemeral Lifetimes**:
   - TOTP codes enforce atomic database timestep guards (`last_verified_step < $step`).
   - Email OTPs are single-use, hashed with SHA-256 at rest, enforce a 60-second resend cooldown, expire after 5 minutes, and invalidate prior issued codes on replacement.

---

## 2. Authentication Flow & State Transitions

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Student / Admin / Office)
    participant Client as DORMEX Frontend
    participant Server as Fastify API Gateway
    participant Auth as AuthService & Policy
    participant DB as PostgreSQL Database
    participant Mailer as Email Provider Adapter

    User->>Client: Enters Identifier & Password
    Client->>Server: POST /api/auth/login { identifier, password }
    Server->>DB: Query authoritative user, password_hash, role
    Server->>Auth: Verify password (Argon2id / scrypt upgrade)
    
    alt Password Invalid or Account Inactive
        Auth-->>Client: 401 Unauthorized (Dummy work performed against enumeration)
    else Password Valid
        Server->>DB: Check user_mfa_settings (is_enabled)
        alt TOTP Enrolled
            Auth->>Server: Issue in-flight challenge token (mfa_method: 'TOTP', 5m TTL)
            Server-->>Client: 200 OK { mfaRequired: true, mfaMethod: 'TOTP', challengeToken }
            User->>Client: Enters 6-digit authenticator code
            Client->>Server: POST /api/auth/mfa/verify { challengeToken, code }
            Server->>Auth: Verify TOTP against AES-256-GCM secret & check last_verified_step
            Auth->>DB: Atomically bump last_verified_step
        else TOTP Not Enrolled (Privileged Role)
            Auth->>Server: Issue enrollment challenge token (mfa_method: 'TOTP_ENROLLMENT')
            Server-->>Client: 200 OK { mfaRequired: true, mfaMethod: 'TOTP_ENROLLMENT' }
        else TOTP Not Enrolled (Student / Non-Privileged)
            Auth->>DB: Store single-use SHA-256 OTP hash & challenge
            Auth->>Mailer: Dispatch 6-digit code to verified registered email
            Server-->>Client: 200 OK { mfaRequired: true, mfaMethod: 'EMAIL_OTP', maskedEmail }
            User->>Client: Enters 6-digit email OTP
            Client->>Server: POST /api/auth/mfa/verify { challengeToken, code }
            Server->>Auth: Constant-time hash verification & single-use consumption
        end
        Server->>Client: Set-Cookie: token (HttpOnly, SameSite=Lax, Secure); 200 OK { session }
    end
```

---

## 3. Role-Based MFA Policy Matrix

| Institutional Role | Primary Enforced Method | Fallback / Enrollment Behavior | Privileged Step-Up Required |
|---|---|---|---|
| `SUPER_ADMIN` | `MANDATORY_TOTP` | Forced `TOTP_ENROLLMENT` on login if unenrolled | Yes |
| `CHIEF_WARDEN` | `MANDATORY_TOTP` | Forced `TOTP_ENROLLMENT` on login if unenrolled | Yes |
| `WARDEN` | `MANDATORY_TOTP` | Forced `TOTP_ENROLLMENT` on login if unenrolled | Yes |
| `DEPUTY_WARDEN` | `MANDATORY_TOTP` | Forced `TOTP_ENROLLMENT` on login if unenrolled | Yes |
| `HOSTEL_OFFICE` | `TOTP_OR_EMAIL_OTP` | Seamless Email OTP if TOTP unenrolled | Optional |
| `PROCTOR` | `TOTP_OR_EMAIL_OTP` | Seamless Email OTP if TOTP unenrolled | Optional |
| `STUDENT` | `TOTP_OR_EMAIL_OTP` | Seamless Email OTP if TOTP unenrolled | No |

---

## 4. Account Recovery Scenarios

### Scenario A: User Lost Authenticator Access
- **Endpoint**: `POST /api/auth/recovery/request-lost-authenticator`
- **Verification**: Generates a 6-digit recovery OTP dispatched strictly to the verified registered email. Returns a neutral response to prevent account enumeration.
- **Completion**: `POST /api/auth/recovery/complete-lost-authenticator`
- **Safeguards**:
  - Atomically validates the recovery OTP.
  - Deletes `user_mfa_settings` row for the user.
  - Increments `session_version` to invalidate all existing sessions globally.
  - Generates a short-lived, single-use recovery grant (15-minute TTL).
  - Prompts immediate mandatory TOTP re-enrollment.

### Scenario B: User Cannot Access Registered Email
- Direct self-service email OTP is refused if email is inaccessible.
- **Workflow**: In-person institutional identity verification at the Hostel Office Desk (`OFF001`) or Super Admin desk.
- **Endpoint**: `POST /api/auth/office/update-student-email`
- **Enforcement**:
  - Restricted to `HOSTEL_OFFICE` and `SUPER_ADMIN` roles.
  - Mandatory documented reason and ID verification note (minimum 10 characters).
  - Increments `session_version` to terminate active sessions.
  - Emits immutable audit log with operator ID, target ID, old email, new email, and verification reason.
  - Dispatches an advisory notification to the previous email address where possible.

### Scenario C: Emergency Recovery Codes
- **Format**: 8 codes formatted as `XXXX-XXXX-XXXX` (Base32 unambiguous charset).
- **Storage**: Stored as Argon2id hashes in `user_mfa_settings.recovery_code_hashes`.
- **Redemption**: `POST /api/auth/mfa/recovery`
- **Guarantees**:
  - Constant-time verification against stored hashes.
  - Consumed hash is atomically removed from the array.
  - Grants a restricted 15-minute emergency recovery session requiring immediate authenticator re-enrollment.
  - Cannot be re-used.

---

## 5. Security & Cryptographic Guarantees

1. **Passwords**: Argon2id (`timeCost: 3, memoryCost: 65536, parallelism: 4`).
2. **TOTP Secrets**: 20-byte cryptographically secure random entropy (160 bits), encrypted at rest with AES-256-GCM (key versioned).
3. **Email OTPs**: Cryptographically secure integers (`crypto.randomInt(100000, 1000000)`), stored exclusively as SHA-256 hashes (`email_otps.otp_hash`).
4. **Rate Limiting**: Cooldown of 60 seconds per challenge, maximum 5 attempts per OTP.
5. **Anti-Enumeration**: Dummy password hash verifications executed on non-existent accounts to eliminate timing side-channels.
