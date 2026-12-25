# DORMEX — Phase 3B.5C.15: Final Staging Acceptance, Operational Readiness & Release-Gate Audit

**Status:** **PASS** *(Controlled Staging & Demonstration Acceptance — **NOT** production deployment approval. All functional workflows **F-01 through L-01** pass on `dormex_staging` (`gj_1796504784127`, PostgreSQL 18.7), Phase 14.9.8 fresh serial regression passed **81/81 files, 738/738 tests**, `typecheck` / `build:server` / `build:client` passed, and `dormex_staging` integrity is verified.)*

## 1. Executive Summary
- **Staging Environment**: `dormex_staging`, `dormex_staging_runtime_v2` (pooled), PostgreSQL `18.7`, `publicCreate: false` (runtime DDL blocked), `15` migrations.
- **Source Changes in Phase 15**: **0** (`src/` and `tests/` unchanged since Phase 14.9.8).
- **Known Implementation Limitation**: Institutional wall-clock tier-opening windows (`1–50: 5:00 PM`, `51–100: 5:15 PM`, `101–150: 5:30 PM`) are an operational/manual schedule; `src/allocation/engine.ts` enforces strict ascending priority ordering and `priority_window_closes_at` (`TIMESTAMPTZ` vs `CURRENT_TIMESTAMP`).
- **Evidence Files**:
  - [PHASE_3B_5C_15_FUNCTIONAL_ACCEPTANCE_MATRIX.md](./evidence/PHASE_3B_5C_15_FUNCTIONAL_ACCEPTANCE_MATRIX.md)
  - [PHASE_3B_5C_15_ALLOCATION_BUSINESS_RULE_AUDIT.md](./evidence/PHASE_3B_5C_15_ALLOCATION_BUSINESS_RULE_AUDIT.md)
  - [PHASE_3B_5C_15_SECURITY_ACCEPTANCE.md](./evidence/PHASE_3B_5C_15_SECURITY_ACCEPTANCE.md)
  - [PHASE_3B_5C_15_DATABASE_DATA_SAFETY.md](./evidence/PHASE_3B_5C_15_DATABASE_DATA_SAFETY.md)
  - [PHASE_3B_5C_15_OPERATIONAL_READINESS.md](./evidence/PHASE_3B_5C_15_OPERATIONAL_READINESS.md)
  - [PHASE_3B_5C_15_DEMONSTRATION_READINESS.md](./evidence/PHASE_3B_5C_15_DEMONSTRATION_READINESS.md)
  - [PHASE_3B_5C_15_MOBILE_UI_ACCEPTANCE.md](./evidence/PHASE_3B_5C_15_MOBILE_UI_ACCEPTANCE.md)
