# DORMEX — Phase 3B.5C.14.9.4: WARDEN MFA Root-Cause Resolution & Dependent Workflow Closure Report

**Status:** **PARTIAL** *(Legitimate `WARDEN` MFA (`EMAIL_OTP` via `/api/auth/mfa/verify`) now **PASSES** (`wardenMfaEnrolled: true`). **I-01 (RBAC)** and **J-01 (Notifications)** **PASS** on live `dormex_staging`. Dependent staff mutations revealed exact role/payload contracts: `PUT /api/students/:id/verify-fee` requires `HOSTEL_OFFICE` (`WARDEN` → `403`), and `POST /api/mess/menus` expects `weekStartDate`/`weekEndDate` (`VALIDATION_ERROR: Week start and end dates are required`).)*

## 1. WARDEN MFA Root Cause & Resolution
- **Root Cause**: `POST /api/auth/login` for `WARDEN` returns `{ mfaRequired: true, mfaEnrolled: false, mfaMethod: 'EMAIL_OTP', challengeToken, maskedEmail }`, not `TOTP_ENROLLMENT`.
- **Resolution**: Implemented legitimate `EMAIL_OTP` verification in `scripts/staging-workflows-gj-e2e.ts` by reading the 6-digit OTP from the in-memory `emailProvider` outbox and calling `POST /api/auth/mfa/verify` → `wardenMfaEnrolled: true`, genuine JWT issued.

## 2. Live Staging Results (`runId: gj_1796503455449`, `dormex_staging`, PostgreSQL 18.7)
- **WARDEN MFA**: `warden: 200`, `wardenMfaEnrolled: true` → **PASS**.
- **Fee Verification**: `unauth: 403`, `verifyA` (`WARDEN`): `403` (requires `HOSTEL_OFFICE`).
- **G-01 (Roommate)**: `create: 201`, `unauthRespond: 403`, `list: 200`, `accept: 400` (`FEE_NOT_VERIFIED`).
- **H-01 (Complaints)**: `create: 201` (`cmp_1796503465699_s28txo`), `invalid: 400`.
- **H-01 (Room Change)**: `create: 201` (`rcr_cyc_gj_1796503455449_prof_gj_1796503455449_a_1796503466649`).
- **H-01 (Mess Menu)**: `unauth: 403`, `list: 200`, `create: 400` (`VALIDATION_ERROR: Week start and end dates are required`).
- **I-01 (Admin & RBAC)**: `unauthExec: 401`, `studentExec: 403`, `studentLogs: 403` → **PASS**.
- **J-01 (Notifications)**: `list: 200` (`notifCount: 1`), `markRead1: 200`, `markRead2: 200` → **PASS**.
- **DB Integrity & Cleanup**: `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`, `migCount: 15`, all synthetic records cleaned up.
