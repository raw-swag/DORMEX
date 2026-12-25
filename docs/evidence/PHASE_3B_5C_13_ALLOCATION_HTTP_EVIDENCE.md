# Phase 3B.5C.13 — Allocation HTTP Evidence (`dormex_staging`)

Executed via `scripts/staging-allocation-concurrency-e2e.ts` against `dormex_staging` (`dormex_staging_runtime_v2`):

1. `GET /api/allocation-cycles` (Student): **HTTP 200**
2. `POST /api/allocation-cycles/cyc_e2e_13_1796401132360/join` (Ineligible Student `prof_e2e_c_13_1796401132360`): **HTTP 400** `{"error":"INELIGIBLE: Student eligibility status is INELIGIBLE"}`
3. `POST /api/booking-sessions/sess_fake_13_1796401132360/confirm-seat` (Direct turn bypass): **HTTP 400** `{"error":"NOT_FOUND: Booking session not found"}`
