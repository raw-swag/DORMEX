# Phase 3B.5C.15 — Functional Acceptance Matrix

| Area | Endpoints | Required Roles | Automated Tests | Live Staging Evidence | Classification |
|---|---|---|---|---|---|
| A. Registration & Onboarding | `/api/auth/register`, `/api/auth/activate-account`, `/api/students/profile` | `STUDENT` | `student_identity_onboarding.test.ts` (13/13) | Phase 14.9.8 (`gj_1796504784127`) | **PASS** |
| B. Hostel Eligibility | `/api/students/:id` | `HOSTEL_OFFICE`, `ADMIN` | `phase51_institutional_workflows.test.ts` | Synthetic `ELIGIBLE` verified | **PASS** |
| C. Fee Verification | `PUT /api/students/:id/verify-fee` | `HOSTEL_OFFICE` | `dormex_v2_priority_and_accounts.test.ts` | `gj_1796504784127`: `verifyA: 200`, `verifyB: 200`, `unauth: 403` | **PASS** |
| D. Priority Allocation | `/api/allocation-cycles/:id/join`, `/api/allocations` | `STUDENT` | `priority_boundaries.test.ts` (4/4), `priority_enforcement_and_auth.test.ts` (15/15) | `13_1796497174247`: `200`/`409` | **PASS** |
| E. Waiting-Room & Turns | `AllocationEngineService` | `STUDENT` | `waiting_room_adversarial_queue.test.ts` (7/7), `waiting_room_release_and_locking.test.ts` (7/7) | `13_1796497174247` | **PASS** |
| F. Roommate Coordination | `/api/roommate-groups`, `/api/roommate-groups/:id/respond` | `STUDENT` | `phase51_institutional_workflows.test.ts` | `gj_1796504784127`: `201`/`403`/`200` (`CONFIRMED`) | **PASS** |
| G. Room Occupancy & Changes | `/api/room-change-requests`, `/api/room-change-requests/:id/review` | `STUDENT`, `WARDEN` | `hostel_lifecycle_complete.test.ts` | `gj_1796504784127`: `201`/reject `200`/approve `200` | **PASS** |
| H. Complaints | `/api/complaints`, `/api/complaints/:id` | `STUDENT`, `WARDEN` | `hostel_lifecycle_complete.test.ts` | `gj_1796504784127`: `201`/`400`/`200` (`RESOLVED`) | **PASS** |
| I. Mess Menu | `/api/mess/menus` | `WARDEN`, `STUDENT` (read) | `admissions_and_mess_menu.test.ts` | `gj_1796504784127`: `403`/`400`/`201`/`200` | **PASS** |
| J. Notifications | `/api/notifications`, `/api/notifications/mark-read` | Authenticated | `notifications.test.ts` (8/8) | `gj_1796504784127`: `200` (`notifCount: 2`), `200`, `200` | **PASS** |
| K. Admin & RBAC | `/api/executive/overview`, `/api/executive/logs` | `EXECUTIVE` | `executive_command_centre.test.ts` (10/10) | `gj_1796504784127`: `401`, `403`, `403` | **PASS** |
| L. Auth & MFA | `/api/auth/login`, `/api/auth/mfa/verify` | All | `institutional_auth_stage1.test.ts` (13/13), `institutional_mfa_stage2.test.ts` (9/9) | `gj_1796504784127`: `WARDEN` & `HOSTEL_OFFICE` `EMAIL_OTP` `200` | **PASS** |
