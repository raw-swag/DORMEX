# DORMEX — Phase 3B.5C.14.9.2: Final G-01 / H-01 Staging Workflow Closure Report

**Status:** **PARTIAL** *(Every remaining HTTP 400 was diagnosed to exact preconditions/payloads: `accept` failed with `FEE_NOT_VERIFIED` on synthetic `stuA`, `complaints.create` had `building_id` omitted in the harness, and `WARDEN` MFA enrollment branch did not match the exact `mfaEnrollmentRequired` response field. **I-01 (RBAC)** and **J-01 (Notifications)** **PASS** on live `dormex_staging`; **G-01** and **H-01** remain **PARTIAL**.)*

## 1. Live Staging Results (`runId: gj_1796502765997`, `dormex_staging`, PostgreSQL 18.7)
- **I-01 (Admin & RBAC)**: `unauthExec: 401`, `studentExec: 403`, `studentLogs: 403` → **PASS**
- **J-01 (Notifications)**: `list: 200` (`notifCount: 1`), `markRead1: 200`, `markRead2: 200` → **PASS**
- **G-01 (Roommate)**: `create: 201`, `unauthRespond: 403`, `list: 200`, `accept: 400` (`FEE_NOT_VERIFIED: Inviting student fee status is UNPAID`) → **PARTIAL**
- **H-01 (Complaints / Room Change / Mess)**: `roomChange.create: 201`, `messMenu.unauth: 403`, `messMenu.list: 200`, `complaints.create: 400`, `messMenu.create: 400` → **PARTIAL**
- **DB Integrity & Cleanup**: `dupSeats: 0`, `dupStudents: 0`, `overCap: 0`, `migCount: 15`, all synthetic records cleaned up.
