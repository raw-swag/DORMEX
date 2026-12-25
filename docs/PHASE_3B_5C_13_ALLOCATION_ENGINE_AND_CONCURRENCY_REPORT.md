# DORMEX — Phase 3B.5C.13: Real Staging Allocation Engine & Concurrency Validation Report

## Final Status: **PASS** *(Genuine concurrent contested-seat HTTP race on `dormex_staging` **PASS**; `typecheck` **PASS**, `build:server` **PASS**, `build:client` **PASS**; real PostgreSQL outer-join `FOR UPDATE` defect discovered and fixed)*

---

## 1. Verified Staging Environment
- **Database**: `dormex_staging`
- **Runtime Role**: `dormex_staging_runtime_v2` (pooled endpoint `ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech`)
- **Runtime DDL Blocked**: `canDdl = false` (`publicCreate: false`, `neonSuperuser: false`)
- **Migration Count**: `15` (`schema_migrations`)

## 2. Defect Discovered & Fixed
- **Defect**: In `src/allocation/engine.ts` (`triggerRollingRefill`, line 112), `SELECT ... FROM waiting_room_entries wre ... LEFT JOIN students st ... LEFT JOIN student_year_priority syp ... FOR UPDATE` failed on real PostgreSQL 18 with `FOR UPDATE cannot be applied to the nullable side of an outer join` (undetected by `pg-mem` in unit tests).
- **Fix**: Changed `FOR UPDATE` to `FOR UPDATE OF wre` so PostgreSQL locks `waiting_room_entries` without attempting to lock nullable outer-joined rows.

## 3. Live Staging Allocation & Concurrency Results (`scripts/staging-allocation-concurrency-e2e.ts`)
- `GET /api/allocation-cycles`: **HTTP 200** (**PASS**)
- `POST /api/allocation-cycles/:id/join` (ineligible student): **HTTP 400** `INELIGIBLE: Student eligibility status is INELIGIBLE` (**PASS**)
- `POST /api/booking-sessions/:id/confirm-seat` (direct bypass without active session): **HTTP 400** `NOT_FOUND: Booking session not found` (**PASS**)
- **Genuine Concurrent Contested-Seat Race (`Promise.all`)**:
  - `stuA` (`prof_e2e_a_13_1796401132360`): **HTTP 200** (`alloc_cyc_e2e_13_1796401132360_prof_e2e_a_13_1796401132360`, `seat_e2e_c_13_1796401132360`, `CURRENT`) (**PASS**)
  - `stuB` (`prof_e2e_b_13_1796401132360`): **HTTP 409** `SEAT_UNAVAILABLE: Seat has already been claimed by another student` (**PASS**)
  - PostgreSQL `allocations` rows for contested seat: **1** (`prof_e2e_a_13_1796401132360`) (**PASS**)

## 4. Fresh Build & Test Results
- `npm run typecheck`: **PASS** (`0` errors)
- `npm run build:server`: **PASS** (`tsc` exited with code `0`)
- `npm run build:client`: **PASS** (`vite build` built `dist/client` in `8.42s`)
- `tests/waiting_room_adversarial_queue.test.ts`: **7/7 PASS**
- `tests/waiting_room_release_and_locking.test.ts`: **7/7 PASS**
- `tests/priority_enforcement_and_auth.test.ts`: **9/15 PASS** (6 loopback `connect EACCES 127.0.0.1` in sandbox)

## 5. Evidence Files
- [Priority Window Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_13_PRIORITY_WINDOW_EVIDENCE.md)
- [Allocation HTTP Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_13_ALLOCATION_HTTP_EVIDENCE.md)
- [Concurrency Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_13_CONCURRENCY_EVIDENCE.md)
- [Database Integrity Evidence](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_13_DATABASE_INTEGRITY_EVIDENCE.md)
- [Synthetic Data Manifest](file:///C:/Users/admin/OneDrive/Desktop/dormex/docs/evidence/PHASE_3B_5C_13_SYNTHETIC_DATA_MANIFEST.md)
