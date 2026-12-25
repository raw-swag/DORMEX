# PHASE 3B.5C.14.5 — All 12 Failures Classification

| # | Test File | Category | Root Cause |
|---|---|---|---|
| 1 | `tests/dormex_v2_institutional_onboarding_import.test.ts` | `TIMEOUT` | `beforeAll` hook timed out (45291ms) under parallel Vitest contention. |
| 2 | `tests/hostel_lifecycle_complete.test.ts` | `TIMEOUT` | Hook timeout under parallel Vitest contention. |
| 3 | `tests/phase3a_security_and_migration_remediation.test.ts` | `TIMEOUT` | Hook timeout under parallel Vitest contention. |
| 4 | `tests/phase51_institutional_workflows.test.ts` | `TIMEOUT` | Hook timeout under parallel Vitest contention. |
| 5 | `tests/phase52_adversarial_hardening.test.ts` | `TIMEOUT` | Hook timeout under parallel Vitest contention. |
| 6 | `tests/phase53_integration_scenarios.test.ts` | `TIMEOUT` | Hook timeout under parallel Vitest contention. |
| 7 | `tests/real_student_identity_and_priority.test.ts` | `TIMEOUT` | Hook timeout under parallel Vitest contention. |
| 8 | `tests/real_student_journey_and_concurrency.test.ts` | `TIMEOUT` | `beforeAll` hook timed out (30594ms) under parallel Vitest contention. |
| 9 | `tests/admin-bootstrap.test.ts` | `TIMEOUT` | Test timed out (60000ms) under parallel Vitest contention. |
| 10 | `tests/migration_locking_concurrency.test.ts` | `TIMEOUT` | Test timed out (60000ms) under parallel Vitest contention. |
| 11 | `tests/institutional_auth_stage1.test.ts` | `APPLICATION` | `3. Account Activation & Recovery Workflows`: expected 200, received 400. |
| 12 | `tests/student_identity_onboarding.test.ts` | `APPLICATION` | 4 assertions failed (HTTP 400 vs 200/403; `UNAUTHORIZED: Account is deactivated` vs `PROFILE_INCOMPLETE`). |
