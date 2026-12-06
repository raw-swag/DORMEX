/**
 * DORMEX Phase 3B.4: Execute Staging Migrations (neondb_owner, direct)
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load .env.staging.local into process.env BEFORE importing src/db/index.js
const envPath = path.resolve(process.cwd(), '.env.staging.local');
const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

if (!parsedEnv.STAGING_MIGRATION_DATABASE_URL) {
  throw new Error('Missing STAGING_MIGRATION_DATABASE_URL in .env.staging.local');
}

process.env.DORMEX_APP_ENV = 'staging';
process.env.NODE_ENV = 'production';
process.env.EXPECTED_DATABASE_NAME = parsedEnv.EXPECTED_DATABASE_NAME || 'dormex_staging';
process.env.EXPECTED_DATABASE_HOST = parsedEnv.EXPECTED_DATABASE_HOST || '';
process.env.PG_CONNECTION_TIMEOUT_MS = '30000';
process.env.DATABASE_URL = parsedEnv.STAGING_MIGRATION_DATABASE_URL;

async function main() {
  const { PostgresDatabaseService } = await import('../src/db/index.js');
  const { reconcileAndRunMigrations } = await import('../src/db/migrate.js');

  const db = new PostgresDatabaseService(parsedEnv.STAGING_MIGRATION_DATABASE_URL);
  try {
    const idRes = await db.query('SELECT current_database() AS db, current_user AS usr');
    if (idRes.rows[0].db !== 'dormex_staging' || idRes.rows[0].usr !== 'neondb_owner') {
      throw new Error(`Unexpected identity: db=${idRes.rows[0].db}, usr=${idRes.rows[0].usr}`);
    }

    const result = await reconcileAndRunMigrations(db, false);

    // Ensure runtime role has CRUD on all newly created tables and sequences, without DDL
    await db.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO dormex_staging_runtime_v2');
    await db.query('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dormex_staging_runtime_v2');

    const tablesRes = await db.query(`
      SELECT count(*)::int AS cnt
      FROM pg_tables
      WHERE schemaname = 'public'
    `);
    const migRes = await db.query(`
      SELECT id, name
      FROM schema_migrations
      ORDER BY applied_at ASC, id ASC
    `);

    console.log(JSON.stringify({
      status: 'MIGRATIONS_APPLIED',
      applied: result.applied,
      alreadyApplied: result.alreadyApplied,
      tableCount: tablesRes.rows[0].cnt,
      migrationCount: migRes.rows.length,
    }, null, 2));
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('MIGRATION FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
