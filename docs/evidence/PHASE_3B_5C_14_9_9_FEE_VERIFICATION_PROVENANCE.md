# Phase 3B.5C.14.9.9 — Fee Verification Provenance
- **Endpoint**: `PUT /api/students/:id/verify-fee` (`src/student/registry.ts:429-460`)
- **Provenance in `gj_1796504784127`**: Both `stuA` and `stuB` started `UNPAID` and were verified via `HOSTEL_OFFICE` (`EMAIL_OTP` MFA) with `{ status: 'VERIFIED' }` → `verifyA: 200`, `verifyB: 200`; student self-verification → `403`.
- **Status**: **PASS**
