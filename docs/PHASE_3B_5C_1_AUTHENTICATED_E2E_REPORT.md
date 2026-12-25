# DORMEX — Phase 3B.5C.1: Authenticated Staging E2E Report

## Final Status: **FAIL** *(Superseded by Phase 3B.5C.2: login contract corrected to `identifier`, invalid credentials return `401`, valid admin login returns `503` without `RESEND_API_KEY`)*

---

## 1. Provisioned Test Identities
- `SUPER_ADMIN`: `usr_admin_1796228533169_a9dca729` (bootstrapped via `executeBootstrapSuperAdmin()` in `scripts/bootstrap-super-admin.ts` against `dormex_staging`).

## 2. Live HTTP Results
- `POST /api/auth/login` with `{ email, password }`: **HTTP 400** (schema expects `identifier` rather than `email`).
- `GET /api/auth/me`: **HTTP 401** (unauthenticated).
- `GET /api/admin/overview`: **HTTP 401** (unauthenticated).
- `GET /api/notifications`: **HTTP 401** (unauthenticated).

## 3. Remaining Untested Workflows
- Authenticated student registration, login, eligibility & fee verification, priority-window seat allocation (1–50 @ 5:00 PM, 51–100 @ 5:15 PM, 101–150 @ 5:30 PM), roommate coordination, complaints, room changes, mess menu upload, and notifications against `dormex_staging`.
