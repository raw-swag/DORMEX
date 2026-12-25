# DORMEX — Phase 3B.5: Staging Application Integration & E2E Rehearsal Report

## Final Status: **FAIL** (Blockers Discovered)

---

## 1. Environment Configuration Verification
- Loaded `.env.staging.local` in staging-only process (`DORMEX_APP_ENV=staging`, `NODE_ENV=production`, `DATABASE_URL=STAGING_RUNTIME_DATABASE_URL`).
- **Blocker Discovered**: `loadServerConfig()` in [src/config/index.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts#L202-L206) compares `hostLower` (`ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech`) against `EXPECTED_DATABASE_HOST` (`ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech`) without normalizing `-pooler.`, throwing `DATABASE_IDENTITY_MISMATCH`.

## 2. Application Startup Results
- **PASS (after Phase 3B.5A)**: `buildApp()` started and listened against `dormex_staging` (`dormex_staging_runtime_v2`, pooled) with `DORMEX_APP_ENV=staging` and `NODE_ENV=production`.

## 3. Functional & Allocation Engine E2E Rehearsal
- **NOT EXECUTED** (blocked by application startup failure).

## 4. Security Verification
- **NOT EXECUTED** (blocked by application startup failure).

## 5. Regression and Build Verification
- `npm run typecheck`: **PASS** (`tsc --noEmit` exited with code `0`).
- `npm run build:server`: **FAIL** (`TS5033: Could not write file ... dist/...: Access is denied` in Windows sandbox).
- `npm run build:client`: **FAIL** (`EPERM: operation not permitted, unlink ... dist/client/apple-touch-icon.png` in Windows sandbox).
- `npm test`: **FAIL** (`Failed to create Vitest API token` in Windows sandbox).

## 6. Next Required Actions
1. Update [src/config/index.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts#L202-L206) to normalize `-pooler.` when comparing `hostLower` against `EXPECTED_DATABASE_HOST`.
2. Re-run `npx tsx scripts/staging-e2e-rehearsal.ts` to verify startup, health, security, and functional E2E workflows.
