# DORMEX — STAGING DEPLOYMENT PLAN
## Controlled Staging Deployment & Rehearsal Runbook

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — Institutional Operations & Engineering  
**Version:** 1.1.0 (Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Hosting Architecture & Infrastructure Topology

DORMEX utilizes a three-tier topology across Vercel, Render, and Neon Managed PostgreSQL.

```
                              +---------------------------------------------+
                              |         Authorized Staging Tester           |
                              +---------------------------------------------+
                                                     |
                                                     | HTTPS (Encrypted TLS)
                                                     v
+-------------------------------------------------------------------------------------------------------------------+
| Vercel Frontend (Preview Deployment / Custom Domain)                                                              |
|                                                                                                                   |
|  - Production Domain: https://dormex.vercel.app (VERIFIED)                                                        |
|  - Staging Environment: Proposed unprovisioned domain e.g. https://dormex-staging.vercel.app (NOT VERIFIED)        |
|  - Framework: Vite + React SPA                                                                                    |
|  - Proxied Paths (vercel.json): /api/* -> Backend, /health -> Backend, /readyz -> Backend                          |
|  - Cookie Handling: HttpOnly credentials: 'same-origin'                                                           |
|  - Active Headers: nosniff, DENY framing, Content-Security-Policy (CSP)                                            |
+-------------------------------------------------------------------------------------------------------------------+
                                                     |
                                                     | HTTPS /api/*
                                                     v
+-------------------------------------------------------------------------------------------------------------------+
| Render Backend Web Service                                                                                        |
|                                                                                                                   |
|  - Active Production Service: https://dormex-api-s4qq.onrender.com (VERIFIED in vercel.json)                       |
|  - Staging Web Service: Proposed unprovisioned instance e.g. dormex-api-staging.onrender.com (NOT VERIFIED)        |
|  - Engine: Node.js 22 LTS (Fastify Enterprise)                                                                    |
|  - Host Binding: 0.0.0.0 via process.env.HOST                                                                      |
|  - Probes: GET /health (Liveness, process only), GET /readyz (Readiness, SELECT 1)                                  |
|  - Graceful Shutdown: SIGTERM/SIGINT with active transaction drain                                                |
+-------------------------------------------------------------------------------------------------------------------+
                                                     |
                                                     | Verified TLS (rejectUnauthorized: true)
                                                     v
+-------------------------------------------------------------------------------------------------------------------+
| Neon PostgreSQL (Managed Cloud Database)                                                                          |
|                                                                                                                   |
|  - Neon Project Endpoint: ep-restless-dream-b3frepsh-pooler.c-4.ap-southeast-1.aws.neon.tech (VERIFIED)             |
|  - Active Database: neondb (Single shared database currently configured in local/staging environment)             |
|  - Staging Database 'dormex_staging': Proposed unprovisioned database (NOT VERIFIED)                             |
|  - Advisory Locking: bigint lock 4922243409568615753 serializing all schema updates                               |
+-------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Infrastructure Status Audit

Authoritative classification of discovered hosting and infrastructure assets:

| Component | Repository & Provider Evidence | Current Status | Classification |
|---|---|---|---|
| **Vercel Production Frontend** | Configured in `vercel.json` rewrites and deployment guides (`https://dormex.vercel.app`). | Active production frontend service. | **VERIFIED** |
| **Vercel Staging Frontend** | Proposed domain `https://dormex-staging.vercel.app`. No standalone staging project currently linked in git. | Preview deployments supported on branches; dedicated staging project is unprovisioned. | **NOT VERIFIED** |
| **Render Production Backend** | Active target in `vercel.json`: `https://dormex-api-s4qq.onrender.com`. Health & readiness endpoints implemented. | Active live backend service on Render Singapore. | **VERIFIED** |
| **Render Staging Backend** | Proposed service `dormex-api-staging.onrender.com`. No infrastructure-as-code file provisioned. | Unprovisioned. Dedicated Render Web Service must be created. | **NOT VERIFIED** |
| **Neon Managed PostgreSQL** | Endpoint `ep-restless-dream-b3frepsh-pooler.c-4.ap-southeast-1.aws.neon.tech` in AWS Singapore. | Live Neon project confirmed. Active default database is `neondb`. | **VERIFIED** |
| **Neon Staging DB (`dormex_staging`)** | Documented in deployment runbooks, but no evidence of an existing separate `dormex_staging` database. | Unprovisioned. Must be created in Neon console before migration. | **NOT VERIFIED** |
| **Email Service Adapter** | Integrated in `src/auth/emailService.ts` (`ResendEmailProvider`, `TestEmailProvider`). | Code and tests verified. Resend API key and DNS verification remain unconfigured. | **PARTIALLY VERIFIED** |
| **SIT DNS Verification (SPF/DKIM)** | Documented in checklist. No DNS records yet verified on `sit.ac.in`. | Authoritative DNS evidence unavailable. | **NOT VERIFIED** |

---

## 3. Staging Configuration Specification

These environment variables must be configured in the dedicated staging backend service once provisioned (do not commit to version control):

```env
# 1. Server Environment
NODE_ENV=staging
HOST=0.0.0.0
PORT=10000

# 2. Database Connection (STAGING ONLY — strictly isolated database name 'dormex_staging')
# To be populated after creating 'dormex_staging' in Neon console:
DATABASE_URL=postgresql://[user]:[password]@ep-restless-dream-b3frepsh-pooler.c-4.ap-southeast-1.aws.neon.tech/dormex_staging?sslmode=require&channel_binding=require
PG_SSL=true
PG_SSL_REJECT_UNAUTHORIZED=true
PG_MAX_CONNECTIONS=20
PG_IDLE_TIMEOUT_MS=30000
PG_CONNECTION_TIMEOUT_MS=5000

# 3. Security & Cryptographic Signing (Generate via: openssl rand -base64 32)
JWT_SECRET=staging_super_secure_jwt_secret_minimum_32_characters_long_sit_2026
COOKIE_SECRET=staging_super_secure_cookie_secret_minimum_32_characters_long_sit_2026

# 4. CORS Origins (Frontend Staging Origin)
CORS_ALLOWED_ORIGINS=https://dormex-staging.vercel.app

# 5. Authentication V2 & Email Delivery Configuration
RESEND_API_KEY=re_staging_test_key_to_be_configured
EMAIL_FROM=DORMEX SIT Staging <auth@dormex.sit.ac.in>
DORMEX_MANDATORY_TOTP_OFFICE=false

# 6. Pilot Isolation Guards
SEED_DEMO_DATA=false
```

---

## 4. Migration Execution & Pre-Flight Runbook

### Pre-Flight Safety Checks
1. Assert that `DATABASE_URL` targets `dormex_staging` (never `dormex` or `neondb` production data).
2. Verify connectivity using `/readyz` probe.
3. Take a physical logical backup before initiating migration:
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --file="backups/pre_migration_059_staging_$(date +%Y%m%d_%H%M%S).dump"
   ```

### Execution Steps
```bash
# 1. Export staging database URL
export DATABASE_URL="postgresql://.../dormex_staging?sslmode=require"
export NODE_ENV="staging"

# 2. Run idempotent migration runner (with PostgreSQL advisory lock)
npx tsx src/db/migrate.ts
```

### Post-Migration Verification Queries
Run in `psql`:
```sql
SELECT id, name, applied_at FROM schema_migrations WHERE id = '20261126_011_auth_v2_email_otp';
SELECT count(*) FROM email_otps;
SELECT count(*) FROM mfa_recovery_grants;
```

---

## 5. Controlled Rehearsal & Sign-Off Workflow

1. Obtain approval and provision `dormex_staging` database in Neon.
2. Execute Migration 059 on `dormex_staging`.
3. Seed the 50 synthetic test students (`1SI25TS001` through `1SI25TS050`).
4. Conduct the 10-step authentication acceptance tests with authorized test mailboxes.
5. Run the 50-student synthetic allocation cycle rehearsal using verified engine parameters (1 active turn per pool, 120s turn duration, 20 admitted capacity).
6. Review immutable audit logs in `audit_logs` and `governance_action_events`.
7. Present report to Chief Warden for staging sign-off.
