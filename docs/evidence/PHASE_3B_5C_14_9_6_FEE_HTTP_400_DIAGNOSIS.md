# Phase 3B.5C.14.9.6 — Fee HTTP 400 Diagnosis
- **Source**: `src/student/registry.ts:429-460` (`verifyFeePayment`)
- **Root Cause**: Route passes `req.body` to `verifyFeePayment(id, data, actor)` which reads `data.status` (`'VERIFIED' | 'REJECTED'`), not `data.feeStatus`.
- **Fix**: Updated `scripts/staging-workflows-gj-e2e.ts` to send `{ status: 'VERIFIED' }`.
