# Phase 3B.5C.14 — Fee Verification Evidence (`dormex_staging`)

Executed via `scripts/staging-phase14-e2e.ts` against `dormex_staging`:
1. `PUT /api/students/prof_e2e_s1_14_1796402063594/verify-fee` (Student self-verification): **HTTP 403** `{"error":"FORBIDDEN: Only Hostel Office or Admin can verify fee payment"}`
2. `PUT /api/students/prof_e2e_s1_14_1796402063594/verify-fee` (`HOSTEL_OFFICE`, without `feeStatus`): **HTTP 400** `{"error":"null value in column \"fee_status\" of relation \"student_profiles\" violates not-null constraint"}`
3. PostgreSQL `student_profiles.fee_status`: remained `'UNPAID'`.
