# DORMEX — Phase 3B.5C.14.3: Priority Engine Root-Cause Investigation & Final Fix Report

## Final Status: **PASS** *(`tests/priority_enforcement_and_auth.test.ts`: **15/15 PASS**; `typecheck` **PASS**, `build:server` **PASS**; live `dormex_staging` concurrency, eligibility, fee verification, and valid-owner booking all **PASS**)*

---

## 1. Root Cause of Both Failing Tests
1. **Failure A (`Strict Priority 1 -> 2 -> 3 Turn Sequence & Waiting Rejection`)**:
   - In Phase 3B.5C.13, `src/allocation/engine.ts` (`triggerRollingRefill`, line 112) was changed from `FOR UPDATE` to `FOR UPDATE OF wre` to satisfy real PostgreSQL 18 outer-join locking rules.
   - `pg-mem` (used in Vitest) does not support `FOR UPDATE OF <alias>` syntax (`Unexpected word token: "wre"`), causing `confirmSeat` to fail with **HTTP 400**.
2. **Failure B (`Turn Expiry behavior: Expired turn automatically advances to next waiting student`)**:
   - Because Test 1 (`Strict Priority 1 -> 2 -> 3`) failed before `prof_demo_001` could confirm their seat, `prof_demo_001` remained `ADMITTED` in the shared waiting room, causing Test 2 to receive `prof_demo_001` instead of `prof_demo_004`.

## 2. Minimal Fix Applied
- In [src/allocation/engine.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/allocation/engine.ts#L100-L118), separated the row lock (`SELECT id FROM waiting_room_entries WHERE cycle_id = $1 AND status = 'WAITING' FOR UPDATE`) from the `LEFT JOIN` priority-ordering `SELECT` query.
- This is 100% compatible with both **real PostgreSQL 18** and **`pg-mem`**.

## 3. Fresh Verification Results
- `tests/priority_enforcement_and_auth.test.ts`: **15/15 PASS** (`1 passed (1)`, `15 passed (15)`)
- `npm run typecheck`: **PASS** (`0` errors)
- `npm run build:server`: **PASS** (`tsc` exited with code `0`)

## 4. Evidence Files
- [Strict Sequence Root Cause](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_3_STRICT_SEQUENCE_ROOT_CAUSE.md)
- [Turn Expiry Root Cause](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_3_TURN_EXPIRY_ROOT_CAUSE.md)
- [Regression Results](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_14_3_REGRESSION_RESULTS.md)
