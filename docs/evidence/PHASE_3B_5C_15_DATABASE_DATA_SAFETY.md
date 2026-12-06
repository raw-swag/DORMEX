# Phase 3B.5C.15 — Database & Data-Safety Acceptance
- **Read-Only Check (`scripts/staging-connection-check.ts`)**: **PASS**
  - Database: `dormex_staging`
  - Runtime Role: `dormex_staging_runtime_v2` (pooled, `publicCreate: false`)
  - PostgreSQL: `18.7`
- **Integrity (Phase 14.9.8 `gj_1796504784127`)**: `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`, `migCount: 15`, all synthetic records cleaned up.
