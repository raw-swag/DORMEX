/**
 * DORMEX Phase 3B.5C.1: Authenticated Staging E2E Rehearsal
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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
  const { generateSecureInitialPassword } = await import('./bootstrap-super-admin.js');

  const outbox: Array<{ to: string; subject: string; text?: string; html?: string }> = [];
  const emailProvider = {
    name: 'STAGING_E2E_IN_MEMORY',
    async sendEmail(payload: any) {
      outbox.push(payload);
      return { success: true, messageId: `e2e_${Date.now()}`, provider: 'STAGING_E2E_IN_MEMORY' };
    },
  };
  const app = await buildApp(undefined, { emailProvider });
  const db = await getDatabaseService();

  try {
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    // 1. Reuse the provisioned E2E staging admin (usr_admin_1796228533169_a9dca729)
    const { AuthService } = await import('../src/auth/service.js');
    const authService = new AuthService(db);
    const adminPassword = generateSecureInitialPassword();
    const adminRow = (await db.query(
      `SELECT id, email FROM users WHERE id = 'usr_admin_1796228533169_a9dca729'`
    )).rows[0];
    if (!adminRow) {
      throw new Error('Provisioned E2E admin usr_admin_1796228533169_a9dca729 not found');
    }
    const adminEmail = adminRow.email;
    await db.query(
      `UPDATE users SET password_hash = $1 WHERE id = $2`,
      [authService.hashPassword(adminPassword), adminRow.id]
    );

    // 2. Admin login (using 'identifier' per /api/auth/login contract)
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: adminEmail, password: adminPassword }),
    });
    const adminLoginBody: any = await adminLoginRes.json().catch(() => ({}));

    // 2b. Complete MFA OTP verification via /api/auth/mfa/verify
    const challengeToken = adminLoginBody.challengeToken || adminLoginBody.mfaChallengeToken;
    const lastEmail = outbox[outbox.length - 1];
    const otpMatch = lastEmail?.text?.match(/\b(\d{6})\b/);
    const otpCode = otpMatch ? otpMatch[1] : '';

    // Test incorrect OTP first
    const badOtpRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeToken, code: '000000' }),
    });

    // Test valid OTP
    const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeToken, code: otpCode }),
    });
    const mfaVerifyBody: any = await mfaVerifyRes.json().catch(() => ({}));

    // Test reused OTP
    const reusedOtpRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeToken, code: otpCode }),
    });

    const adminToken = mfaVerifyBody.token || '';
    const adminCookie = mfaVerifyRes.headers.get('set-cookie') || '';

    const adminHeaders: Record<string, string> = {};
    if (adminToken) adminHeaders['Authorization'] = `Bearer ${adminToken}`;
    if (adminCookie) adminHeaders['Cookie'] = adminCookie.split(';')[0];

    // 3. Admin /api/auth/me & /api/admin/overview
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: adminHeaders });
    const overviewRes = await fetch(`${baseUrl}/api/admin/overview`, { headers: adminHeaders });

    // 4. Invalid password rejection & invalid identifier rejection
    const badPassRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: adminEmail, password: 'WrongPassword!123' }),
    });
    const badIdRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'nonexistent-e2e@dormex-staging.invalid', password: 'WrongPassword!123' }),
    });

    // 5. Notifications & Mess Menu
    const notifsRes = await fetch(`${baseUrl}/api/notifications`, { headers: adminHeaders });
    const messMenusRes = await fetch(`${baseUrl}/api/mess/menus`, { headers: adminHeaders });

    console.log(JSON.stringify({
      bootstrap: {
        reusedAdminId: adminRow.id,
      },
      adminAuth: {
        loginStatus: adminLoginRes.status,
        mfaRequired: !!adminLoginBody.mfaRequired,
        outboxCaptured: outbox.length > 0,
        badOtpStatus: badOtpRes.status,
        mfaVerifyStatus: mfaVerifyRes.status,
        reusedOtpStatus: reusedOtpRes.status,
        meStatus: meRes.status,
        overviewStatus: overviewRes.status,
        badPassStatus: badPassRes.status,
        badIdStatus: badIdRes.status,
      },
      authenticatedReads: {
        notificationsStatus: notifsRes.status,
        messMenusStatus: messMenusRes.status,
      },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('AUTHENTICATED E2E FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
