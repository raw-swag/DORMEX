# DORMEX — Phase 3B.5C.14: Allocation Verification Closeout + Eligibility & Fee Workflows Report

## Final Status: **PARTIAL** *(Eligibility workflow **PASS**, `priority_enforcement_and_auth.test.ts` outside sandbox **13/15 PASS** (4 previously `EACCES`-blocked tests now **PASS**, 2 genuine assertion failures remain); Fee verification `officeVerify` returned `400` due to missing `feeStatus` payload field; valid-session turn enforcement `NOT TESTED` in this run)*

---

## 1. Environment & Safety
- **Database**: `dormex_staging` (`dormex_staging_runtime_v2`, pooled)
- **Runtime DDL Blocked**: `can_ddl = false`
- **Migration Count**: `15` (`schema_migrations`)

## 2. Resolved Blocked Tests (`tests/priority_enforcement_and_auth.test.ts`)
Re-ran outside sandbox (`BypassSandbox: true`):
- **13/15 PASS** (4 of the 6 previously `EACCES`-blocked tests now **PASS**: Password Recovery + all 3 Deterministic Priority & Tie-Breaking tests).
- **2 genuine assertion failures**:
  1. `Strict Priority 1 -> 2 -> 3 Turn Sequence & Waiting Rejection`: `confirmA.status` returned `400` (expected `200`).
  2. `Turn Expiry behavior: Expired turn automatically advances to next waiting student`: `adv1.body.session.studentId` returned `'prof_demo_001'` (expected `'prof_demo_004'`).

## 3. Live Staging Eligibility & Fee Workflows (`scripts/staging-phase14-e2e.ts`)
- **Eligibility Workflow**: **PASS**
  - Student self-approval (`PUT /api/students/:id/eligibility`): **HTTP 403** `FORBIDDEN: Only authorized staff can update student eligibility`
  - `HOSTEL_OFFICE` approve (`ELIGIBLE`): **HTTP 200**
  - `HOSTEL_OFFICE` reject (`INELIGIBLE`): **HTTP 200**
- **Fee Verification Workflow**: **PARTIAL**
  - Student self-verification (`PUT /api/students/:id/verify-fee`): **HTTP 403** `FORBIDDEN: Only Hostel Office or Admin can verify fee payment`
  - `HOSTEL_OFFICE` verify-fee: **HTTP 400** (`null value in column "fee_status" of relation "student_profiles" violates not-null constraint` — requires `feeStatus: 'PAID'` in request body).

## 4. Evidence Files
- [Priority Boundary Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_PRIORITY_BOUNDARY_EVIDENCE.md)
- [Eligibility Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_ELIGIBILITY_EVIDENCE.md)
- [Fee Verification Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_FEE_VERIFICATION_EVIDENCE.md)
- [Cross-Workflow Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_CROSS_WORKFLOW_EVIDENCE.md)
- [Database Integrity Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_DATABASE_INTEGRITY_EVIDENCE.md)
