# PHASE 3B.5C.14.4 — Independent Test Results

1. **Strict Priority Sequence**
   - Command: `npx vitest run tests/priority_enforcement_and_auth.test.ts -t "Strict Priority 1 -> 2 -> 3 Turn Sequence & Waiting Rejection"`
   - Result: **PASS** (1 passed, 14 skipped, 676ms, exit code 0).

2. **Turn Expiry Advancement**
   - Command: `npx vitest run tests/priority_enforcement_and_auth.test.ts -t "Turn Expiry behavior: Expired turn automatically advances to next waiting student"`
   - Result: **PASS** (1 passed, 14 skipped, 527ms, exit code 0).
