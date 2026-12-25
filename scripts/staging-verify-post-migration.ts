/**
 * DORMEX Phase 3B.4A: Post-Migration FK, Orphan & Runtime Privilege Verification
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.staging.local');
  const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

  const migrationClient = new Client({
    connectionString: parsedEnv.STAGING_MIGRATION_DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 25000,
  });

  const runtimeClient = new Client({
    connectionString: parsedEnv.STAGING_RUNTIME_DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 25000,
  });

  try {
    await migrationClient.connect();
    const fkRes = await migrationClient.query(`
      SELECT
        c.conname,
        c.convalidated,
        c.confupdtype,
        c.confdeltype,
        src.relname AS source_table,
        a_src.attname AS source_column,
        tgt.relname AS target_table,
        a_tgt.attname AS target_column
      FROM pg_constraint c
      JOIN pg_class src ON c.conrelid = src.oid
      JOIN pg_attribute a_src ON a_src.attrelid = src.oid AND a_src.attnum = ANY(c.conkey)
      JOIN pg_class tgt ON c.confrelid = tgt.oid
      JOIN pg_attribute a_tgt ON a_tgt.attrelid = tgt.oid AND a_tgt.attnum = ANY(c.confkey)
      WHERE c.contype = 'f'
        AND src.relname = 'student_profiles'
        AND a_src.attname = 'college_ref_id'
    `);

    const orphanRes = await migrationClient.query(`
      SELECT count(*)::int AS orphan_count
      FROM student_profiles sp
      LEFT JOIN colleges c ON sp.college_ref_id = c.id
      WHERE sp.college_ref_id IS NOT NULL AND c.id IS NULL
    `);

    await runtimeClient.connect();
    const crudRes = await runtimeClient.query(`
      SELECT
        has_table_privilege(current_user, 'student_profiles', 'SELECT') AS can_select,
        has_table_privilege(current_user, 'student_profiles', 'INSERT') AS can_insert,
        has_table_privilege(current_user, 'student_profiles', 'UPDATE') AS can_update,
        has_table_privilege(current_user, 'student_profiles', 'DELETE') AS can_delete
    `);

    let ddlBlocked = false;
    try {
      await runtimeClient.query('CREATE TABLE _runtime_ddl_test (id int)');
    } catch {
      ddlBlocked = true;
    }

    console.log(JSON.stringify({
      foreignKey: fkRes.rows[0] || null,
      orphanCount: orphanRes.rows[0].orphan_count,
      runtimeCrud: crudRes.rows[0],
      runtimeDdlBlocked: ddlBlocked,
    }, null, 2));
  } finally {
    await migrationClient.end().catch(() => {});
    await runtimeClient.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
