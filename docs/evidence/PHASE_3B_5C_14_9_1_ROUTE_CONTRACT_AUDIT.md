# Phase 3B.5C.14.9.1 — Route Contract Audit (`src/app.ts`)

| Endpoint | Method | Actor | Exact Payload | Preconditions |
|---|---|---|---|---|
| `/api/roommate-groups` | `POST` | `STUDENT` (`scope_type='STUDENT'`) | `{ cycleId, leaderStudentId, roomId, peerPriorityNumbers }` | Active cycle, eligible students |
| `/api/roommate-groups/:id/respond` | `POST` | `STUDENT` (invited) | `{ studentProfileId, accept }` | Pending invite |
| `/api/roommate-groups/student/:id` | `GET` | `STUDENT` (self) | Query `?cycleId=...` | Matching `student_profile_id` |
| `/api/complaints` | `POST` | `STUDENT` | `{ type, title, description, buildingId }` | Active student |
| `/api/room-change-requests` | `POST` | `STUDENT` | `{ cycleId, studentProfileId, targetRoomId, reason }` | `room_change_enabled = TRUE` |
| `/api/room-change-requests/:id/review` | `PUT` | `WARDEN`/`HOSTEL_OFFICE` | `{ decision, notes, targetSeatId }` | MFA-authenticated staff |
| `/api/mess/menus` | `POST` | `WARDEN`/`HOSTEL_OFFICE` | `{ title, effectiveFrom, effectiveTo, imageBase64 }` | MFA-authenticated staff |
| `/api/notifications` | `GET` | Authenticated user | — | Valid JWT |
| `/api/notifications/mark-read` | `POST` | Authenticated user | `{ id }` or `{ all: true }` or `{}` | Valid JWT |
