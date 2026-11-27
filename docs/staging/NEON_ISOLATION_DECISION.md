# DORMEX — NEON FREE DATABASE ISOLATION & RESOURCE LIMITS
## Verified Official Provider Figures, Multi-Project Availability & Access Separation

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — Database Infrastructure Fact-Check  
**Hosting Model:** Neon Free Plan ($0/Month)  
**Version:** 1.2.0 (Phase 3.5 Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Verified Official Neon Free Tier Specifications

The following figures reflect official Neon documentation for the Free Plan:

| Resource Metric | Verified Official Neon Free Allowance | Operational Impact for DORMEX Staging | Evidence Classification |
|---|---|---|---|
| **Max Projects** | **Up to 100 projects** per account | Allows creating a dedicated `dormex-staging-db` project completely separate from production without cost. | **Verified official provider fact** |
| **Storage per Project** | **1 GB PostgreSQL storage** per project | Adequate for testing base schema and synthetic student cohorts. | **Verified official provider fact** |
| **Account-Wide Storage Cap** | **20 GB total storage across all projects** | Having up to 100 projects does **not** grant 100 GB of storage. Total combined account storage across all projects cannot exceed 20 GB. | **Verified official provider fact** |
| **DORMEX Database Footprint** | **Estimated ~15 MB** (Base schema + 50 synthetic test students) | Well within the 1 GB per-project and 20 GB account limits, but remains an estimate until measured. | **Untested assumption** (Requires post-migration measurement) |
| **Compute Allowance** | **100 Compute Unit hours (CU-hours)** per project per month | 100 CU-hours permits ~3.3 hours of continuous testing daily. When idle, compute scales to zero. | **Verified official provider fact** |
| **Branches per Project** | **Up to 10 branches** per project | Instant copy-on-write branching available for schema experimentation within the staging project. | **Verified official provider fact** |
| **Instant Restore Window** | **6-hour instant restore window** | Recovery history is **strictly 6 hours** (not 24 hours). State can be rewound to any second within the past 6 hours. | **Verified official provider fact** |
| **Compute Auto-Suspend** | Suspends after **5 minutes** of inactivity | When idle for 5 minutes, compute scales to zero. First query wakes compute in ~2–4 seconds. | **Verified official provider fact** |
| **Recurring Cost** | **$0.00 / month** | Zero recurring fee. No credit card required. | **Verified official provider fact** |

---

## 2. Access Separation: Project-Specific Credentials vs. Organization Access

To maintain strict isolation, DORMEX distinguishes between database credentials and platform administrative access:

### 2.1 Project-Specific Database Credentials (Network Perimeter)
- The dedicated staging project receives its own unique connection string, endpoint hostname (e.g. `ep-[STAGING_ID]-pooler.ap-southeast-1.aws.neon.tech`), database name (`dormex_staging`), and role credentials (`dormex_staging_user`).
- **Isolation Truth:** Database credentials granted to the staging backend cannot physically connect to or authenticate against the production Neon database.
- *Classification: **Proposed architecture***

### 2.2 Organization-Level Administrative Access (IAM Perimeter)
- Neon API keys, CLI tokens, and web console logins operate at the Neon account/organization level.
- **Security Control:** Organization-level management tokens must **never** be injected into staging runtime environment variables. Only project-specific database connection URIs (`DATABASE_URL`) are supplied to the Render staging service.
- *Classification: **Verified repository configuration***

---

## 3. Disaster Recovery & Manual Backup Procedures

Because the automated point-in-time recovery window is **strictly 6 hours**, the operational protocol enforces:

### 3.1 Documented Manual Operator Procedure (pg_dump)
- **Status:** **Documented manual operator procedure** (NOT an implemented or tested automated process).
- An operator must manually execute `pg_dump` before applying migrations or running pilot rehearsals:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file="backups/staging_snapshot_$(date +%Y%m%d_%H%M%S).dump"
  ```
- **Backup Destination & Security:** Dumps must be stored on an encrypted, access-controlled local drive or secure institutional storage. Unencrypted database dumps containing student data must never be committed to git.
- **Restoration Verification Drill:** The operator must verify cold restore viability with `pg_restore --clean` on an isolated test database.
