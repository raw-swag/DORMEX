# Phase 3B.5C.14.7 — Regression Test Results (Fresh)

| Suite | Command | Result | Notes |
|---|---|---|---|
| `tests/waiting_room_adversarial_queue.test.ts` | `npx vitest run tests/waiting_room_adversarial_queue.test.ts` | **7/7 PASS** | Dual-bucket capacity & concurrency |
| `tests/waiting_room_release_and_locking.test.ts` | `npx vitest run tests/waiting_room_release_and_locking.test.ts` | **7/7 PASS** | Priority window release & locking |
| `tests/priority_enforcement_and_auth.test.ts` | `npx vitest run tests/priority_enforcement_and_auth.test.ts` | **15/15 PASS** | Strict priority ordering, turn expiry, seed isolation (run with port-binding enabled) |
| `npm run typecheck` | `tsc --noEmit` | **PASS** | 0 TypeScript errors |
| `npm run build:server` | `tsc` | **PASS** | Clean server build |
| `npm run build:client` | `vite build` | **PASS** | Clean client bundle |
