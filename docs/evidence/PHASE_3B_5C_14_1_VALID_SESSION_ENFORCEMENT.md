# Phase 3B.5C.14.1 — Valid Session Enforcement (`dormex_staging`)

- **Session**: `sess_e2e_turn_14_1796402332319` (owned by `prof_e2e_s1_14_1796402332319`)
- **Request**: `POST /api/booking-sessions/sess_e2e_turn_14_1796402332319/confirm-seat` authenticated as `prof_e2e_s2_14_1796402332319`
- **Response**: **HTTP 403** `{"error":"NOT_YOUR_TURN: Actor is not the active turn owner"}`
