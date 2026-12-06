# Phase 3B.5C.14.3 — Turn Expiry Root Cause

- **Failing Test**: `Turn Expiry behavior: Expired turn automatically advances to next waiting student`
- **Root Cause**: Cascading state from Failure A — `prof_demo_001` remained `ADMITTED` in `waiting_room_entries` when Test 1 aborted on HTTP 400.
- **Result**: **PASS** (`prof_demo_004` selected and expired turn advances cleanly).
