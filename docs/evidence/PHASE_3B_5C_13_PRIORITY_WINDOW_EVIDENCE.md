# Phase 3B.5C.13 — Priority Window Evidence

- **Institutional Priority Window Policy**:
  - `1–50`: 5:00 PM
  - `51–100`: 5:15 PM
  - `101–150`: 5:30 PM
- **Engine Enforcement (`src/allocation/engine.ts`)**:
  - `priority_window_closes_at` dual-bucket admission policy (`15` standard + `5` reserved = `20` max capacity).
  - Verified by `tests/waiting_room_release_and_locking.test.ts` (**7/7 PASS**) and `tests/waiting_room_adversarial_queue.test.ts` (**7/7 PASS**).
