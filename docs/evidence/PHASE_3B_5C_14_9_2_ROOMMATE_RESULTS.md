# Phase 3B.5C.14.9.2 — Roommate Results (`gj_1796502765997`)
- `POST /api/roommate-groups`: **201**
- `POST /api/roommate-groups/:id/respond` (unauth `stuC`): **403**
- `GET /api/roommate-groups/student/:id`: **200**
- `POST /api/roommate-groups/:id/respond` (`stuB` accept): **400** (`FEE_NOT_VERIFIED: Inviting student (1SI25CS90551) fee status is UNPAID`)
- **Status**: **PARTIAL**
