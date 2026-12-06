# Phase 3B.5C.14.3 — Strict Sequence Root Cause

- **Failing Test**: `Strict Priority 1 -> 2 -> 3 Turn Sequence & Waiting Rejection`
- **Root Cause**: `pg-mem` SQL parser rejected `FOR UPDATE OF wre` in `src/allocation/engine.ts` (`triggerRollingRefill`), returning HTTP 400 on `confirmA`.
- **Fix**: Lock `waiting_room_entries` with `SELECT id FROM waiting_room_entries WHERE cycle_id = $1 AND status = 'WAITING' FOR UPDATE` before the `LEFT JOIN` `SELECT`.
- **Result**: **PASS** (`15/15` in `tests/priority_enforcement_and_auth.test.ts`).
