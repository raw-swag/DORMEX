/**
 * DORMEX Phase 3B.4: Staging Migration & Schema Audit (Read-Only)
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { MIGRATION_MANIFESTS } from '../src/db/migrate.js';

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.staging.local');
  const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
  const migrationUrl = parsedEnv.STAGING_MIGRATION_DATABASE_URL;
  if (!migrationUrl) throw new Error('Missing STAGING_MIGRATION_DATABASE_URL');

  const client = new Client({
    connectionString: migrationUrl,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 25000,
  });

  try {
    await client.connect();
    const tablesRes = await client.query(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename
    `);
    const existingTables = tablesRes.rows.map((r) => r.tablename);

    let appliedMigrations: { id: string; name: string; applied_at: string }[] = [];
    if (existingTables.includes('schema_migrations')) {
      const migRes = await client.query(`
        SELECT id, name, applied_at
        FROM schema_migrations
        ORDER BY applied_at ASC, id ASC
      `);
      appliedMigrations = migRes.rows;
    }

    const expectedManifestIds = MIGRATION_MANIFESTS.map((m) => m.id);
    const appliedIds = new Set(appliedMigrations.map((m) => m.id));
    const pendingManifestIds = expectedManifestIds.filter((id) => !appliedIds.has(id));

    console.log(JSON.stringify({
      database: 'dormex_staging',
      existingTableCount: existingTables.length,
      existingTables,
      appliedMigrationCount: appliedMigrations.length,
      appliedMigrations,
      expectedManifestCount: expectedManifestIds.length,
      pendingManifestIds,
    }, null, 2));
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('AUDIT FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
