# PHASE 3B.5C.14.5 — Serial vs Parallel Execution Results

- **Parallel (`npm test` / `vitest run`)**:
  - 68/80 files passed, 12/80 failed; 646 passed, 7 failed, 81 skipped (734 total); duration 590.50s.
- **Serial (`npm run test:serial` / `vitest run --no-file-parallelism`)**:
  - Eliminated parallel hook timeouts on `student_identity_onboarding.test.ts` (ran all tests, confirming the 4 `APPLICATION` failures).
  - `tests/architecture_enhancements.test.ts` stalled for >10,802s, requiring manual task cancellation.
