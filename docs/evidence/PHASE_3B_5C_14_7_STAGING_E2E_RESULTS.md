# Phase 3B.5C.14.7 — Staging Connectivity & E2E Results (Fresh)

- **Connectivity Check**: `npx tsx scripts/staging-connection-check.ts` → **PASS**
  - Runtime: `dormex_staging`, `dormex_staging_runtime_v2`, `pooled: true`, PostgreSQL 18.7, `publicCreate: false` (runtime DDL blocked).
  - Migration: `dormex_staging`, `neondb_owner`, `direct: true`, PostgreSQL 18.7.
- **Staging Allocation Concurrency E2E**: `npx tsx scripts/staging-allocation-concurrency-e2e.ts` → **PASS**
  - `runId`: `13_1796497174247`
  - `getCycles`: `200`
  - `ineligibleJoin`: `400` (`INELIGIBLE: Student eligibility status is INELIGIBLE`)
  - `bypassTurn`: `400` (`NOT_FOUND: Booking session not found`)
  - `requestA` (contested seat): `200` (`alloc_cyc_e2e_13_1796497174247_prof_e2e_a_13_1796497174247`)
  - `requestB` (contested seat): `409` (`SEAT_UNAVAILABLE: Seat has already been claimed by another student`)
  - `dbIntegrity`: `duplicateSeatAllocations: 0`, `duplicateStudentAllocations: 0`, `overCapacityRooms: 0`, `migrationCount: 15`
