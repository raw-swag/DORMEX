# Phase 3B.5C.14.2 — Valid Owner Booking Evidence (`dormex_staging`)

- **Session**: `sess_e2e_turn_14_1796403143462` (owned by `prof_e2e_s1_14_1796403143462`)
- **Non-Owner (`prof_e2e_s2_14_1796403143462`)**: **HTTP 403** `{"error":"NOT_YOUR_TURN: Actor is not the active turn owner"}`
- **Valid Owner (`prof_e2e_s1_14_1796403143462`)**: **HTTP 200** `{"allocationId":"alloc_cyc_e2e_13_1796401132360_prof_e2e_s1_14_1796403143462","seatId":"st_rm_bvb_272_A","status":"CURRENT"}`
- **Duplicate Confirmation**: **HTTP 403** `{"error":"NOT_YOUR_TURN: Booking session is currently CONFIRMED"}`
- **PostgreSQL `allocations`**: 1 row (`CURRENT`).
