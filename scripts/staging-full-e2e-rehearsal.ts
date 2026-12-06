/**
 * DORMEX Phase 3B.5C: Live Staging Functional E2E Rehearsal
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const envPath = path.resolve(process.cwd(), '.env.staging.local');
const parsedEnv = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

process.env.DORMEX_APP_ENV = 'staging';
process.env.NODE_ENV = 'production';
process.env.EXPECTED_DATABASE_NAME = parsedEnv.EXPECTED_DATABASE_NAME || 'dormex_staging';
process.env.EXPECTED_DATABASE_HOST = parsedEnv.EXPECTED_DATABASE_HOST || '';
process.env.DATABASE_URL = parsedEnv.STAGING_RUNTIME_DATABASE_URL || '';
process.env.JWT_SECRET = parsedEnv.JWT_SECRET || '';
process.env.COOKIE_SECRET = parsedEnv.COOKIE_SECRET || '';
process.env.STAGING_EMAIL_ALLOWLIST = parsedEnv.STAGING_EMAIL_ALLOWLIST || '';
process.env.PG_CONNECTION_TIMEOUT_MS = '30000';

async function main() {
  const { buildApp } = await import('../src/app.js');
  const { getDatabaseService } = await import('../src/db/index.js');

  const app = await buildApp();
  const db = await getDatabaseService();

  try {
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    const dbId = (await db.query('SELECT current_database() AS db, current_user AS usr')).rows[0];
    const healthRes = await fetch(`${baseUrl}/health`);
    const readyzRes = await fetch(`${baseUrl}/readyz`);

    const unauthMe = await fetch(`${baseUrl}/api/auth/me`);
    const unauthStudents = await fetch(`${baseUrl}/api/students`);
    const unauthNotifs = await fetch(`${baseUrl}/api/notifications`);
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    const buildingsRes = await fetch(`${baseUrl}/api/buildings`);
    const cyclesRes = await fetch(`${baseUrl}/api/allocation-cycles`);
    const messRes = await fetch(`${baseUrl}/api/mess/menu/active`);

    const migCount = (await db.query('SELECT count(*)::int AS cnt FROM schema_migrations')).rows[0].cnt;
    const orphanCount = (await db.query(`
      SELECT count(*)::int AS cnt
      FROM student_profiles sp
      LEFT JOIN colleges c ON sp.college_ref_id = c.id
      WHERE sp.college_ref_id IS NOT NULL AND c.id IS NULL
    `)).rows[0].cnt;

    let ddlBlocked = false;
    try {
      await db.query('CREATE TABLE _e2e_ddl_probe (id int)');
    } catch {
      ddlBlocked = true;
    }

    console.log(JSON.stringify({
      runtimeIdentity: dbId,
      healthStatus: healthRes.status,
      readyzStatus: readyzRes.status,
      security: {
        unauthMe: unauthMe.status,
        unauthStudents: unauthStudents.status,
        unauthNotifs: unauthNotifs.status,
        badLogin: badLogin.status,
      },
      publicReads: {
        buildings: buildingsRes.status,
        allocationCycles: cyclesRes.status,
        activeMessMenu: messRes.status,
      },
      dbIntegrity: {
        migrationCount: migCount,
        orphanCount,
        ddlBlocked,
      },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('STAGING E2E FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
