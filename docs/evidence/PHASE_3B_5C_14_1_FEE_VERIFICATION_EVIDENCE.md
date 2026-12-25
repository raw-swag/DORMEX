# Phase 3B.5C.14.1 — Fee Verification Evidence (`dormex_staging`)

- **Route**: `PUT /api/students/:id/verify-fee` (`StudentRegistry.verifyFeePayment` expects `{ status: 'VERIFIED' | 'REJECTED' }`)
- **Student Self-Verification**: **HTTP 403** `{"error":"FORBIDDEN: Only Hostel Office or Admin can verify fee payment"}`
- **`HOSTEL_OFFICE` Verification (`{ status: 'VERIFIED' }`)**: **HTTP 200** `{"success":true,"message":"Fee payment verified successfully"}`
- **PostgreSQL Persistence**: `student_profiles.fee_status = 'VERIFIED'`, `eligibility_status = 'ELIGIBLE'`
