/**
 * DORMEX Phase 3B.5C.12: Live Staging Hostel Workflows E2E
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
  const { AuthService } = await import('../src/auth/service.js');
  const { generateSecureInitialPassword } = await import('./bootstrap-super-admin.js');

  const outbox: Array<{ to: string; subject: string; text?: string }> = [];
  const emailProvider = {
    name: 'STAGING_E2E_IN_MEMORY',
    async sendEmail(payload: any) {
      outbox.push(payload);
      return { success: true, messageId: `e2e_${Date.now()}`, provider: 'STAGING_E2E_IN_MEMORY' };
    },
  };

  const app = await buildApp(undefined, { emailProvider });
  const db = await getDatabaseService();
  const authService = new AuthService(db);

  try {
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    // 1. Login as activated student usr_1si25cs883
    const stuPassword = generateSecureInitialPassword();
    await db.query(`UPDATE users SET password_hash = $1 WHERE id = 'usr_1si25cs883'`, [authService.hashPassword(stuPassword)]);
    const stuLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '1SI25CS883', password: stuPassword }),
    });
    const stuLoginBody: any = await stuLoginRes.json();
    const stuHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${stuLoginBody.token}` };

    // 2. Complaints: submit & retrieve
    const createComplaintRes = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: stuHeaders,
      body: JSON.stringify({
        category: 'ELECTRICAL',
        title: 'E2E Staging Light Check',
        description: 'Synthetic E2E complaint for staging verification',
      }),
    });
    const listComplaintsRes = await fetch(`${baseUrl}/api/complaints`, { headers: stuHeaders });

    // 3. Notifications: retrieve & mark-read
    const notifsRes = await fetch(`${baseUrl}/api/notifications`, { headers: stuHeaders });
    const markReadRes = await fetch(`${baseUrl}/api/notifications/mark-read`, {
      method: 'POST',
      headers: stuHeaders,
      body: JSON.stringify({}),
    });

    // 4. Mess Menu: retrieve
    const messMenusRes = await fetch(`${baseUrl}/api/mess/menus`, { headers: stuHeaders });

    // 5. DB Integrity
    const orphanCount = (await db.query(`
      SELECT count(*)::int AS cnt
      FROM student_profiles sp
      LEFT JOIN colleges c ON sp.college_ref_id = c.id
      WHERE sp.college_ref_id IS NOT NULL AND c.id IS NULL
    `)).rows[0].cnt;
    const migCount = (await db.query('SELECT count(*)::int AS cnt FROM schema_migrations')).rows[0].cnt;

    console.log(JSON.stringify({
      studentLoginStatus: stuLoginRes.status,
      complaints: {
        createStatus: createComplaintRes.status,
        listStatus: listComplaintsRes.status,
      },
      notifications: {
        listStatus: notifsRes.status,
        markReadStatus: markReadRes.status,
      },
      messMenusStatus: messMenusRes.status,
      dbIntegrity: { orphanCount, migrationCount: migCount },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('WORKFLOWS E2E FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
