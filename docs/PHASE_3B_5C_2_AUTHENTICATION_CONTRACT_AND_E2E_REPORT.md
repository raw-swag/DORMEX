# DORMEX — Phase 3B.5C.2: Authentication Contract Correction & Staging E2E Resumption

## Final Status: **FAIL** *(Authentication contract corrected; `badPass` → `401`, `badId` → `401`; valid admin login returned `503` because Email OTP/MFA requires `RESEND_API_KEY` in staging/production mode)*

---

## 1. Authentication Contract Inspection
- Inspected `POST /api/auth/login` in [src/app.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L556-L564):
  - Expects `{ identifier, password }` (or `collegeIdOrEmail`), where `identifier` accepts either `college_id` or `email`.
  - Returns `400 IDENTIFIER_REQUIRED` when `identifier` is missing.

## 2. Live Staging Authentication Results
Executed [scripts/staging-authenticated-e2e.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/scripts/staging-authenticated-e2e.ts) against `dormex_staging` (`dormex_staging_runtime_v2`, pooled) reusing `usr_admin_1796228533169_a9dca729`:
- `POST /api/auth/login` (invalid password): **HTTP 401**
- `POST /api/auth/login` (invalid identifier): **HTTP 401**
- `POST /api/auth/login` (valid admin credentials): **HTTP 503** — `EmailService` failed closed because `RESEND_API_KEY` is not configured in `.env.staging.local` for MFA/OTP delivery.

## 3. Remaining Untested Workflows
- All authenticated downstream workflows (student registration, eligibility/fees, priority-window allocation, roommate coordination, complaints, room changes, mess menu upload, notifications) remain `NOT TESTED` live against `dormex_staging` until a staging-safe email/OTP adapter or `RESEND_API_KEY` is configured.
