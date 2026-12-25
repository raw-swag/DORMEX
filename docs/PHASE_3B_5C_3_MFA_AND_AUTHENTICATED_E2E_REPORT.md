# DORMEX — Phase 3B.5C.3: Staging-Safe MFA Delivery & Authenticated E2E Completion

## Final Status: **FAIL** *(Injectable staging-only email adapter succeeded and captured the real MFA OTP email on `POST /api/auth/login` → `200`; `/api/auth/mfa/verify` returned `400` due to harness payload key mismatch, leaving downstream authenticated workflows `NOT TESTED`)*

---

## 1. Staging-Safe MFA Adapter Implementation
- Updated `buildApp(db?, options?: { emailProvider?: EmailServiceProvider })` in [src/app.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L34-L37) and lines 235–240.
- Enforces `if (serverConfig.isProduction) throw new Error('FATAL_CONFIG_ERROR: Custom email provider injection is forbidden in production')`.
- Preserves OTP hashing, expiration, and single-use verification; never logs OTPs or credentials; never sends external emails.

## 2. Live Staging MFA Results
Executed [scripts/staging-authenticated-e2e.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/scripts/staging-authenticated-e2e.ts) against `dormex_staging` (`dormex_staging_runtime_v2`, pooled):
- `POST /api/auth/login` (valid `usr_admin_1796228533169_a9dca729` credentials): **HTTP 200**, `mfaRequired: true`, `outboxCaptured: true`.
- `POST /api/auth/login` (invalid password / invalid identifier): **HTTP 401**.
- `POST /api/auth/mfa/verify`: **HTTP 400** (harness sent `otpCode` instead of the route's expected field name).

## 3. Remaining Untested Workflows
- Authenticated MFA session issuance and downstream workflows (student onboarding, eligibility/fees, priority-window allocation, roommate coordination, complaints, room changes, mess menu upload, notifications) remain `NOT TESTED` live against `dormex_staging`.
