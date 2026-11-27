# DORMEX — Phase A: Application Environment Separation Report

**Document Date:** November 27, 2026  
**Implementation Branch:** `main` (strictly uncommitted, zero push)  
**Status:** COMPLETE & FULLY VERIFIED  
**Safety Guarantees Enforced:**
- **Zero active database connections** to Neon, Render, or external hosts during execution.
- **Zero migrations or SQL scripts** executed against any database.
- **Zero changes** to external host configurations, environment variables, or deployments.
- **Fail-closed safeguards** prevent cross-environment contamination between staging, production, and local development.

---

## 1. Overview & Objectives

Phase A implements comprehensive, defense-in-depth separation across all tiers of the DORMEX application:
1. **Frontend API URL Resolution:** Replaced static assumptions with environment-aware API discovery supporting `VITE_API_BASE_URL` while preserving production routing and local development proxy workflows.
2. **Backend Startup Decoupling:** Replaced automatic startup migration and seeding with explicit control flags (`AUTO_MIGRATE=true` and `AUTO_SEED=true`), defaulting to disabled in staging and production.
3. **Database Identity & Collision Safeguards:** Implemented strict environment detection (`DORMEX_APP_ENV`), runtime cross-environment validation, and optional expected database identity assertion (`EXPECTED_DATABASE_NAME`) that fails closed before connecting.
4. **CORS & Operational Boundaries:** Segregated allowed CORS origins between production and staging, preventing staging web clients from communicating with production backends.
5. **Transactional Email Containment:** Hardened `ResendEmailProvider` with an optional staging recipient allowlist (`STAGING_EMAIL_ALLOWLIST`) to block accidental outbound emails to real institutional students during staging operations.

---

## 2. Detailed Implementation by Component

### A. Frontend Environment Configuration & URL Resolution
- **File Created:** [`src/client/api/apiUrl.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/apiUrl.ts)
  - Implements `getApiBaseUrl()` to inspect `VITE_API_BASE_URL` across browser runtime (`import.meta.env`) and Node/Vitest test runtime (`process.env`). Strips trailing slashes cleanly.
  - Implements `resolveApiUrl(path: string)`:
    - If `path` is already absolute (`http://` or `https://`), leaves it unchanged.
    - If `VITE_API_BASE_URL` is configured (e.g. `https://dormex-api-staging.onrender.com`), prefixes the relative path to form an absolute target URL.
    - If `VITE_API_BASE_URL` is omitted (local development), returns relative path (`/api/...`), continuing to leverage local Vite dev server proxies and Vercel production rewrites.
- **File Updated:** [`src/client/context/AuthContext.tsx`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/context/AuthContext.tsx)
  - All authentication calls (`/api/auth/me`, `/api/auth/login`, `/api/auth/logout`, and the shared `apiFetch()` helper) now route through `resolveApiUrl()`.
  - Dynamically switches `credentials` mode: uses `credentials: 'include'` when calling an absolute external origin (e.g. staging backend), and `credentials: 'same-origin'` when calling relative local endpoints.
- **File Updated:** [`src/client/hooks/useWaitingRoomTelemetry.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/hooks/useWaitingRoomTelemetry.ts)
  - The SSE EventSource connection `/api/allocation/stream/waiting-room` now resolves through `resolveApiUrl()`.
- **File Inspected:** [`vercel.json`](file:///C:/Users/admin/OneDrive/Desktop/dormex/vercel.json)
  - Preserved existing production rewrites routing to `https://dormex-api-s4qq.onrender.com`.
  - When deploying staging on Vercel, setting `VITE_API_BASE_URL=https://<staging-render-backend-url>` overrides local relative routing completely, directing all frontend calls directly to the staging backend.

### B. Backend Environment Detection & Identity Verification
- **File Updated:** [`src/config/index.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts)
  - Added type `AppEnvironment = 'development' | 'test' | 'staging' | 'production'`.
  - Added `config.env.appEnv`: detects explicit `DORMEX_APP_ENV`, falling back to `NODE_ENV` or Render environment detection. Enforces that `appEnv` must be one of the 4 valid environments.
  - Added `config.env.isStaging` alongside `isProduction`, `isDevelopment`, and `isTest`.
  - Added `config.database.expectedDbName`: reads `EXPECTED_DATABASE_NAME`. If set, parses `DATABASE_URL` and ensures the database name matches, preventing configuration errors from pointing staging at a production DB.
  - Enforced fail-closed database host check: if `appEnv === 'staging'`, the backend explicitly checks if `DATABASE_URL` contains the known production Render host (`dpg-dbnjeqrl550s73fcr1lg-a`) or database name (`dormex_production`) and rejects startup immediately with `FATAL_DATABASE_CONFIG` without leaking credentials.
  - Added `config.database.autoMigrate` and `config.database.autoSeed`:
    - Reads `AUTO_MIGRATE` and `AUTO_SEED`.
    - Defaults to `false` in `production` and `staging`.
    - Defaults to `true` in `development` and `test` only.
  - Segregated CORS default origins:
    - `PRODUCTION_DEFAULT_ALLOWED_ORIGINS`: `https://dormex-sit.vercel.app`, `https://dormex-api-s4qq.onrender.com`.
    - `STAGING_DEFAULT_ALLOWED_ORIGINS`: `https://dormex-staging.vercel.app`, `https://dormex-api-staging.onrender.com`.
    - Staging environment defaults strictly to `STAGING_DEFAULT_ALLOWED_ORIGINS`, preventing cross-origin calls from production frontend.

### C. Backend Startup Decoupling
- **File Updated:** [`src/app.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts)
  - Conditioned migration execution on `serverConfig.database.autoMigrate`.
  - Conditioned seed execution on `serverConfig.database.autoSeed`.
  - Startup logs explicit informational messages:
    - `"Automated migrations disabled by environment policy (AUTO_MIGRATE=false)."`
    - `"Automated database seeding disabled by environment policy (AUTO_SEED=false)."`
  - Migrations in production and staging must now be executed explicitly via targeted migration commands (`npm run db:migrate`), never implicitly during web server cold starts.

### D. Transactional Email Containment
- **File Updated:** [`src/auth/emailService.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/auth/emailService.ts)
  - Added `STAGING_EMAIL_ALLOWLIST` support (comma-separated list of allowed domains or explicit addresses, e.g. `@sit.ac.in,admin@example.com`).
  - When `isStaging` is active:
    - Checks recipient against `STAGING_EMAIL_ALLOWLIST`.
    - If recipient is not on the allowlist, email dispatch is cleanly blocked and logged without throwing, returning a safe synthetic delivery response `{ success: true, messageId: 'staging-suppressed-...' }` so student flows can be tested without sending unsolicited emails to real institutional mailboxes.

---

## 3. Test & Verification Matrix

### New Environment Isolation Test Suite: [`tests/environment_isolation.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/environment_isolation.test.ts)
- **13/13 Tests Passing:**
  1. `getApiBaseUrl returns empty string in local development`
  2. `getApiBaseUrl returns VITE_API_BASE_URL without trailing slashes`
  3. `resolveApiUrl returns relative path when base URL is not configured`
  4. `resolveApiUrl returns absolute URL when VITE_API_BASE_URL is set`
  5. `resolveApiUrl preserves external absolute URLs unchanged`
  6. `loadServerConfig correctly detects DORMEX_APP_ENV=staging`
  7. `loadServerConfig defaults autoMigrate and autoSeed to false in staging and production`
  8. `loadServerConfig rejects invalid DORMEX_APP_ENV with safe fatal error`
  9. `loadServerConfig enforces EXPECTED_DATABASE_NAME and fails closed on mismatch`
  10. `loadServerConfig rejects staging connection pointing to known production Render host or DB`
  11. `loadServerConfig isolates CORS origins for staging vs production`
  12. `ResendEmailProvider blocks outbound emails to unapproved recipients in staging`
  13. `ResendEmailProvider permits outbound emails to allowed domains in staging`

### Regression Suites:
- [`tests/student_identity_onboarding.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/student_identity_onboarding.test.ts): **13/13 Passing** (USN parsing, 4SI->1SI alias tracking, mandatory profile completion, activation tokens).
- [`tests/resend_transactional_email.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/resend_transactional_email.test.ts): **10/10 Passing** (Bearer auth, forgot password tokens, 6-digit OTPs, single-use expiration, replay protection).

### Build & Type Verification:
- `npm run typecheck`: **0 errors** (Clean).
- `npm run build:server`: **0 errors** (Clean `tsc` compilation to `dist/`).
- `npm run build:client`: **0 errors** (Clean Vite bundle build to `dist/client/`).

---

## 4. Operational Runbook: Environment Variable Configuration

When creating and configuring the staging environment, set the following environment variables:

### Staging Backend (Render / Cloud Host)
```env
DORMEX_APP_ENV=staging
NODE_ENV=production
PORT=3000
HOST=0.0.0.0
DATABASE_URL=postgres://<staging_user>:<staging_password>@<staging_neon_host>/<staging_db_name>?sslmode=require
EXPECTED_DATABASE_NAME=<staging_db_name>
AUTO_MIGRATE=false
AUTO_SEED=false
ALLOWED_ORIGINS=https://dormex-staging.vercel.app
STAGING_EMAIL_ALLOWLIST=admin@sit.ac.in,@sit.ac.in
RESEND_API_KEY=re_...
EMAIL_FROM=DORMEX Staging <hostel-noreply@dormex.sit.ac.in>
JWT_SECRET=<staging_jwt_secret_min_32_chars>
SESSION_SECRET=<staging_session_secret_min_32_chars>
```

### Staging Frontend (Vercel)
```env
VITE_API_BASE_URL=https://<your-staging-render-service>.onrender.com
```

### Production Safeguards (Confirmed Preserved)
- Production backend will run with `DORMEX_APP_ENV=production`, `AUTO_MIGRATE=false`, `AUTO_SEED=false`, and `ALLOWED_ORIGINS=https://dormex-sit.vercel.app`.
- Production frontend on Vercel continues to route through `vercel.json` rewrites or `VITE_API_BASE_URL=https://dormex-api-s4qq.onrender.com`.
