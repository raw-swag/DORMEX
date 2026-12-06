/**
 * DORMEX Phase 3B.4B: Final Staging Integrity Audit
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.staging.local');
  const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

  const migClient = new Client({
    connectionString: parsedEnv.STAGING_MIGRATION_DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 25000,
  });

  const rtClient = new Client({
    connectionString: parsedEnv.STAGING_RUNTIME_DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 25000,
  });

  try {
    await migClient.connect();

    // 1. Isolation & Identity
    const migId = (await migClient.query('SELECT current_database() AS db, current_user AS usr')).rows[0];

    // 2. Schema Inventory
    const tableCount = (await migClient.query(`SELECT count(*)::int AS cnt FROM pg_tables WHERE schemaname = 'public'`)).rows[0].cnt;
    const indexCount = (await migClient.query(`SELECT count(*)::int AS cnt FROM pg_indexes WHERE schemaname = 'public'`)).rows[0].cnt;
    const fkCount = (await migClient.query(`
      SELECT count(*)::int AS cnt
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = 'public' AND c.contype = 'f'
    `)).rows[0].cnt;
    const enumCount = (await migClient.query(`
      SELECT count(*)::int AS cnt
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typtype = 'e'
    `)).rows[0].cnt;
    const migRows = (await migClient.query(`SELECT id, name FROM schema_migrations ORDER BY applied_at ASC, id ASC`)).rows;

    // 3. Integrity: check for unvalidated constraints
    const unvalidatedConstraints = (await migClient.query(`
      SELECT conname
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = 'public' AND NOT c.convalidated
    `)).rows;

    // 4. Runtime CRUD Smoke Test (inside ROLLBACK transaction) + DDL block checks
    await rtClient.connect();
    const rtId = (await rtClient.query('SELECT current_database() AS db, current_user AS usr')).rows[0];

    await rtClient.query('BEGIN');
    const selectRes = await rtClient.query('SELECT count(*)::int AS cnt FROM colleges');
    await rtClient.query(`
      INSERT INTO colleges (id, code, name, city, state, is_active)
      VALUES ('col_smoke_test', 'SMK', 'Smoke Test College', 'Tumakuru', 'Karnataka', TRUE)
    `);
    const updateRes = await rtClient.query(`
      UPDATE colleges SET name = 'Smoke Test College Updated' WHERE id = 'col_smoke_test'
    `);
    const deleteRes = await rtClient.query(`
      DELETE FROM colleges WHERE id = 'col_smoke_test'
    `);
    await rtClient.query('ROLLBACK');

    const ddlResults: Record<string, boolean> = {};
    for (const [label, sql] of [
      ['createBlocked', 'CREATE TABLE _smoke_ddl (id int)'],
      ['alterBlocked', 'ALTER TABLE colleges ADD COLUMN _smoke_col text'],
      ['dropBlocked', 'DROP TABLE IF EXISTS colleges'],
    ] as const) {
      try {
        await rtClient.query(sql);
        ddlResults[label] = false;
      } catch {
        ddlResults[label] = true;
      }
    }

    console.log(JSON.stringify({
      isolation: { migration: migId, runtime: rtId },
      schema: {
        tableCount,
        indexCount,
        fkCount,
        enumCount,
        migrationCount: migRows.length,
        unvalidatedConstraints,
      },
      runtimeSmokeTest: {
        selectCollegesCount: selectRes.rows[0].cnt,
        insertSucceeded: true,
        updateRowCount: updateRes.rowCount,
        deleteRowCount: deleteRes.rowCount,
        rolledBack: true,
        ddlResults,
      },
    }, null, 2));
  } finally {
    await migClient.end().catch(() => {});
    await rtClient.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('FINAL AUDIT FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
