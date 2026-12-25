# DORMEX Staging Migration & Rehearsal Runbook

> [!CAUTION]
> **NEVER** execute this runbook against a production database or reuse production credentials, JWT secrets, cookie secrets, or Resend API keys.

## 1. Isolated Staging Environment Setup

1. **Separate Neon Project**: Create a dedicated Neon PostgreSQL project (e.g., `dormex-staging`) completely isolated from production.
2. **Separate Database Role**: Create a dedicated least-privilege PostgreSQL role for staging (`dormex_staging_app`) with no access to production projects.
3. **Required Staging Environment Variables**:
   - `DORMEX_APP_ENV=staging`
   - `NODE_ENV=production`
   - `DATABASE_URL=<staging-neon-connection-string>`
   - `ISOLATED_PG_TEST_URL=<staging-neon-connection-string>`
   - `EXPECTED_DATABASE_NAME=<staging-db-name>`
   - `EXPECTED_DATABASE_HOST=<staging-db-host>`
   - `JWT_SECRET=<cryptographically-random-64-char-hex>`
   - `COOKIE_SECRET=<cryptographically-random-64-char-hex>`
   - `STAGING_EMAIL_ALLOWLIST=<comma-separated-test-emails>`

## 2. Pre-Migration Identity & Safety Confirmation

Before running any migration, verify the target database identity without printing credentials:

```sql
SELECT current_database(), inet_server_addr(), version();
```

Confirm:
- `current_database()` matches `EXPECTED_DATABASE_NAME`.
- The host matches `EXPECTED_DATABASE_HOST` and is **not** the production endpoint.

## 3. Execute Migrations `001`–`065`

Only after explicit operator confirmation:

1. Run the application migration runner (`reconcileAndRunMigrations`) or `npm run migrate` against the isolated staging database.
2. Verify that `schema_migrations` records all migrations through `065` (`20261201_015_institutional_import_and_email`).
3. Confirm `verifyTableStructure()` passes all `NEWER_MIGRATION_TABLES` and `POST_065_SCHEMA_EXTENSIONS` checks without `SCHEMA_VERIFICATION_FAILED`.

## 4. Real PostgreSQL Concurrency & Integration Verification

Run the real PostgreSQL concurrency test suites against `ISOLATED_PG_TEST_URL`:

```bash
npx vitest run tests/real_postgresql_phase2_concurrency.test.ts tests/staging_postgresql_concurrency.test.ts
```

Verify 100% pass rate with zero skipped tests.

## 5. Backup & Recovery Verification

1. Take a logical backup of the migrated staging database:
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --file=staging_rehearsal.dump
   ```
2. Restore into a fresh temporary database and verify table counts and schema integrity:
   ```bash
   pg_restore --dbname="$RECOVERY_TEST_DATABASE_URL" --no-owner --no-privileges staging_rehearsal.dump
   ```
3. Remove `staging_rehearsal.dump` after verification.
