# DORMEX — Phase 3B.5C.14.7: Institutional Priority Boundary Testing & Staging E2E Recovery Report

**Status:** **PASS** *(All 4 deterministic priority boundary tests pass, 29/29 priority & allocation regression tests pass, `dormex_staging` connectivity and safe synthetic allocation concurrency E2E pass, and `typecheck` / `build:server` / `build:client` pass. Overall DORMEX platform status remains **PARTIAL** pending full-suite serial/timeout closure and remaining live E2E workflows G–J.)*

## 1. Priority Policy & Production Semantics
- **Institutional Policy**: `1–50` (5:00 PM), `51–100` (5:15 PM), `101–150` (5:30 PM) documented in [PHASE_3B_5C_STAGING_FUNCTIONAL_E2E_REPORT.md](../PHASE_3B_5C_STAGING_FUNCTIONAL_E2E_REPORT.md).
- **Actual Production Implementation (`src/allocation/engine.ts`)**:
  - No 5:00 PM / 5:15 PM / 5:30 PM time-of-day tier calculation function exists in `src/`.
  - `AllocationEngineService.joinWaitingRoom` validates `priorityNumber` as a positive integer (`> 0`), rejecting `0`, negative, non-integer, and missing values.
  - `AllocationEngineService.advancePoolTurn` and `triggerRollingRefill` enforce strict ascending priority ordering (`COALESCE(syp.assigned_priority, sp.assigned_priority, wre.priority_number) ASC, wre.joined_at ASC`).
  - `AllocationEngineService.triggerRollingRefill` enforces `allocation_cycles.priority_window_closes_at` (`TIMESTAMP WITH TIME ZONE`) against PostgreSQL `CURRENT_TIMESTAMP as db_now` (`<=`).

## 2. Fresh Verification Summary
- **Priority Boundary Suite (`tests/priority_boundaries.test.ts`)**: **4/4 PASS** (boundaries `1, 50, 51, 100, 101, 150`, transitions `50 vs 51` and `100 vs 101`, `priority_window_closes_at` open vs closed, invalid inputs `0, -5, null`).
- **Regression Suite**:
  - `tests/waiting_room_adversarial_queue.test.ts`: **7/7 PASS**
  - `tests/waiting_room_release_and_locking.test.ts`: **7/7 PASS**
  - `tests/priority_enforcement_and_auth.test.ts`: **15/15 PASS** (run with port-binding enabled)
- **Staging Connectivity (`scripts/staging-connection-check.ts`)**: **PASS** (`dormex_staging`, `dormex_staging_runtime_v2` pooled & `neondb_owner` direct, PostgreSQL 18.7, `publicCreate: false`).
- **Staging Allocation Concurrency E2E (`scripts/staging-allocation-concurrency-e2e.ts`)**: **PASS** (runId `13_1796497174247`, `requestA` 200, `requestB` 409 `SEAT_UNAVAILABLE`, `duplicateSeatAllocations: 0`, `duplicateStudentAllocations: 0`, `overCapacityRooms: 0`, `migrationCount: 15`).
- **Builds & Typecheck**: `npm run typecheck` PASS, `npm run build:server` PASS, `npm run build:client` PASS.

## 3. Evidence Files
- [PHASE_3B_5C_14_7_PRIORITY_BOUNDARY_RESULTS.md](./evidence/PHASE_3B_5C_14_7_PRIORITY_BOUNDARY_RESULTS.md)
- [PHASE_3B_5C_14_7_REGRESSION_RESULTS.md](./evidence/PHASE_3B_5C_14_7_REGRESSION_RESULTS.md)
- [PHASE_3B_5C_14_7_STAGING_E2E_RESULTS.md](./evidence/PHASE_3B_5C_14_7_STAGING_E2E_RESULTS.md)
