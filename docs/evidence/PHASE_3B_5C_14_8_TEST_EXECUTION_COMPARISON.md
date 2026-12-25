# Phase 3B.5C.14.8 — Test Execution Mode Comparison

| Mode | Command | Files | Tests | Duration | Outcome |
|---|---|---|---|---|---|
| Default Parallel (Historical Phase 14.5) | `npm test` (`vitest run`) | 68/80 passed, 12 failed | 646 passed, 7 failed, 81 skipped | — | **FAIL** (worker contention + 2 auth bugs fixed in 14.6) |
| Targeted Baseline (Fresh) | `npx vitest run <6 suites>` | **6/6 PASS** | **59/59 PASS** | 37.40s | **PASS** |
| Serial 10-File Diagnosis (Fresh) | `npx vitest run --no-file-parallelism <10 files>` | **10/10 PASS** | **104/104 PASS** | 124.65s | **PASS** |
| Full Suite Serial (Fresh) | `npm run test:serial` (`vitest run --no-file-parallelism`) | **81/81 PASS** | **738/738 PASS** (0 failed, 0 skipped) | 1004.72s | **PASS** |
