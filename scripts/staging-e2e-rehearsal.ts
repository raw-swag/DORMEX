/**
 * DORMEX Phase 3B.5: Controlled Staging Application & E2E Rehearsal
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
  const app = await buildApp();

  try {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const baseUrl = address;

    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    const healthBody = await healthRes.json().catch(() => ({}));

    // 2. Runtime DB identity check via application runtime pool
    const { getDatabaseService } = await import('../src/db/index.js');
    const db = await getDatabaseService();
    const dbId = (await db.query('SELECT current_database() AS db, current_user AS usr, version() AS ver')).rows[0];

    // 2. Security: unauthenticated access
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/students`);
    const unauthProfile = await fetch(`${baseUrl}/api/student/profile`);

    // 3. Security: invalid JWT
    const badJwt = await fetch(`${baseUrl}/api/student/profile`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });

    // 4. Security: input validation on login
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    console.log(JSON.stringify({
      startup: {
        listening: true,
        appEnv: process.env.DORMEX_APP_ENV,
        nodeEnv: process.env.NODE_ENV,
      },
      health: {
        status: healthRes.status,
        body: healthBody,
      },
      runtimeDbIdentity: dbId,
      security: {
        unauthAdminStatus: unauthAdmin.status,
        unauthProfileStatus: unauthProfile.status,
        badJwtStatus: badJwt.status,
        badLoginValidationStatus: badLogin.status,
      },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('E2E REHEARSAL FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
