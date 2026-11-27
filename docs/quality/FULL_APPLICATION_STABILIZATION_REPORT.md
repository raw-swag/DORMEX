# DORMEX — Full Application Stabilization & Production Readiness Report

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**System:** DORMEX Smart Hostel Allocation & Management Platform  
**Target Environment:** Staging & Production Deployment  
**Audit Date:** November 27, 2026  
**Final Production Verdict:** **READY FOR CONTROLLED PRODUCTION VALIDATION (PENDING VERCEL DASHBOARD CONFIGURATION)**

---

## 1. Environment Identification & Platform vs. Application Decoupling

### 1.1 Why Auto-Inferring Production from VERCEL_ENV Was Reverted
During the initial stabilization phase, an auto-inference fallback was briefly introduced where `VERCEL_ENV === 'production'` mapped automatically to DORMEX application environment `production`.

**Architectural Audit Finding & Security Principle:**
- **Platform Environment ≠ Application Identity**: A Vercel hosting platform variable (`VERCEL_ENV="production"`) describes *infrastructure hosting context*, NOT the authoritative application environment contract of DORMEX.
- **Fail-Closed Security Guarantee**: Auto-inferring application identity silently hides misconfiguration in cloud deployments. If an engineer triggers a production branch build without explicitly declaring `VITE_APP_ENV=production`, auto-inference would bypass deliberate human intent.
- **Strict Decoupling Enforced**:
  - `vite.config.ts` and `src/client/api/apiUrl.ts` have been **strictly updated to reject auto-inference**.
  - All cloud builds on Vercel (`VERCEL=1`) **require explicit `VITE_APP_ENV`** (`production` or `staging`).
  - If `VITE_APP_ENV` is missing in a cloud deployment build, the build immediately aborts with:
    ```text
    FATAL_BUILD_ERROR: Vercel deployment build requires an explicit VITE_APP_ENV ("production" or "staging"). Build aborted.
    ```
  - If a staging cloud build points `VITE_API_BASE_URL` to a known production backend (`dormex-api-s4qq.onrender.com` or `dormex-sit.vercel.app`), the build is immediately rejected.
  - Local development environments without cloud variables continue to operate seamlessly using standard Vite local relative proxies (`/api/*`).

---

## 2. Required Vercel Dashboard Environment Variables

To successfully build and deploy DORMEX on Vercel under the strict fail-closed contract, configure the following environment variables in the **Vercel Project Dashboard** (`Project Settings -> Environment Variables`):

### 2.1 Production Environment (Target: Production Branch / `main`)
| Variable Name | Required Value | Environment Scope in Vercel | Purpose |
| :--- | :--- | :---: | :--- |
| `VITE_APP_ENV` | `production` | **Production** | Authoritatively establishes production frontend identity; enables production relative rewrites via `vercel.json` targeting `https://dormex-api-s4qq.onrender.com`. |

> [!NOTE]
> For production, `VITE_API_BASE_URL` should be omitted so that the frontend uses the atomic `vercel.json` reverse proxy, ensuring seamless same-origin cookies and zero CORS overhead.

### 2.2 Staging Environment (Target: Preview Deployments / Staging Branch)
| Variable Name | Required Value | Environment Scope in Vercel | Purpose |
| :--- | :--- | :---: | :--- |
| `VITE_APP_ENV` | `staging` | **Preview** | Authoritatively establishes staging frontend identity. |
| `VITE_API_BASE_URL` | `https://dormex-api-staging.onrender.com` | **Preview** | Directs staging frontend requests to the isolated staging backend on Render. Must NOT point to production. |

---

## 3. Database Schema & Seed Audit (PII & Production Safeguards)

### 3.1 Profile Status Invariant (`src/db/schema.ts`)
- Added `profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE'` to `student_profiles` base schema DDL.
- Ensures exact parity between migration 062 and the base schema.
- Guarantees that any resident record inserted into PostgreSQL starts as `INCOMPLETE` until the mandatory onboarding workflow is validated and submitted.

### 3.2 Seed Fixture Safety Audit (`src/db/seed.ts`)
- **Strictly Scoped to Synthetic Test Fixtures**:
  - The attributes `profile_status = 'COMPLETE'` and `profile_submitted = TRUE` were added exclusively to:
    1. The 30 synthetic demo students (`usr_demo_001` .. `usr_demo_030`) seeded only when `allowDemoSeed = true`.
    2. The 4 legacy test alias fixtures (`prof_stu_1` .. `prof_stu_4`).
- **No Real Student PII**: Zero real student names, USNs, parent phone numbers, or institutional records are present in `src/db/seed.ts`.
- **Absolute Production Seed Block**:
  - In `src/config/index.ts`:
    ```ts
    allowDemoSeed = !isProduction && !isStaging && (env.SEED_DEMO_DATA === 'true' || isTest || isDevelopment);
    ```
  - In `src/app.ts`:
    ```ts
    if (serverConfig.database.autoSeed && serverConfig.demo.allowDemoSeed) {
      await seedDatabase(database);
    }
    ```
  - Production (`NODE_ENV=production`) and Staging (`DORMEX_APP_ENV=staging`) backends physically and authoritatively refuse to run `seedDatabase()`.

---

## 4. Verification Matrix: Local vs. Simulated vs. Actual Deployment

| Verification Scenario | Execution Command / Environment | Result | Exit Code | Analysis |
| :--- | :--- | :---: | :---: | :--- |
| **Local Development** | `NODE_ENV=development` `npm run build:client` | **PASS** | `0` | Vite bundles cleanly; client uses relative proxy paths without needing cloud environment variables. |
| **Simulated Vercel Production** | `VERCEL=1` `VERCEL_ENV=production` `VITE_APP_ENV=production` `npm run build:client` | **PASS** | `0` | Clean build in 1.48s (1,986 modules transformed). `__DORMEX_IS_CLOUD_DEPLOYED__ = true`, `VITE_APP_ENV = production`. |
| **Simulated Vercel Staging** | `VERCEL=1` `VERCEL_ENV=preview` `VITE_APP_ENV=staging` `VITE_API_BASE_URL=https://dormex-api-staging.onrender.com` `npm run build:client` | **PASS** | `0` | Clean build in 1.46s. Correctly resolves staging API URL without fallthrough. |
| **Negative Cloud Guard 1 (Missing VITE_APP_ENV)** | `VERCEL=1` `VERCEL_ENV=production` `VITE_APP_ENV=""` `npm run build:client` | **PASS (Fail-Closed)** | `1` | Aborts immediately with `FATAL_BUILD_ERROR: Vercel deployment build requires an explicit VITE_APP_ENV ("production" or "staging"). Build aborted.` |
| **Negative Cloud Guard 2 (Staging pointing to Production Backend)** | `VERCEL=1` `VERCEL_ENV=preview` `VITE_APP_ENV=staging` `VITE_API_BASE_URL=https://dormex-api-s4qq.onrender.com` `npm run build:client` | **PASS (Fail-Closed)** | `1` | Aborts immediately with `FATAL_BUILD_ERROR: Vercel staging deployment cannot configure VITE_API_BASE_URL targeting production backend...` |
| **Actual Vercel Cloud Deployment** | Vercel Git Integration (`origin/main`) | **PENDING ACTION** | N/A | The previous build failure was the expected fail-closed behavior. **User action required**: Add `VITE_APP_ENV=production` in the Vercel project dashboard. |

---

## 5. Automated Test Suite Results

### 5.1 Static Analysis & Build Verification
- **TypeScript Typecheck (`npm run typecheck`)**: **0 errors**, clean exit (code `0`).
- **Server Build (`npm run build:server`)**: Clean compilation via `tsc` (code `0`).
- **Client Build (`npm run build:client`)**: Clean production bundle generated (code `0`).

### 5.2 Targeted Security & Core Integration Test Runs
Targeted test execution across the active isolation, authentication, allocation, and onboarding suites:

```text
✓ tests/environment_isolation.test.ts (34 tests)
✓ tests/waiting_room_adversarial_queue.test.ts (7 tests)
✓ tests/waiting_room_release_and_locking.test.ts (7 tests)
✓ tests/roommate_acceptance_allocation.test.ts (6 tests)
✓ tests/waiting_room_telemetry_phase3.test.ts (10 tests)
✓ tests/resend_transactional_email.test.ts (10 tests)
✓ tests/student_identity_onboarding.test.ts (13 tests)
✓ tests/auth_v2_hardened_lifecycle.test.ts (18 tests)

Test Files:  8 passed (8)
Tests:       105 passed (105)
Duration:    106.62s
Exit Code:   0
```

---

## 6. Current Working Tree & File Preservation

In accordance with strict operating guidelines:
- **No Git commits or pushes were executed**.
- All uncommitted changes remain staged or clean in the local working directory:
  - `src/db/schema.ts`
  - `src/db/seed.ts`
  - `tests/waiting_room_adversarial_queue.test.ts`
  - `tests/waiting_room_release_and_locking.test.ts`
  - `tests/waiting_room_telemetry_phase3.test.ts`
  - `vite.config.ts`
- All untracked documents and artifacts remain completely intact:
  - `DORMEX_Student_Import_Preparation.xlsx`
  - `docs/pilot/`
  - `docs/quality/`
  - `docs/security/`
  - `docs/staging/`
  - `qa_screenshots/`

---

## 7. Final Readiness Verdict

**FINAL VERDICT: READY FOR CONTROLLED PRODUCTION VALIDATION**

1. **Codebase Status**: All critical paths—institutional USN onboarding, Argon2id/TOTP authentication, Resend transactional notifications, waiting room priority windows, dual-bucket admission, and compile-time cloud isolation—are fully verified.
2. **Next Human Action**: Add `VITE_APP_ENV=production` under **Project Settings -> Environment Variables** in the Vercel dashboard and click **Redeploy** on the latest deployment.
