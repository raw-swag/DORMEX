# DORMEX — STAGING ROLLBACK & DISASTER RECOVERY PLAN

**Institution:** Siddaganga Institute of Technology (SIT), Tumakuru  
**Document Classification:** Confidential — System Recovery & Emergency Protocols  
**Version:** 1.1.0 (Audited & Reconciled)  
**Date:** 2026-11-27  

---

## 1. Rollback Scenarios & Triggers

A rollback of staging components must be triggered immediately if any of the following events occur:

| Failure Mode | Trigger Threshold | Rollback Action |
|---|---|---|
| **Migration Failure** | DDL error during Migration 059 execution or verification failure in `src/db/migrate.ts`. | Execute SQL rollback script `059_auth_v2_email_otp.down.sql` or restore pre-migration logical backup. |
| **Backend Crashes / Crash Loops** | Render Web Service fails `/readyz` or `/health` probes; exit code > 0. | Revert Render deployment to previous stable Git SHA (`2c45607`). |
| **Data Inconsistency / Corruption** | Duplicate seats allocated or foreign key violation during synthetic pilot. | Restore physical PostgreSQL backup snapshot taken immediately prior to rehearsal. |
| **Email Service Outage / Quota Lockout** | Resend API returns 429/500 errors preventing OTP dispatch across staging tests. | Fall back to configured SIT SMTP Relay or revert to `TestEmailProvider` in staging config. |

---

## 2. Migration 059 Reversible Rollback Runbook

Migration 059 adds two additive tables (`email_otps` and `mfa_recovery_grants`) and composite indexes. It does not alter existing tables or delete columns.

### 2.1 Automated Rollback Script
Execute the rollback script directly against the isolated staging PostgreSQL database:

```bash
# Verify connection points strictly to staging
echo "Targeting Staging Database for Rollback: $DATABASE_URL"

# Execute rollback script
psql "$DATABASE_URL" -f src/db/migrations/059_auth_v2_email_otp.down.sql
```

### 2.2 Content of Rollback Script
```sql
-- DORMEX Migration 059 Rollback
DROP TABLE IF EXISTS mfa_recovery_grants CASCADE;
DROP TABLE IF EXISTS email_otps CASCADE;
```

### 2.3 Ledger Synchronization
After dropping the tables, update the schema ledger so future migration runs recognize the rollback:
```sql
DELETE FROM schema_migrations WHERE id = '20261126_011_auth_v2_email_otp';
```

---

## 3. Physical Database Backup & Restore Procedure

### 3.1 Pre-Migration Logical Dump
Before running any migration or pilot seed in staging:
```bash
pg_dump "$DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="staging_backup_pre_migration_059.dump"
```

### 3.2 Full Restoration Procedure (Cold Recovery)
If database state becomes corrupted during test execution:
1. Terminate all active backend pool connections:
   ```sql
   SELECT pg_terminate_backend(pid) 
   FROM pg_stat_activity 
   WHERE datname = 'dormex_staging' AND pid <> pg_backend_pid();
   ```
2. Restore database from snapshot:
   ```bash
   pg_restore \
     --clean \
     --if-exists \
     --no-owner \
     --dbname="$DATABASE_URL" \
     "staging_backup_pre_migration_059.dump"
   ```
3. Verify database health:
   ```bash
   curl -s "https://dormex-api-staging.onrender.com/readyz" | grep "READY"
   ```

---

## 4. Emergency Contacts & Escalation Chain

In case of critical failures during staging verification:
- **Lead Security Engineer:** Autonomous Agent / Antigravity Team
- **College IT Infrastructure:** Department of Information Science & Technology, SIT Tumakuru
- **Hostel Administration:** Chief Warden / Warden BVB Block
