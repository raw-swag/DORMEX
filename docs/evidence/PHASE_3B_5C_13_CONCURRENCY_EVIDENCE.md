# Phase 3B.5C.13 — Genuine Concurrency Evidence (`dormex_staging`)

- **Method**: `Promise.all` firing two simultaneous `POST /api/booking-sessions/:id/confirm-seat` HTTP requests from separate authenticated student contexts (`stuA` and `stuB`) targeting the exact same contested seat `seat_e2e_c_13_1796401132360`.
- **Before**: `seat_e2e_c_13_1796401132360` status = `ACTIVE`, `0` allocations.
- **Request A (`prof_e2e_a_13_1796401132360`)**: **HTTP 200** (`atMs: 1835`) — `allocationId: alloc_cyc_e2e_13_1796401132360_prof_e2e_a_13_1796401132360`, `status: CURRENT`.
- **Request B (`prof_e2e_b_13_1796401132360`)**: **HTTP 409** (`atMs: 1643`) — `{"error":"SEAT_UNAVAILABLE: Seat has already been claimed by another student"}`.
- **After**: Exactly **1** `allocations` row (`prof_e2e_a_13_1796401132360` -> `seat_e2e_c_13_1796401132360`, `CURRENT`).
