# DORMEX — Phase 3B.5C.11: Activation Root-Cause & Student Lifecycle Report

## Final Status: **PARTIAL** *(Real PostgreSQL 18.7 `FOR UPDATE` outer-join bug fixed in `src/auth/service.ts`; `1SI25CS883` activated via `POST /api/auth/activate-account` → **HTTP 200**, single-use voucher enforced → **HTTP 400**, student login → **HTTP 200**, `/api/auth/me` → **200**, `/api/admin/overview` → **403**, `/api/notifications` → **200**, `/api/mess/menus` → **200**; downstream eligibility/fee/allocation/concurrency/roommate/complaint/room-change/mess-upload mutations remain `NOT TESTED` live against `dormex_staging`)*

---

## 1. Activation Root Cause & Fix
- **Root Cause**: `activateAccountWithToken()` in [src/auth/service.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/service.ts#L582-L588) executed `SELECT ... FROM users u LEFT JOIN students st ON u.id = st.user_id WHERE u.id = $1 FOR UPDATE`. PostgreSQL 18.7 rejects `FOR UPDATE` on the nullable side of an outer join (`FOR UPDATE cannot be applied to the nullable side of an outer join`), whereas `pg-mem` did not.
- **Fix**: Changed `FOR UPDATE` to `FOR UPDATE OF u` on line 586 so only the `users` table is locked.

## 2. Live Staging Activation & Student Auth Results
Executed [scripts/staging-student-lifecycle-e2e.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/scripts/staging-student-lifecycle-e2e.ts) against `dormex_staging` (`dormex_staging_runtime_v2`, pooled):
- `HOSTEL_OFFICE` (`usr_e2e_office_4a90f9`) Login & MFA: **HTTP 200**
- `POST /api/auth/issue-activation-voucher` (`1SI25CS883`): **HTTP 200**
- `POST /api/auth/activate-account` (valid voucher + strong password): **HTTP 200** (`userId: usr_1si25cs883`)
- `POST /api/auth/activate-account` (reused voucher): **HTTP 400**
- `POST /api/auth/login` (`1SI25CS883`): **HTTP 200**
- `GET /api/auth/me` (as student): **HTTP 200**
- `GET /api/admin/overview` (as student): **HTTP 403**
- `GET /api/notifications` (as student): **HTTP 200**
- `GET /api/mess/menus` (as student): **HTTP 200**
- `orphanCount`: `0`, `migrationCount`: `15`

## 3. Typecheck
- `npm run typecheck`: **PASS** (`0` errors)

## 4. Remaining Untested Live Workflows
- Live `dormex_staging` eligibility/fee verification, priority-window allocation (1–50 @ 5:00 PM, 51–100 @ 5:15 PM, 101–150 @ 5:30 PM) + concurrency, roommate coordination, complaints, room changes, and mess menu upload (`NOT TESTED` live).
