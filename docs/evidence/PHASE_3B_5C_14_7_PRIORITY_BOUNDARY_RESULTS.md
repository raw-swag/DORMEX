# Phase 3B.5C.14.7 — Priority Boundary Test Results (Fresh)

- **Command**: `npx vitest run tests/priority_boundaries.test.ts`
- **Result**: **4/4 PASS** (10.41s)
- **Tested Function(s)**: `AllocationEngineService.joinWaitingRoom`, `AllocationEngineService.advancePoolTurn`, `AllocationEngineService.triggerRollingRefill` (`src/allocation/engine.ts`)
- **Cases Verified**:
  1. All six institutional priority boundaries (`1, 50, 51, 100, 101, 150`) accepted and ordered strictly ascending.
  2. Transition ordering: `50` before `51`, and `100` before `101` (even when joined in reverse order).
  3. `priority_window_closes_at` (`TIMESTAMPTZ` vs `CURRENT_TIMESTAMP`): protects 5 reserved slots while open (`admittedCandidateId: null`, `totalAdmitted: 15`), releases to standard candidate when closed (`totalAdmitted: 16`).
  4. Invalid priorities (`0`, `-5`, `null`) rejected by `joinWaitingRoom`.
