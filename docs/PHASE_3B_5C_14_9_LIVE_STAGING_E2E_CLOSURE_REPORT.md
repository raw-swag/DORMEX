# DORMEX — Phase 3B.5C.14.9: Live Staging Functional E2E Closure (Workflows G–J)

**Status:** **PARTIAL** *(Staging connectivity, `/health` & `/readyz`, synthetic logins, Workflow I RBAC boundaries (`401`/`403`), PostgreSQL 18.7 integrity (`dupSeats=0`, `dupStudents=0`, `overCap=0`, `migCount=15`), and full cleanup **PASS**. Workflows G, H, and J returned HTTP `400` in the new `scripts/staging-workflows-gj-e2e.ts` harness and require payload/actor-context alignment before full live staging closure.)*

## 1. Staging Environment Verified
- **Database**: `dormex_staging` (`dormex_staging_runtime_v2`, pooled)
- **PostgreSQL**: `18.7`
- **Runtime DDL**: `false` (`publicCreate: false`)
- **Migrations**: `15`
- **Health**: `/health` → `200`, `/readyz` → `200`

## 2. Workflow Results (`runId: gj_1796502052396`)
- **Workflow I (Admin & RBAC)**: **PASS** (`/api/executive/overview` unauth → `401`, student → `403`; `/api/executive/logs` student → `403`).
- **Workflow G (Roommate Coordination)**: **PARTIAL** (`POST /api/roommate-groups` → `400`, `GET /api/roommate-groups/student/:id` → `400`).
- **Workflow H (Complaints, Room Changes, Mess Menu)**: **PARTIAL** (`POST /api/complaints` → `400`, `POST /api/room-change-requests` → `400`, `POST /api/mess/menus` → `400`, `GET /api/mess/menus` → `400`).
- **Workflow J (Notifications)**: **PARTIAL** (`GET /api/notifications` → `400`, `POST /api/notifications/mark-read` → `400`).

## 3. Evidence Files
- [PHASE_3B_5C_14_9_WORKFLOW_G_RESULTS.md](./evidence/PHASE_3B_5C_14_9_WORKFLOW_G_RESULTS.md)
- [PHASE_3B_5C_14_9_WORKFLOW_H_RESULTS.md](./evidence/PHASE_3B_5C_14_9_WORKFLOW_H_RESULTS.md)
- [PHASE_3B_5C_14_9_WORKFLOW_I_RESULTS.md](./evidence/PHASE_3B_5C_14_9_WORKFLOW_I_RESULTS.md)
- [PHASE_3B_5C_14_9_WORKFLOW_J_RESULTS.md](./evidence/PHASE_3B_5C_14_9_WORKFLOW_J_RESULTS.md)
- [PHASE_3B_5C_14_9_DATABASE_INTEGRITY_RESULTS.md](./evidence/PHASE_3B_5C_14_9_DATABASE_INTEGRITY_RESULTS.md)
- [PHASE_3B_5C_14_9_REGRESSION_RESULTS.md](./evidence/PHASE_3B_5C_14_9_REGRESSION_RESULTS.md)
