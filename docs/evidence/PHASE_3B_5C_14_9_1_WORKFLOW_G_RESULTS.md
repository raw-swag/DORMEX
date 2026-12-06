# Phase 3B.5C.14.9.1 — Workflow G Results (`gj_1796502460892`)
- `POST /api/roommate-groups`: **201** (`rmg_cyc_gj_1796502460892_prof_gj_1796502460892_a_1796502470702`, `invitedCount: 1`)
- `POST /api/roommate-groups/:id/respond` (unauthorized `stuC`): **403**
- `GET /api/roommate-groups/student/:id`: **200**
- `POST /api/roommate-groups/:id/respond` (`stuB` accept): **400** (PARTIAL)
