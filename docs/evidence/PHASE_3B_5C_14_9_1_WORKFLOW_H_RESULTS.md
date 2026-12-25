# Phase 3B.5C.14.9.1 — Workflow H Results (`gj_1796502460892`)
- **Room Changes**: `POST /api/room-change-requests` → **201** (`rcr_cyc_gj_1796502460892_prof_gj_1796502460892_a_1796502473837`)
- **Mess Menu**: `POST /api/mess/menus` (student) → **403**, `GET /api/mess/menus` (student) → **200**, `POST /api/mess/menus` (warden without MFA token) → **400**
- **Complaints**: `POST /api/complaints` → **400** (`building_id` omitted in harness)
- **Status**: **PARTIAL**
