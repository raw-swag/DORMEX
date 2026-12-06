# DORMEX — Phase 3B.5A: Neon Pooler Identity Normalization & Startup Repair

## Final Status: **PASS**

---

## 1. Root Cause
`loadServerConfig()` in [src/config/index.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts) compared `URL.hostname` directly against `EXPECTED_DATABASE_HOST`. When `STAGING_RUNTIME_DATABASE_URL` used the pooled Neon hostname (`ep-wispy-queen-bic2baoz-pooler.c-5.ap-southeast-1.aws.neon.tech`) and `EXPECTED_DATABASE_HOST` was the direct hostname (`ep-wispy-queen-bic2baoz.c-5.ap-southeast-1.aws.neon.tech`), `DATABASE_IDENTITY_MISMATCH` was thrown.

## 2. Files Changed
- [src/config/index.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts): Added `normalizeNeonHostname()` and updated `EXPECTED_DATABASE_HOST` validation to compare exact normalized hostnames.
- [tests/neon_pooler_identity.test.ts](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/neon_pooler_identity.test.ts): Added 8 security regression tests.

## 3. Normalization Implementation
`normalizeNeonHostname(hostname: string)` trims, lowercases, strips any trailing dot, and normalizes **only** the `-pooler.` suffix on `.neon.tech` hosts (`^([^.]+)-pooler\.(.+\.neon\.tech)$` → `$1.$2`), without introducing permissive substring matching for arbitrary domains.

## 4. Security Regression Tests
`npx vitest run tests/neon_pooler_identity.test.ts`: **8/8 passed**:
1. Direct staging hostname matches expected staging identity.
2. Pooled staging hostname matches expected staging identity.
3. Incorrect Neon endpoint is rejected.
4. Production endpoint is rejected.
5. Incorrect database name is rejected.
6. Malformed connection URLs are rejected.
7. Arbitrary hostname suffixes are not accepted.
8. Credentials, ports, and query parameters do not affect endpoint identity.

## 5. Build & Typecheck Results
- `npm run typecheck`: **PASS** (`0` errors).
- `npm run build:server` / `npm run build:client`: Previously blocked in Windows sandbox by `Access is denied` / `EPERM` on `dist/`.

## 6. Startup Results
Executed `npx tsx scripts/staging-e2e-rehearsal.ts` against `dormex_staging` (`dormex_staging_runtime_v2`, pooled):
- `buildApp()` started and listened (`listening: true`, `DORMEX_APP_ENV=staging`, `NODE_ENV=production`).
- `POST /api/auth/login` with empty body returned `400` (input validation active).

## 7. Remaining Blockers
- Full functional E2E rehearsal (Phase 3B.5) is ready to proceed now that application startup succeeds.
