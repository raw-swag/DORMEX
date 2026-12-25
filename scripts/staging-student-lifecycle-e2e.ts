/**
 * DORMEX Phase 3B.5C.9: Student Activation, Auth & Hostel Workflow Execution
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

    // 1. Authenticate existing HOSTEL_OFFICE (usr_e2e_office_4a90f9)
    const officePassword = generateSecureInitialPassword();
    const officeRow = (await db.query(`SELECT id, email FROM users WHERE id = 'usr_e2e_office_4a90f9'`)).rows[0];
    if (!officeRow) throw new Error('HOSTEL_OFFICE usr_e2e_office_4a90f9 not found');
    await db.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [authService.hashPassword(officePassword), officeRow.id]);

    const offLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: officeRow.email, password: officePassword }),
    });
    const offLoginBody: any = await offLoginRes.json();
    const offOtp = outbox[outbox.length - 1]?.text?.match(/\b(\d{6})\b/)?.[1] || '';
    const offMfaRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeToken: offLoginBody.challengeToken, code: offOtp }),
    });
    const offMfaBody: any = await offMfaRes.json();
    const officeHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${offMfaBody.token}` };

    // 2. Issue activation voucher for 1SI25CS883 and activate account
    const voucherRes = await fetch(`${baseUrl}/api/auth/issue-activation-voucher`, {
      method: 'POST',
      headers: officeHeaders,
      body: JSON.stringify({ identifier: '1SI25CS883' }),
    });
    const voucherBody: any = await voucherRes.json();

    const studentPassword = generateSecureInitialPassword();
    const voucherToken = voucherBody.activationToken || voucherBody.token || voucherBody.voucher;
    const activateRes = await fetch(`${baseUrl}/api/auth/activate-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: voucherToken, initialPassword: studentPassword }),
    });
    const reusedActivateRes = await fetch(`${baseUrl}/api/auth/activate-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: voucherToken, initialPassword: studentPassword }),
    });

    // 3. Student login
    const stuLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '1SI25CS883', password: studentPassword }),
    });
    const stuLoginBody: any = await stuLoginRes.json();
    let stuToken = stuLoginBody.token || '';
    if (stuLoginBody.mfaRequired) {
      const stuOtp = outbox[outbox.length - 1]?.text?.match(/\b(\d{6})\b/)?.[1] || '';
      const stuMfaRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken: stuLoginBody.challengeToken, code: stuOtp }),
      });
      const stuMfaBody: any = await stuMfaRes.json();
      stuToken = stuMfaBody.token || '';
    }

    const stuHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${stuToken}` };

    // 4. Student protected endpoints & RBAC
    const stuMeRes = await fetch(`${baseUrl}/api/auth/me`, { headers: stuHeaders });
    const stuProfileRes = await fetch(`${baseUrl}/api/students/usr_1si25cs883`, { headers: stuHeaders });
    const stuAdminBlockedRes = await fetch(`${baseUrl}/api/admin/overview`, { headers: stuHeaders });
    const stuNotifsRes = await fetch(`${baseUrl}/api/notifications`, { headers: stuHeaders });
    const stuMessRes = await fetch(`${baseUrl}/api/mess/menus`, { headers: stuHeaders });

    // 5. DB Integrity
    const orphanCount = (await db.query(`
      SELECT count(*)::int AS cnt
      FROM student_profiles sp
      LEFT JOIN colleges c ON sp.college_ref_id = c.id
      WHERE sp.college_ref_id IS NOT NULL AND c.id IS NULL
    `)).rows[0].cnt;
    const migCount = (await db.query('SELECT count(*)::int AS cnt FROM schema_migrations')).rows[0].cnt;

    console.log(JSON.stringify({
      officeMfaStatus: offMfaRes.status,
      voucherStatus: voucherRes.status,
      activateStatus: activateRes.status,
      activateBody: await activateRes.json().catch(() => ({})),
      reusedActivateStatus: reusedActivateRes.status,
      studentLoginStatus: stuLoginRes.status,
      studentMfaRequired: !!stuLoginBody.mfaRequired,
      studentAccess: {
        me: stuMeRes.status,
        ownProfile: stuProfileRes.status,
        adminOverviewBlocked: stuAdminBlockedRes.status,
        notifications: stuNotifsRes.status,
        messMenus: stuMessRes.status,
      },
      dbIntegrity: { orphanCount, migrationCount: migCount },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('STUDENT LIFECYCLE E2E FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
