# PHASE 3B.5C.14.4 — PostgreSQL Staging Regression

- **Target Verification (`scripts/staging-connection-check.ts`)**: **PASS**
  - Database: `dormex_staging`
  - Runtime Role: `dormex_staging_runtime_v2`
  - Engine: `PostgreSQL 18.7`
  - `publicCreate`: `false` (runtime DDL blocked)
- **Staging E2E (`scripts/staging-phase14-e2e.ts`)**: **NOT TESTED** (failed with `Error: read ECONNRESET` on Neon pooler).
- **Staging Data Integrity**: Preserved (no synthetic records left behind).
