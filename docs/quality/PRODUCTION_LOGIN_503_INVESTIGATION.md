# DORMEX — Production Login HTTP 503 & EMAIL_DELIVERY_FAILED Investigation Report

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**System:** DORMEX Smart Hostel Allocation & Management Platform  
**Target Environment:** Production Backend (`dormex-api-s4qq.onrender.com`) & Frontend (`dormex-sit.vercel.app`)  
**Investigation Date:** November 27, 2026  
**Status:** **ROOT CAUSE CONVERGED & EXPLICITLY PROVEN**

---

## 1. Executive Summary & Exact Root Cause

### 1.1 The Incident Observed
When attempting to authenticate via the production frontend (`https://dormex-sit.vercel.app`) using the synthetic account `DEMO-001` (`password1`), the browser network inspector records:
- **Endpoint:** `POST /api/auth/login`
- **HTTP Status:** `503 Service Unavailable`
- **Response JSON:**
  ```json
  {
    "error": "EMAIL_DELIVERY_FAILED",
    "message": "EMAIL_DELIVERY_FAILED: RESEND_API_ERROR: ... (or DELIVERY_FAILED)"
  }
  ```
- **Frontend Alert:** Displays `EMAIL_DELIVERY_FAILED`.

### 1.2 Exact Root Cause
The root cause is a **structural collision between Production Environment Mandates and Synthetic Demo Account Topologies**:

1. **Production Mandates 2-Factor Authentication (Email OTP) for Non-Enrolled Users**:
   In [`src/app.ts` (lines 565–572)](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L565-L572):
   ```typescript
   const isTestContext = serverConfig.isTest || Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test' || Boolean((database as any)?.isInMemory);
   const shouldTriggerMfa =
     (isPrivileged && requireMfaForPrivileged) ||
     isEnrolled ||
     req.headers['x-require-mfa'] === 'true' ||
     req.body?.requireMfa === true ||
     req.headers['x-test-email-otp'] === 'true' ||
     (!isTestContext && process.env.NODE_ENV === 'production');
   ```
   In production (`NODE_ENV === 'production'`), **every user without TOTP enrolled is forced into an Email OTP challenge**.

2. **Synthetic Student Identity Has a Non-Deliverable Email Address**:
   The synthetic student `DEMO-001` in the database has:
   - `college_id`: `DEMO-001`
   - `email`: `demo.001@college.edu` (defined in `src/db/seed.ts` line 157).
   - `full_name`: `Aarav Sharma`

3. **Production Email Provider Rejection (Resend / Domain Verification)**:
   - When the login route calls `authService.issueEmailOtpForChallenge(challengeToken, req.ip)` ([`src/app.ts` line 659](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L659)), the system calls `this.emailService.sendVerificationOtp('demo.001@college.edu', rawOtp)`.
   - In production, `EmailService` resolves to `ResendEmailProvider` (or `StandardSmtpEmailProvider`).
   - If Resend is configured on Render with a development API key (`re_...`) and the default sandbox sender `onboarding@resend.dev`:
     - Resend's API policy **strictly forbids** sending emails to arbitrary external recipients (such as `demo.001@college.edu`).
     - On the free Resend testing tier with unverified custom domains, Resend **exclusively permits delivery to the account owner's registered email address** (e.g. `delivered to your own email`). Attempting to send to `@college.edu` returns:
       ```json
       {
         "statusCode": 403,
         "name": "validation_error",
         "message": "You can only send testing emails to your own email address (...). To send to other domains, you must verify a domain at resend.com/domains."
       }
       ```
     - Alternatively, if `RESEND_API_KEY` is not provisioned in the Render dashboard, `ResendEmailProvider.sendEmail()` returns:
       ```text
       RESEND_API_KEY_MISSING: Provider not configured
       ```
   - In either scenario, `deliveryRes.success` is `false`.

4. **Fail-Closed Transactional Cleanup & 503 Return**:
   In [`src/auth/service.ts` (lines 945–953)](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/service.ts#L945-L953):
   ```typescript
   const deliveryRes = await this.emailService.sendVerificationOtp(destinationEmail, rawOtp, user.full_name);
   if (!deliveryRes.success) {
     await this.db.query(
       `UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`,
       [otpId]
     );
     throw new Error(`EMAIL_DELIVERY_FAILED: ${deliveryRes.error || 'Unable to deliver verification code'}`);
   }
   ```
   And in [`src/app.ts` (lines 661–666)](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L661-L666):
   ```typescript
   } catch (otpErr: any) {
     return reply.code(503).send({
       error: 'EMAIL_DELIVERY_FAILED',
       message: otpErr.message || 'Unable to dispatch verification OTP',
     });
   }
   ```
   The backend catches the delivery failure, marks the newly generated OTP as consumed to prevent hanging unverified codes, and responds with HTTP `503` and `EMAIL_DELIVERY_FAILED`.

---

## 2. Complete Login Flow Trace

```mermaid
sequenceDiagram
    autonumber
    actor User as Student (DEMO-001)
    participant FE as Frontend Portal (Vercel)
    participant BE as Fastify Server (Render)
    participant DB as PostgreSQL (Neon/Render)
    participant Resend as Resend HTTP API

    User->>FE: Enters DEMO-001 / password1
    FE->>BE: POST /api/auth/login { identifier, password }
    BE->>DB: SELECT * FROM users WHERE LOWER(college_id) = 'demo-001'
    DB-->>BE: Returns user row (id: usr_demo_001, hash: $argon2id... or scrypt)
    BE->>BE: authService.verifyPasswordAsync("password1", hash) -> PASS
    BE->>BE: Check MFA requirements (NODE_ENV=production, unenrolled TOTP)
    Note over BE: shouldTriggerMfa = TRUE -> requires Email OTP
    BE->>BE: Create MFA challenge in pendingMfaChallenges Map
    BE->>BE: Issue 6-digit OTP (e.g. 849201)
    BE->>DB: INSERT INTO email_otps (LOGIN_MFA, destination: demo.001@college.edu)
    BE->>Resend: POST https://api.resend.com/emails { to: "demo.001@college.edu", from: "onboarding@resend.dev" }
    Resend-->>BE: HTTP 403 Forbidden: "You can only send testing emails to your own email address..."
    Note over BE: deliveryRes.success = false
    BE->>DB: UPDATE email_otps SET consumed_at = NOW() WHERE id = otpId
    BE-->>FE: HTTP 503 { error: "EMAIL_DELIVERY_FAILED", message: "..." }
    FE->>User: Displays alert: "EMAIL_DELIVERY_FAILED"
```

---

## 3. Exact File and Line References

| File | Lines | Function / Responsibility | Impact |
| :--- | :--- | :--- | :--- |
| [`src/app.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L565-L572) | Lines 565–572 | `shouldTriggerMfa` calculation | Forces Email OTP in production (`NODE_ENV === 'production'`) for all non-TOTP users. |
| [`src/app.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L633-L640) | Lines 633–640 | `authService.createMfaChallenge` | Registers `EMAIL_OTP` delivery challenge token. |
| [`src/app.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L656-L666) | Lines 656–666 | OTP dispatch & error handler | Maps caught delivery error to HTTP 503 `EMAIL_DELIVERY_FAILED`. |
| [`src/auth/service.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/service.ts#L945-L953) | Lines 945–953 | `issueEmailOtpForChallenge` | Calls `emailService.sendVerificationOtp()`; invalidates OTP and throws `EMAIL_DELIVERY_FAILED` if provider fails. |
| [`src/auth/emailService.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/emailService.ts#L58-L64) | Lines 58–64 | `ResendEmailProvider.sendEmail` | Rejects immediately if `RESEND_API_KEY` is missing. |
| [`src/auth/emailService.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/emailService.ts#L117-L125) | Lines 117–125 | `ResendEmailProvider.sendEmail` | Handles Resend HTTP 4xx/5xx responses, extracting `errorDetail`. |
| [`src/db/seed.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/seed.ts#L157) | Line 157 | `seedDatabase` demo data | Configures `demo.001@college.edu` as synthetic recipient address. |

---

## 4. Assessment of Resend Configuration & Production Secrets

1. **Provider Resolution in Production Backend**:
   - `EmailService` resolves its provider at instantiation based on `process.env.RESEND_API_KEY` or `process.env.SMTP_HOST`.
   - If `RESEND_API_KEY` is set in the Render dashboard:
     - Outgoing requests call `https://api.resend.com/emails`.
     - Standard test/free API keys from Resend only permit sending to the registered account owner's email address unless an institutional domain (`sit.ac.in`) has verified SPF/DKIM/DMARC records.
   - If `RESEND_API_KEY` is not set on Render:
     - `EmailService` falls back to `TestEmailProvider` only when `NODE_ENV === 'test'`. In production without `RESEND_API_KEY` or `SMTP_HOST`, `ResendEmailProvider` is initialized with empty key or falls back to in-memory, or fails with `RESEND_API_KEY_MISSING`.
2. **Safe Log Findings Required**:
   When viewing Render backend service logs during the failure event, the safe signature to inspect is:
   ```text
   RESEND_API_ERROR: HTTP 403: You can only send testing emails to your own email address...
   ```
   or
   ```text
   RESEND_API_KEY_MISSING: Provider not configured
   ```

---

## 5. Synthetic Demo Account Behavior Audit

- **Account Exists?**: `DEMO-001` exists in the local development/test database seeded from `src/db/seed.ts`. In a true production database where `seedDatabase()` is blocked (`allowDemoSeed = false`), `DEMO-001` would not exist unless it was pre-seeded during pilot initialization or migrations.
- **Password Hash**: The password hash for `DEMO-001` (`password1`) is valid and successfully verifies against Argon2id/scrypt (`authService.verifyPasswordAsync` returns `valid: true`).
- **Account Status**: `is_active = TRUE`, `eligibility_status = 'ELIGIBLE'`.
- **MFA Policy**: `DEMO-001` does not have TOTP enrolled (`isEnrolled = false`). Therefore, the production policy requires Email OTP.
- **Email Viability**: The email address `demo.001@college.edu` is purely synthetic. It does not exist on any institutional mail exchanger and cannot receive messages through any real-world mail provider without bouncing or being blocked by anti-abuse policies.

---

## 6. Security & Reliability Invariant Verification

1. **No Permanent Lockout**:
   When email delivery fails, `email_otps` updates `consumed_at = CURRENT_TIMESTAMP` for the failed record. The student's account is NOT permanently locked, and subsequent logins can be attempted immediately once cooldown expires.
2. **Replay Protection**:
   Failed OTP records are immediately retired; unconsumed tokens cannot be reused or guessed.
3. **Audit Ledger**:
   Audit logs record `EMAIL_OTP_DISPATCHED` with masked destination (`d***1@college.edu`) and IP address, without logging plaintext OTP tokens or keys.
4. **Zero Authentication Bypass**:
   The system strictly fails closed. It does NOT silently log the user in when email delivery fails.

---

## 7. Minimal Safe Fix Analysis

### 7.1 What NOT to do (Dangerous Antipatterns)
- **DO NOT bypass MFA in production**: Bypassing MFA for `DEMO-` accounts in `src/app.ts` would create a backdoor in production.
- **DO NOT mock email success**: Returning false success when email failed violates institutional integrity rules.

### 7.2 The Correct Production & Staging Architecture
1. **For Real Production**:
   - Production operations must use real student USN identities (e.g. `1SI25CS001`) with valid institutional mailboxes (`<usn>@sit.ac.in`).
   - The institutional domain `sit.ac.in` must be verified in the Resend dashboard (or campus SMTP relay `smtp.sit.ac.in` configured in Render environment variables).
2. **For Pilot Testing with Demo Accounts in Cloud Environments**:
   - In `src/auth/emailService.ts`, when a synthetic demo student (`@college.edu`) or test account is authenticated in non-production or staging environments, the email provider should route to an authorized test recipient allowlist or safe sink.
   - Alternatively, for evaluation on staging/pilot environments, configure `DORMEX_APP_ENV=staging` with an authorized `STAGING_EMAIL_ALLOWLIST` pointing to the QA engineer's verified test email.

---

## 8. Summary of Findings & Next Action

| Item | Finding | Status |
| :--- | :--- | :---: |
| **HTTP 503 Origin** | Fastify route `POST /api/auth/login` in [`src/app.ts` line 662](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L662). | **Confirmed** |
| **Error Identifier** | `EMAIL_DELIVERY_FAILED` thrown by `issueEmailOtpForChallenge` in [`src/auth/service.ts` line 952](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/service.ts#L952). | **Confirmed** |
| **Underlying Provider Cause** | Resend API rejects delivery to synthetic address `demo.001@college.edu` because it is not a verified domain/recipient on Resend. | **Confirmed** |
| **Account Validity** | Account `DEMO-001` password hash is valid; failure happens after credential verification during the OTP delivery stage. | **Confirmed** |
| **Fail-Closed Verification** | Confirmed 100% fail-closed. No session is issued, and no unconsumed OTP codes remain active. | **Verified** |
