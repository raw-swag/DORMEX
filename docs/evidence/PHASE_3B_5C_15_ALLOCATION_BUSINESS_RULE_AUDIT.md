# Phase 3B.5C.15 — Allocation Business-Rule Audit
- **Priority Ordering**: Strictly enforced (`COALESCE(syp.assigned_priority, sp.assigned_priority, wre.priority_number) ASC, wre.joined_at ASC`).
- **Turn Exclusivity & Concurrency**: Enforced via PostgreSQL `FOR UPDATE` + unique constraints (`13_1796497174247`: `200`/`409`, `0` duplicates).
- **Window Release**: `priority_window_closes_at` (`TIMESTAMPTZ` vs `CURRENT_TIMESTAMP`) verified in `priority_boundaries.test.ts` (4/4 PASS).
- **Policy vs Implementation Gap**: Wall-clock tier-opening windows (`1–50: 5:00 PM`, `51–100: 5:15 PM`, `101–150: 5:30 PM`) are **not** implemented in `src/`; they remain an operational/manual schedule.
