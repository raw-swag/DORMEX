# Phase 3B.5C.14.9 — Workflow H (Complaints, Room Changes, Mess Menu) Results
- **Run ID**: `gj_1796502052396`
- **Complaints**: `POST /api/complaints` → `400` (valid & invalid)
- **Room Changes**: `POST /api/room-change-requests` → `400`
- **Mess Menu**: `POST /api/mess/menus` → `400`, `GET /api/mess/menus` → `400`
- **Status**: **PARTIAL** (payload/actor-context alignment needed in `scripts/staging-workflows-gj-e2e.ts`).
