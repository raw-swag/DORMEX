# DORMEX — Phase 3B.5C.14.9.6: Fee Verification & Mess Menu HTTP 400 Root-Cause Resolution Report

**Status:** **PARTIAL** *(Both HTTP 400 root causes were resolved at the source-contract level and verified on live `dormex_staging` (`gj_1796504120495`): **`PUT /api/students/:id/verify-fee`** (`HOSTEL_OFFICE`) returned **200**, and **`POST /api/mess/menus`** (`WARDEN`) returned **201** (`menu_1796504135512_jwhqvx`). **I-01 (RBAC)**, **J-01 (Notifications)**, and **H-01 Mess Menu** **PASS**. **G-01 Roommate acceptance** advanced past `stuA` and was blocked by `FEE_NOT_VERIFIED` on invited `stuB` (who was not yet fee-verified in the harness).)*

## 1. Exact HTTP 400 Root Causes
1. **Fee Verification (`PUT /api/students/:id/verify-fee`)**: `studentRegistry.verifyFeePayment` (`src/student/registry.ts:431-435`) expects `{ status: 'VERIFIED' | 'REJECTED' }`, whereas the harness sent `{ feeStatus: 'VERIFIED' }`. Fixing the harness payload to `{ status: 'VERIFIED' }` returned **200**.
2. **Mess Menu (`POST /api/mess/menus`)**: `messMenuService.uploadMenu` (`src/operations/messMenuService.ts:21-30`) expects snake_case `{ week_start_date, week_end_date, image_base64, original_filename, content_type }`, whereas the harness sent camelCase `weekStartDate`/`weekEndDate`. Fixing the harness payload returned **201** (`menu_1796504135512_jwhqvx`).

## 2. Live Staging Results (`runId: gj_1796504120495`, `dormex_staging`, PostgreSQL 18.7)
- **WARDEN & HOSTEL_OFFICE MFA**: `warden: 200` (`wardenMfaEnrolled: true`), `office: 200` (`officeMfaEnrolled: true`) → **PASS**.
- **Fee Verification**: `unauth: 403`, `verifyA` (`HOSTEL_OFFICE`): **200** → **PASS**.
- **Mess Menu**: `unauth: 403`, `invalid: 400`, `create: 201` (`menu_1796504135512_jwhqvx`), `list: 200` → **PASS**.
- **G-01 (Roommate)**: `create: 201`, `unauthRespond: 403`, `list: 200`, `accept: 400` (`FEE_NOT_VERIFIED: Invited student (1SI25CS95972) fee status is UNPAID`) → **PARTIAL**.
- **H-01 (Complaints & Room Change)**: `complaints.create: 201`, `roomChange.create: 201` → **PARTIAL** (creation verified).
- **I-01 (Admin & RBAC)** & **J-01 (Notifications)**: **PASS**.
- **DB Integrity & Cleanup**: `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`, `migCount: 15`, all synthetic records cleaned up.
