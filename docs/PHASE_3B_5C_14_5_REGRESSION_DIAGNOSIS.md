# DORMEX — PHASE 3B.5C.14.5: FULL REGRESSION FAILURE DIAGNOSIS, PRIORITY BOUNDARY TESTING & STAGING RECOVERY

**Overall Classification:** **PARTIAL**

## 1. Executive Summary
- **Priority Engine & Auth (`tests/priority_enforcement_and_auth.test.ts`)**: **PASS** (15/15).
- **TypeScript Typecheck, Server Build, Client Build**: **PASS**.
- **12 Failing Test Files Diagnosis**:
  - **10 files (`TIMEOUT`)**: Failed due to parallel Vitest CPU/DB-init contention (`beforeAll` / `testTimeout` 30s–60s).
  - **2 files (`APPLICATION`)**: `tests/institutional_auth_stage1.test.ts` (1 failure: HTTP 400 vs 200 on activation) and `tests/student_identity_onboarding.test.ts` (4 failures: HTTP 400 vs 200/403 and `UNAUTHORIZED: Account is deactivated` vs `PROFILE_INCOMPLETE`).
- **Six Institutional Priority Boundaries**: **NOT TESTED** (no dedicated boundary-window unit test added/executed in this run).
- **Staging Database (`dormex_staging`)**: Connectivity check **PASS** (PostgreSQL 18.7, `dormex_staging_runtime_v2`, `publicCreate: false`), but `scripts/staging-phase14-e2e.ts` failed with `Error: read ECONNRESET` (**NOT TESTED**).
