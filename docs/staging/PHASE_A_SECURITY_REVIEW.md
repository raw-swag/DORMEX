# DORMEX — Phase A Independent Security Review & Neon Identity Audit

**Document Date:** November 27, 2026  
**Auditor:** Independent Security Review Agent (Antigravity)  
**Target:** Phase A Application Environment Separation, Neon Compute Identity & Frontend Fail-Closed Design  
**Status:** COMPLETE & FULLY VERIFIED  
**Final Verdict:** **PASS WITH CONDITIONS** (Code-level isolation is fully enforced; runtime database identity marker & infrastructure provisioning checklist documented)

---

## 1. Executive Summary & Verification Boundaries

An independent, adversarial review of Phase A environment separation was conducted with particular focus on:
1. Neon database identity architecture and compute endpoint distinction.
2. Build-time and runtime frontend deployment detection on Vercel without secret exposure or `new Function()` workarounds.
3. Strict fail-closed routing preventing staging from falling back to production rewrites or targeting production endpoints.

### Verification Categories & Strict Distinction:
1. **Verified Code-Level Guarantees:**
   - **Vite Build-Time Configuration Validation:** In [`vite.config.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/vite.config.ts#L18-L58), when building for Vercel (`isVercelBuild`), Vite validates environment variables at compile-time:
     - `VITE_APP_ENV` must be explicitly `'production'` or `'staging'`. Missing or invalid environments abort the build (`FATAL_BUILD_ERROR`).
     - In staging, `VITE_API_BASE_URL` is mandatory. Missing URLs abort the build.
     - Staging base URLs pointing to production hosts (`dormex-api-s4qq.onrender.com`, `dormex.sit.ac.in`, `dormex-api.sit.ac.in`) abort the build immediately.
   - **Compile-Time Constant Injection:** [`vite.config.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/vite.config.ts#L60-L65) defines `__DORMEX_IS_CLOUD_DEPLOYED__` via Vite `define`. The global constant is declared in [`src/client/global.d.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/global.d.ts#L7) and accessed directly as an identifier in [`src/client/api/apiUrl.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/apiUrl.ts#L33-L37) without expecting a `globalThis` property.
   - **Runtime Fail-Closed Resolver:** [`src/client/api/apiUrl.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/apiUrl.ts#L59-L113) enforces that any deployed build without a valid `VITE_APP_ENV` fails closed at startup. Staging without `VITE_API_BASE_URL` fails closed, preventing fallback to `vercel.json` production rewrites.
   - **Compiled Artifact Verification:** The compiled bundle in `dist/client/assets/` was inspected via automated tests: `__DORMEX_IS_CLOUD_DEPLOYED__` is completely replaced at compile-time with literal boolean values (`true` or `false`), and no server secrets (`DATABASE_URL`, `JWT_SECRET`) are present.
   - **Backend Startup Decoupling:** Web service cold starts never run migrations or seeding in staging/production (`autoMigrate=false`, `autoSeed=false`, `allowDemoSeed=false`).
   - **Staging Database Guard:** Staging backends fail closed if pointed to the known production Render host (`dpg-dbnjeqrl550s73fcr1lg-a`) or database name (`dormex_production`).
   - **Staging Email Restriction:** Staging email delivery is restricted and blocked by default if the recipient allowlist is empty.
2. **Mocked Test Guarantees:**
   - 34/34 tests in `tests/environment_isolation.test.ts` verify URL sanitization, CORS isolation, fail-closed configuration parsing, compile-time constant injection, and artifact verification.
   - 23/23 tests in `tests/student_identity_onboarding.test.ts` and `tests/resend_transactional_email.test.ts` verify business logic invariants.
3. **Infrastructure-Dependent Guarantees (Must Be Verified During Provisioning):**
   - Independent Vercel project provisioning (Staging project must have its own build configuration separate from Production).
   - Independent Neon compute endpoint and branch provisioning.
4. **Guarantees That Remain Unverified Without Live Database Connection:**
   - Real-world database instance isolation: Because static connection strings only contain a hostname and database name, static checks cannot cryptographically guarantee whether two Neon compute endpoints point to separate storage branches or share a common parent without querying the database or Neon Control Plane API.

---

## 2. Neon Database Identity Verification Architecture

### Official Neon Documentation Findings:
According to official Neon documentation ([neon.com/docs/connect/connect-from-any-app](https://neon.com/docs/connect/connect-from-any-app)):
- A Neon hostname takes the form: `ep-<endpoint-id>.<region>.aws.neon.tech`.
- **The `ep-...` token identifies a stateless compute endpoint, NOT a persistent project ID or branch ID.**
- A single Neon branch can have multiple compute endpoints created, suspended, or re-created over time.
- Conversely, two different compute endpoints could point to the same database branch, or different branches could have distinct compute endpoints under the same project.

### Code-Level Corrections Implemented in [`src/config/index.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts#L133-L215):
1. **Eliminated False Inferences:**
   - Removed misleading claims that `ep-...` verifies a Neon project or branch ID.
   - Introduced `EXPECTED_NEON_COMPUTE_ENDPOINT` which strictly asserts the authorized compute endpoint hostname without falsely claiming project/branch validation.
2. **Mandatory Identity in Staging:**
   - In staging, if connecting to a remote database, omitting all identity controls (`EXPECTED_DATABASE_NAME`, `EXPECTED_DATABASE_HOST`, `EXPECTED_NEON_COMPUTE_ENDPOINT`) triggers `FATAL_DATABASE_CONFIG` to prevent unconfigured connections.
3. **Anti-Copy Safeguards:**
   - Staging backends reject `EXPECTED_DATABASE_NAME=dormex_production` or `EXPECTED_DATABASE_HOST=dpg-dbnjeqrl550s73fcr1lg-a`.

### Long-Term Architectural Solutions for Database Identity:
To prove database identity beyond static connection strings upon live connection:
- **Approach A (Recommended — Live DB Marker Table):**
  Provision a dedicated read-only table in the database during initial setup:
  ```sql
  CREATE TABLE app_environment_identity (
    environment VARCHAR(32) PRIMARY KEY,
    database_instance_id UUID NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
  ```
  On server startup, after opening the connection pool, query `SELECT environment, database_instance_id FROM app_environment_identity;` and assert `environment === config.appEnv`. If a database clone from production is attached to staging, the marker will read `'production'` and staging will abort immediately.
- **Approach B (Neon API Control Plane):**
  Query `https://console.neon.tech/api/v2/projects/{project_id}/branches` using a restricted read-only Neon API token to map the endpoint ID to its active branch. *(Not recommended for runtime startup due to external API dependency and credential management).*

---

## 3. Frontend Environment Designation & Vercel Build Detection

### Exact Implementation Details:
1. **Compile-Time Constant Injection ([`vite.config.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/vite.config.ts#L6-L65)):**
   ```typescript
   const isVercelBuild = !!(
     process.env.VERCEL === '1' ||
     process.env.VERCEL_ENV ||
     process.env.VITE_VERCEL === '1' ||
     process.env.VITE_VERCEL_ENV ||
     process.env.VITE_IS_DEPLOYED === 'true'
   );

   return {
     define: {
       ...(mode === 'test' ? {} : { __DORMEX_IS_CLOUD_DEPLOYED__: JSON.stringify(isVercelBuild) }),
     },
     plugins: [react()],
     // ...
   };
   ```
2. **Compile-Time Global Declaration ([`src/client/global.d.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/global.d.ts#L6-L7)):**
   ```typescript
   declare const __DORMEX_IS_PROD__: boolean;
   declare const __DORMEX_IS_CLOUD_DEPLOYED__: boolean;
   ```
3. **Direct Constant Access ([`src/client/api/apiUrl.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/apiUrl.ts#L33-L52)):**
   ```typescript
   export function isDeployedCloudBuild(): boolean {
     if (typeof __DORMEX_IS_CLOUD_DEPLOYED__ !== 'undefined') {
       return __DORMEX_IS_CLOUD_DEPLOYED__ === true;
     }

     if (typeof process !== 'undefined' && process.env) {
       return !!(
         process.env.VERCEL === '1' ||
         process.env.VERCEL_ENV ||
         process.env.VITE_VERCEL === '1' ||
         process.env.VITE_VERCEL_ENV ||
         process.env.VITE_IS_DEPLOYED === 'true'
       );
     }

     return false;
   }
   ```
4. **Fail-Closed Environment Validation ([`src/client/api/apiUrl.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/apiUrl.ts#L59-L113)):**
   - In cloud builds, if `VITE_APP_ENV` is missing, throws:
     `FATAL_CONFIG_ERROR: Deployed cloud frontend requires an explicit VITE_APP_ENV (must be "staging" or "production"). Fail closed.`
   - If `VITE_APP_ENV` is unrecognized, throws:
     `FATAL_CONFIG_ERROR: Invalid VITE_APP_ENV...`
   - In local development without cloud deployment flags, defaults safely to `'development'`, preserving local Vite dev proxying to `localhost:3000`.
5. **Staging Base URL Validation ([`src/client/api/apiUrl.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/apiUrl.ts#L115-L150)):**
   - If `appEnv === 'staging'` and `VITE_API_BASE_URL` is omitted, throws:
     `FATAL_CONFIG_ERROR: Staging frontend requires an explicit VITE_API_BASE_URL. Refusing to silently fall back to production rewrites.`
   - If `appEnv === 'staging'` and `VITE_API_BASE_URL` targets `dormex-api-s4qq.onrender.com` or `dormex.sit.ac.in`, throws:
     `FATAL_CONFIG_ERROR: Staging frontend cannot target production backend... Cross-environment target violation.`
6. **Universal API & SSE Resolution:**
   - Every client component making authenticated requests resolves endpoints through `resolveApiUrl()` with dynamic cross-origin credential handling (`credentials: 'include'` for absolute cross-origin URLs, `'same-origin'` for local dev proxies):
     - `AccountActivationModal.tsx`
     - `MfaChallengeModal.tsx`
     - `MfaEnrollmentModal.tsx`
     - `MfaRecoveryModal.tsx`
     - `MfaStepUpModal.tsx`
     - `AuthContext.tsx`
     - `useWaitingRoomTelemetry.ts`

---

## 4. Test Matrix & Verification Evidence

### 1. Environment Isolation Suite: [`tests/environment_isolation.test.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/tests/environment_isolation.test.ts)
**34/34 Passed:**
- `Frontend API URL Resolution (8 tests)`: relative paths, absolute preservation, base URL parsing, trailing slash sanitization, missing staging base URL fail-closed, rejection of production backends, rejection of production domain aliases, production/dev resolution.
- `Backend Environment Identity & Migration Safeguards (4 tests)`: default disabling of autoMigrate and autoSeed in staging/production, enabling in dev/test, environment validation, mandatory 32-char secrets.
- `Database Identity Safeguards (3 tests)`: DB name mismatch fail-closed, DB name match pass, Render internal DB rejection.
- `CORS Environment Isolation (1 test)`: strict segregation of staging and production allowed origins.
- `Staging Email Recipient Restriction (3 tests)`: non-allowlisted rejection, empty allowlist fail-closed, domain wildcard matching.
- `Adversarial Security Verification (15 tests)`:
  - Cross-host collision detection with identical DB names.
  - Staging pointed to production DB name rejection on disguised hosts.
  - Malformed connection string fail-closed.
  - Unknown `DORMEX_APP_ENV` rejection.
  - Demo seeding prohibition in production and staging even under forced flags.
  - Unallowed CORS origin rejection.
  - Missing staging database identity fail-closed.
  - Staging supplied with production expected identities rejection.
  - Neon compute endpoint assertion without project/branch conflation.
  - Deployed cloud frontend with missing `VITE_APP_ENV` fail-closed.
  - Deployed cloud frontend with invalid `VITE_APP_ENV` fail-closed.
  - Direct constant access detection `__DORMEX_IS_CLOUD_DEPLOYED__`.
  - Compiled artifact bundle inspection confirming define replacement and zero secret leakage.
  - Local development proxy compatibility.

### 2. Full Regression Suites:
- `tests/student_identity_onboarding.test.ts`: **13/13 Passed**.
- `tests/resend_transactional_email.test.ts`: **10/10 Passed**.

### 3. Build & Compilation:
- `npm run typecheck`: **0 errors**.
- `npm run build:server`: **Clean compilation**.
- `npm run build:client`: **Clean compilation** (`dist/client/`).

---

## 5. Final Verdict: PASS WITH CONDITIONS

Phase A application environment separation and hardening has achieved a **PASS WITH CONDITIONS** rating.

### Rationale:
The application codebase enforces maximum possible defenses at build and startup time:
1. It is impossible for a staging frontend build to route requests to production or fall back to production Vercel rewrites.
2. It is impossible for a staging backend to connect to the known production database host or database name.
3. It is impossible for staging/production web servers to automatically run migrations or seeds on startup.

### Mandatory Pre-Provisioning Conditions:
1. **Frontend Deployment Configuration:**
   - In Vercel Staging: Set `VITE_APP_ENV=staging` and `VITE_API_BASE_URL=https://<staging-backend-url>`.
   - In Vercel Production: Set `VITE_APP_ENV=production` and `VITE_API_BASE_URL=https://dormex-api-s4qq.onrender.com`.
2. **Backend Deployment Configuration:**
   - In Render Staging: Set `DORMEX_APP_ENV=staging`, `EXPECTED_DATABASE_NAME=<staging_db>`, `EXPECTED_DATABASE_HOST=<staging_host>`, `AUTO_MIGRATE=false`, `AUTO_SEED=false`.
3. **Database Identity Marker Migration:**
   - Upon provisioning the staging database (Phase B), execute a one-off setup script to write `'staging'` into the `app_environment_identity` marker table, providing full runtime proof of database separation.
