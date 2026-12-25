# DORMEX — PHASE 3B.5C.14.6: INSTITUTIONAL AUTHENTICATION & STUDENT ONBOARDING ROOT-CAUSE REPORT

**Status:** **PASS** (for Phase 3B.5C.14.6 scope: both `institutional_auth_stage1.test.ts` [13/13] and `student_identity_onboarding.test.ts` [13/13] now pass, `priority_enforcement_and_auth.test.ts` remains 15/15, and `typecheck` / `build:server` / `build:client` pass. Overall DORMEX platform status remains **PARTIAL** pending staging E2E and full-suite serial/priority-boundary closure).

## 1. Root Cause Summary
Both `tests/institutional_auth_stage1.test.ts` (1 failure) and `tests/student_identity_onboarding.test.ts` (4 failures) shared a single root cause in `src/auth/service.ts` (`activateAccountWithToken`, lines 582–588):

- **Defect**: `SELECT ... FROM users u LEFT JOIN students st ON u.id = st.user_id WHERE u.id = $1 FOR UPDATE OF u`
- **Why it failed**: `pg-mem` rejects `FOR UPDATE OF u` on a `LEFT JOIN` query, causing `POST /api/auth/activate-account` to throw and return HTTP 400.
- **Cascading effect in `student_identity_onboarding.test.ts`**: Three onboarding tests called `POST /api/auth/activate-account` without asserting its status, so the account remained `is_active = false` (`UNAUTHORIZED: Account is deactivated`), causing subsequent profile-update, spoof-onboarding, and queue-join assertions to fail with HTTP 400.

## 2. Minimal Fix Applied
- **File**: `src/auth/service.ts` (`activateAccountWithToken`)
- **Change**: Separated the row lock (`SELECT id FROM users WHERE id = $1 FOR UPDATE`) from the `LEFT JOIN` read (`SELECT ... FROM users u LEFT JOIN students st ON u.id = st.user_id WHERE u.id = $1`).
- **Compatibility**: Preserves PostgreSQL 18 row-level locking on `users` while remaining 100% compatible with `pg-mem`.
