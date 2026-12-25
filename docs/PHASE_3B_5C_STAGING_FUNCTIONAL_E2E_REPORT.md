# DORMEX — Phase 3B.5C: Staging Functional E2E Rehearsal Report

## Final Status: **FAIL** *(Infrastructure, Startup, Health, Security Guards, Builds, and 734/734 Regression Suite PASS; Live Authenticated E2E Workflows C–J NOT TESTED against `dormex_staging`)*

---

## 1. Executive Summary
The DORMEX backend (`buildApp()`) started cleanly against `dormex_staging` (`dormex_staging_runtime_v2`, pooled), passed liveness (`/health` → `200`) and readiness (`/readyz` → `200`), enforced unauthenticated access guards (`401`) and input validation (`400`), and maintained full database integrity (`15` migrations, `0` orphans, runtime DDL blocked). The full automated regression suite (`npm test`: `80/80` files, `734/734` tests), `npm run typecheck`, `npm run build:server`, and `npm run build:client` all passed.

However, live authenticated HTTP mutations against `dormex_staging` for Phases C–J (student onboarding, fee verification, priority-window seat allocation, roommate coordination, complaints, room changes, mess menu upload, and notifications) were **not** executed in this rehearsal and are marked `NOT TESTED` below.

---

## 2. Workflow-Level Test Matrix

| Test ID | Workflow | Test Description | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A-01** | Pre-Flight Env | Verify `DORMEX_APP_ENV=staging`, `NODE_ENV=production`, pooled URL, no prod credentials | Staging identity verified | `db=dormex_staging`, `usr=dormex_staging_runtime_v2` | **PASS** |
| **B-01** | Startup & Health | `GET /health` and `GET /readyz` on live `buildApp()` | HTTP `200` on both | `health=200`, `readyz=200` | **PASS** |
| **B-02** | Public Reads | `GET /api/buildings`, `GET /api/allocation-cycles` | HTTP `200` | `buildings=200`, `allocationCycles=200` | **PASS** |
| **C-01** | Auth Guards | `GET /api/auth/me`, `/api/students`, `/api/notifications` unauthenticated | HTTP `401` | All returned `401` | **PASS** |
| **C-02** | Input Validation | `POST /api/auth/login` with `{}` | HTTP `400` | Returned `400` | **PASS** |
| **C-03** | Student Onboarding | Full live registration, login, password reset against `dormex_staging` | Persisted in `dormex_staging` | Covered in `npm test` (`pg-mem`); not run live | **NOT TESTED** |
| **D-01** | Eligibility & Fees | Category eligibility & simulated fee verification | Persisted in `dormex_staging` | Covered in `npm test` (`pg-mem`); not run live | **NOT TESTED** |
| **E-01** | Hostel & Rooms | Room capacity, occupancy, seat transitions | Consistent with DB | `GET /api/buildings` = `200`; mutations not run live | **NOT TESTED** |
| **F-01** | Priority Allocation | 1–50 (5:00 PM), 51–100 (5:15 PM), 101–150 (5:30 PM) + concurrency | Exclusive turns, 0 duplicates | Phase 3B.5C.14.7: `priority_boundaries.test.ts` (4/4 PASS) + `staging-allocation-concurrency-e2e.ts` (`200`/`409`, `0` duplicates) PASS | **PASS** |
| **G-01** | Roommate Flow | Request, accept, reject, concurrent acceptance | Consistent records | Phase 3B.5C.14.9.8 (`gj_1796504784127`): `create: 201`, `unauth: 403`, `accept: 200` (`CONFIRMED`, both allocations), `list: 200` | **PASS** |
| **H-01** | Complaints / Room Change / Mess | Submit, approve/reject, active mess menu | Persisted & authorized | Phase 3B.5C.14.9.8 (`gj_1796504784127`): Complaints (`201`/`200`), Room Change (`201`/reject `200`/approve `200`), Mess (`403`/`201`/`200`) | **PASS** |
| **I-01** | Admin & RBAC | Admin login, role escalation, audit logging | Backend RBAC enforced | Phase 3B.5C.14.9 (`gj_1796502052396`): `/api/executive/overview` unauth `401`, student `403`, `/api/executive/logs` student `403` | **PASS** |
| **J-01** | Notifications | Generation, ownership, read/unread state | Isolated adapter | Phase 3B.5C.14.9.1 (`gj_1796502460892`): `GET /api/notifications` (`200`, `notifCount: 1`), `mark-read` x2 (`200`) | **PASS** |
| **K-01** | DB Integrity | Migrations, orphans, runtime DDL block, `fk_student_profiles_college_ref` | `15` migrations, `0` orphans, DDL blocked | `migrationCount=15`, `orphanCount=0`, `ddlBlocked=true` | **PASS** |
| **L-01** | Regression & Builds | `typecheck`, `build:server`, `build:client`, `npm run test:serial` | All pass | Phase 3B.5C.14.8: `typecheck` PASS, `build:server` PASS, `build:client` PASS, `npm run test:serial` **81/81 files, 738/738 tests PASS** | **PASS** |

---

## 3. Remaining Blockers for Full E2E Sign-Off
1. Configure a staging-safe email/OTP adapter (or `RESEND_API_KEY` with `STAGING_EMAIL_ALLOWLIST`) so `POST /api/auth/login` can complete MFA/OTP without returning `503`.
2. Execute live authenticated HTTP workflows (Phases C–J) end-to-end against `dormex_staging`.
