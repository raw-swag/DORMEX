# Phase 3B.5C.14.9.8 — Roommate Acceptance Results (`gj_1796504784127`)
- `POST /api/roommate-groups`: **201** (`rmg_cyc_gj_1796504784127_prof_gj_1796504784127_a_1796504797064`)
- `POST /api/roommate-groups/:id/respond` (unauth `stuC`): **403**
- `POST /api/roommate-groups/:id/respond` (`stuB` accept): **200** (`status: "ACCEPTED"`, `groupStatus: "CONFIRMED"`, `leaderAllocation` + `inviteeAllocation` on `rm1`)
- `GET /api/roommate-groups/student/:id`: **200**
- **Status**: **PASS**
