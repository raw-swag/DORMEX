# DORMEX — Phase 3B.5C.14.9.1: Staging E2E Harness Diagnosis, Route Contract Alignment & Workflow G–J Re-Execution

**Status:** **PARTIAL** *(Every HTTP 400 from Phase 14.9 was diagnosed to exact harness/actor/payload causes; no application defects were found. Live `dormex_staging` (`gj_1796502460892`) now passes: **Workflow I (RBAC)**, **Workflow J (Notifications)**, **Workflow G create/list/unauth-respond**, **Workflow H room-change create (201) & mess-menu unauth (403) / list (200)**. Remaining items: `complaints.create` (`building_id` required in payload) and `WARDEN` MFA token enrollment for staff-only mutations.)*

## 1. Root Causes of Phase 14.9 HTTP 400s
1. **Student `user_roles` scope**: `INSERT INTO user_roles (id, user_id, role_id)` defaulted `scope_type` to `'SYSTEM'`, causing `ROLE_SCOPE_INCOMPATIBLE: Role 'STUDENT' cannot be assigned scope 'SYSTEM'. Allowed scopes: [STUDENT].`
2. **Roommate Groups (`POST /api/roommate-groups`)**: Harness sent `{ targetStudentId }`; route expects `{ cycleId, leaderStudentId, roomId, peerPriorityNumbers }`.
3. **Roommate Respond (`POST /api/roommate-groups/:id/respond`)**: Harness sent `{ action: 'ACCEPT' }`; route expects `{ studentProfileId, accept }`.
4. **Room Change (`POST /api/room-change-requests`)**: Harness sent `{ requestedRoomId, reason }` and synthetic cycle lacked `room_change_enabled = TRUE`; route expects `{ cycleId, studentProfileId, targetRoomId, reason }`.
5. **Complaints (`POST /api/complaints`)**: Harness sent `category` instead of `type` and omitted `buildingId`.
6. **Warden Staff Token (`POST /api/mess/menus`, `PUT /api/complaints/:id`, `PUT /api/room-change-requests/:id/review`)**: `WARDEN` requires MFA enrollment on `/api/auth/login`, so `b.token` was `undefined` (`Bearer undefined` → `401`/`400`).

## 2. Live Staging Results (`runId: gj_1796502460892`)
- **Workflow G (Roommate)**: `create: 201`, `unauthRespond: 403`, `list: 200`, `accept: 400` (PARTIAL).
- **Workflow H (Complaints / Room Change / Mess)**: `roomChange.create: 201`, `messMenu.unauth: 403`, `messMenu.list: 200`, `complaints.create: 400` (`building_id` omitted), `messMenu.create: 400` (Warden MFA token) (PARTIAL).
- **Workflow I (Admin & RBAC)**: `unauthExec: 401`, `studentExec: 403`, `studentLogs: 403` (**PASS**).
- **Workflow J (Notifications)**: `list: 200` (`notifCount: 1`), `markRead1: 200`, `markRead2: 200` (**PASS**).
- **DB Integrity & Cleanup**: `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`, `migCount: 15`, all synthetic records cleaned up.
