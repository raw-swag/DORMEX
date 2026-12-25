# PHASE 3B.5C.14.5 — Staging Connectivity Results

- **`scripts/staging-connection-check.ts`**: **PASS** (`dormex_staging`, `dormex_staging_runtime_v2`, PostgreSQL 18.7, `publicCreate: false`).
- **`scripts/staging-phase14-e2e.ts`**: **NOT TESTED** (`Error: read ECONNRESET` on Neon pooler).
- **Staging Data Integrity**: Preserved (no records mutated).
