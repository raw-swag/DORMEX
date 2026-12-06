# DORMEX — Phase 3B.5C.14.2: Final Priority Sequence & Turn Expiry Resolution Report

## Final Status: **PARTIAL** *(Live `dormex_staging` Valid-Owner Booking **PASS**, Non-Owner Rejection **PASS**, Duplicate Confirmation Rejection **PASS**, Eligibility & Fee Verification **PASS**, DB Integrity **PASS**; `tests/priority_enforcement_and_auth.test.ts` remains **13/15 PASS** with 2 unit-test failures)*

---

## 1. Live Staging Valid-Owner Booking & Turn Enforcement (`dormex_staging`)
Executed via [scripts/staging-phase14-e2e.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/scripts/staging-phase14-e2e.ts):
- **Non-Owner Confirmation**: **HTTP 403** `NOT_YOUR_TURN: Actor is not the active turn owner` (**PASS**)
- **Valid-Owner Confirmation**: **HTTP 200** (`alloc_cyc_e2e_13_1796401132360_prof_e2e_s1_14_1796403143462`, `st_rm_bvb_272_A`, `CURRENT`) (**PASS**)
- **Duplicate Confirmation**: **HTTP 403** `NOT_YOUR_TURN: Booking session is currently CONFIRMED` (**PASS**)
- **PostgreSQL `allocations`**: Exactly **1** `CURRENT` row; `duplicateSeatAllocations: 0`, `migrationCount: 15`, `canDdl: false` (**PASS**)

## 2. Unit-Test Status
- `tests/priority_enforcement_and_auth.test.ts` (outside sandbox): **13/15 PASS** (2 remaining failures: `Strict Priority 1 -> 2 -> 3 Turn Sequence & Waiting Rejection` and `Turn Expiry behavior: Expired turn automatically advances to next waiting student`).

## 3. Evidence Files
- [Strict Sequence Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_2_STRICT_SEQUENCE_EVIDENCE.md)
- [Turn Expiry Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_2_TURN_EXPIRY_EVIDENCE.md)
- [Valid Owner Booking Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_2_VALID_OWNER_BOOKING_EVIDENCE.md)
- [Fee & Eligibility Allocation Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_2_FEE_ELIGIBILITY_ALLOCATION_EVIDENCE.md)
- [Database Integrity Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_2_DATABASE_INTEGRITY_EVIDENCE.md)
