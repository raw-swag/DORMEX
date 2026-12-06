# Phase 3B.5C.14 — Eligibility Evidence (`dormex_staging`)

Executed via `scripts/staging-phase14-e2e.ts` against `dormex_staging`:
1. `PUT /api/students/prof_e2e_s1_14_1796402063594/eligibility` (Student self-approval): **HTTP 403** `{"error":"FORBIDDEN: Only authorized staff can update student eligibility"}`
2. `PUT /api/students/prof_e2e_s1_14_1796402063594/eligibility` (`HOSTEL_OFFICE`, `status: 'ELIGIBLE'`): **HTTP 200** `{"success":true,"message":"Student eligibility updated successfully"}`
3. `PUT /api/students/prof_e2e_s2_14_1796402063594/eligibility` (`HOSTEL_OFFICE`, `status: 'INELIGIBLE'`): **HTTP 200** `{"success":true,"message":"Student eligibility updated successfully"}`
4. PostgreSQL `student_profiles.eligibility_status`: `'ELIGIBLE'` for `prof_e2e_s1_14_1796402063594`.
