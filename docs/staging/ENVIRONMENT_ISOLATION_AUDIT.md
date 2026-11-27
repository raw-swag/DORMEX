# DORMEX — Environment & Database Isolation Audit Report

**Date of Audit:** 2026-11-27  
**Scope:** Read-Only Audit of Configuration Files, Hosting Descriptors, Database Selection, and Migration Lifecycles.  
**Strict Safety Guarantee:** **0 database connections made, 0 queries executed, 0 migrations run, 0 deployments altered.**

---

## 1. Executive Summary: Current Isolation Verdict

> [!CAUTION]
> **VERDICT: Staging Environment Isolation is CURRENTLY UNVERIFIED and DANGEROUSLY COUPLED to Production.**
> 
> The codebase and infrastructure currently contain **zero separation** between staging and production hosting services:
> 1. `vercel.json` hardcodes a single production backend proxy URL: `https://dormex-api-s4qq.onrender.com`. Any staging frontend deployed from this repository will automatically proxy requests to the production Render backend service.
> 2. `src/app.ts` executes `runMigrations(database)` and `seedDatabase(database)` unconditionally on every server boot. If an instance starts with a database connection string, migrations and demo seeding are immediately attempted.
> 3. The local `.env` currently contains a Neon connection string targeting a database host (`ep-restless-dream-b3frepsh-pooler.c-4.ap-southeast-1.aws.neon.tech/neondb`). It is currently unverified whether this database belongs to the `dormex-staging` project or contains production data.
> 4. There is no `DORMEX_APP_ENV` runtime check or discriminator preventing staging from pointing to the production database or vice versa.

---

## 2. Environment Architecture & Relationships

### Current Architecture Topology (Tightly Coupled)

```mermaid
flowchart TD
    subgraph Frontend["Frontend Layer (Vercel)"]
        V_PROD["Production Frontend\n(dormex.vercel.app / dormex-sit.vercel.app)"]
        V_STG["Staging Frontend (Preview/Branch)\n[NO SEPARATE CONFIG]"]
    end

    subgraph Proxy["Routing Proxy (vercel.json)"]
        REW["Hardcoded Rewrites:\n/api/* -> https://dormex-api-s4qq.onrender.com/api/*\n/health -> https://dormex-api-s4qq.onrender.com/health"]
    end

    subgraph Backend["Backend Layer (Render)"]
        R_PROD["Render Web Service\n(dormex-api-s4qq.onrender.com)\nPORT: 10000 / NODE_ENV: production"]
        R_BOOT["app.ts Startup Hook:\n1. runMigrations(db)\n2. seedDatabase(db)"]
    end

    subgraph Database["Database Layer"]
        NEON["Neon PostgreSQL\n(ep-restless-dream-b3frepsh-...)\nDATABASE_URL in .env"]
        RENDER_INTERNAL["Render Internal DB\n(dpg-dbnjeqrl550s73fcr1lg-a)\nRender internal postgres"]
    end

    V_PROD --> REW
    V_STG -.->|ACCOUNTS MERGED!| REW
    REW --> R_PROD
    R_PROD --> R_BOOT
    R_BOOT -->|If configured| RENDER_INTERNAL
    R_BOOT -->|If configured| NEON
```

### Key Couplings Identified:
1. **Frontend Proxying:** In [`vercel.json`](file:///C:/Users/admin/OneDrive/Desktop/dormex/vercel.json), all `/api/(.*)` requests rewrite to `https://dormex-api-s4qq.onrender.com/api/$1`. Vercel branch previews or staging deployments will blindly talk to `dormex-api-s4qq.onrender.com` (Production Render).
2. **Backend Startup Hooks:** In [`src/app.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/app.ts#L50-L55):
   ```typescript
   await withMigrationLock(database, async () => {
     await runMigrations(database);
     await seedDatabase(database);
   });
   ```
   Starting the backend server immediately executes schema migrations against whichever database is in `DATABASE_URL`.
3. **CORS Allowlist:** In [`src/config/index.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts), default origins only include `dormex-sit.vercel.app` and `dormex-api-s4qq.onrender.com`. A distinct staging Vercel domain will be blocked by CORS unless `CORS_ALLOWED_ORIGINS` is configured.

---

## 3. Database Identity & Configuration Safeguards

| Component | Configuration Source | Findings & Risk Analysis |
|---|---|---|
| **Active Local `.env`** | Local root file | Targets `ep-restless-dream-b3frepsh-pooler.c-4.ap-southeast-1.aws.neon.tech/neondb` with `NODE_ENV=development`. Neon project/branch mapping is completely opaque from local files. |
| **Render Internal Host** | `RENDER_INTERNAL_DB_HOST` in [`src/config/index.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts#L136) | Defaults to `dpg-dbnjeqrl550s73fcr1lg-a`. If deployed on Render without setting `RENDER_INTERNAL_DB_HOST`, it assumes this production database. |
| **Database Selection Logic** | `process.env.DATABASE_URL` | Sole discriminator. Any backend instance that receives the production `DATABASE_URL` will connect to production. There is no cryptographic project ID check, no cluster-ID validation, and no environment guard preventing cross-connection. |
| **Migration Runner** | `src/db/migrate.ts` / `npm run migrate` | Probes `current_database()` and checks if demo users exist when `NODE_ENV === 'production'`. However, it does not check if the database name or project matches an authorized target. |
| **Resend Email Service** | `RESEND_API_KEY` / `EMAIL_FROM` | Single global key in `process.env`. If staging is configured with production Resend credentials, OTPs and recovery links sent from staging will use real quota and may send emails from the production sender. |

---

## 4. Specific Risks Identified

1. **Accidental Migration of Production Database:**
   If a developer runs `npm run migrate` or boots a local server while `.env` points to the production database, schema migrations (`062_student_identity_and_onboarding.sql`) and schema modifications in `runMigrations()` will execute on the live database.
2. **Frontend Staging Pointing to Production Backend:**
   Vercel lacks environment-dependent routing in `vercel.json`. Deploying a staging branch on Vercel will route user requests directly to the production Render backend, modifying real institutional data.
3. **Demo Seed Leakage Risk:**
   While `src/db/seed.ts` contains a guard blocking synthetic `DEMO-` user seeding when `NODE_ENV === 'production'`, if staging runs with `NODE_ENV === 'staging'` or `development` while accidentally pointing to production `DATABASE_URL`, demo students could be inserted into the production database.
4. **Neon Ambiguity (`dormex-staging` project with `production` branch):**
   Neon allows branches like `main`, `production`, `staging`. Without inspecting the Neon dashboard or connection string origin, pointing to Neon could inadvertently modify production or test data.

---

## 5. Recommended Staging Architecture (Strict Isolation)

To establish an **unquestionably isolated staging environment**, the infrastructure must be divided into two independent pipelines:

```mermaid
flowchart TD
    subgraph StagingPipeline["STAGING ISOLATED PIPELINE"]
        V_STAGE["Vercel Staging Deployment\n(e.g. staging.dormex.ac.in or dormex-staging.vercel.app)"]
        R_STAGE["Render Staging Service\n(e.g. dormex-api-staging.onrender.com)\nNODE_ENV: staging\nDORMEX_APP_ENV: staging"]
        DB_STAGE["Neon Staging Branch / DB\n(dormex-staging / staging branch)\nSTAGING_DATABASE_URL"]
        RESEND_STAGE["Resend Staging / Dev API Key\nEMAIL_FROM: DORMEX Staging <onboarding@resend.dev>"]

        V_STAGE -->|Proxies /api/*| R_STAGE
        R_STAGE -->|Connects strictly| DB_STAGE
        R_STAGE -->|Sends test emails| RESEND_STAGE
    end

    subgraph ProdPipeline["PRODUCTION PROTECTED PIPELINE"]
        V_PROD["Vercel Production\n(dormex-sit.vercel.app)"]
        R_PROD["Render Production\n(dormex-api-s4qq.onrender.com)\nNODE_ENV: production\nDORMEX_APP_ENV: production"]
        DB_PROD["Production Database\n(Render Managed Postgres or Neon Prod)\nPROD_DATABASE_URL"]
        RESEND_PROD["Resend Production API Key\nEMAIL_FROM: SIT Hostel Office <noreply@sit.ac.in>"]

        V_PROD -->|Proxies /api/*| R_PROD
        R_PROD -->|Connects strictly| DB_PROD
        R_PROD -->|Sends official emails| RESEND_PROD
    end
```

### Required Configuration & Code Updates:

1. **Decouple `vercel.json` via Dynamic API Rewrites / Environment Base URL:**
   - In frontend [`src/client/context/AuthContext.tsx`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/context/AuthContext.tsx) and [`src/client/api/client.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/client/api/client.ts), support `VITE_API_BASE_URL` instead of relying exclusively on static `vercel.json` hardcoded Render proxying.
   - Vercel Production environment variable: `VITE_API_BASE_URL=https://dormex-api-s4qq.onrender.com`
   - Vercel Staging environment variable: `VITE_API_BASE_URL=https://dormex-api-staging.onrender.com`
2. **Add Strict Database Name / Target Validation in Backend:**
   - Add `EXPECTED_DATABASE_NAME` or `DORMEX_APP_ENV` check in [`src/config/index.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/config/index.ts) and [`src/db/migrate.ts`](file:///C:/Users/admin/OneDrive/Desktop/dormex/src/db/migrate.ts).
   - If `DORMEX_APP_ENV === 'staging'`, verify that database name/host is not the production instance.
   - If `DORMEX_APP_ENV === 'production'`, verify that `DATABASE_URL` matches the registered production host and rejects any URL containing `staging` or `dev`.
3. **Decouple Automatic Migration on Boot:**
   - Introduce `AUTO_MIGRATE=false` flag for production/staging runtime. Schema migrations should only execute via explicit deployment tasks (`npm run migrate`), not on every HTTP web worker cold start.
4. **Resend Isolation:**
   - Staging must use a designated staging API key with recipient restrictions (e.g. testing mailbox only).

---

## 6. Audit Verdict

> **CURRENT STATUS: UNVERIFIED & UNISOLATED.**  
> Staging cannot be safely used for real student testing or migration execution until:
> 1. A separate staging backend service is created on Render.
> 2. The frontend is configured with environment-specific backend base URLs.
> 3. The Neon database endpoint is verified through dashboard ownership (not code inference).
> 4. `AUTO_MIGRATE` and database identity assertion guards are added to prevent cross-environment execution.
