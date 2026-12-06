/**
 * DORMEX Phase 3B.5C.5: Staging Business Workflow E2E Rehearsal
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

    // 1. Authenticate staging SUPER_ADMIN via login + MFA
    const adminPassword = generateSecureInitialPassword();
    const adminRow = (await db.query(`SELECT id, email FROM users WHERE id = 'usr_admin_1796228533169_a9dca729'`)).rows[0];
    if (!adminRow) throw new Error('Staging admin usr_admin_1796228533169_a9dca729 not found');
    await db.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [authService.hashPassword(adminPassword), adminRow.id]);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: adminRow.email, password: adminPassword }),
    });
    const loginBody: any = await loginRes.json();
    const lastEmail = outbox[outbox.length - 1];
    const otpCode = lastEmail?.text?.match(/\b(\d{6})\b/)?.[1] || '';

    const mfaRes = await fetch(`${baseUrl}/api/auth/mfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeToken: loginBody.challengeToken, code: otpCode }),
    });
    const mfaBody: any = await mfaRes.json();
    const adminHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${mfaBody.token}`,
    };

    // 2. Hostel Inventory & Occupancy
    const buildingsRes = await fetch(`${baseUrl}/api/buildings`, { headers: adminHeaders });
    const cyclesRes = await fetch(`${baseUrl}/api/allocation-cycles`, { headers: adminHeaders });
    const occupancyRes = await fetch(`${baseUrl}/api/admin/reports/occupancy`, { headers: adminHeaders });

    // 3. Institutional Student Registry
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const testUsn = `1SI25CS${suffix}`;
    const createStudentRes = await fetch(`${baseUrl}/api/institutional-students`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        usn: testUsn,
        fullName: `E2E Test Student ${suffix}`,
        email: `e2e-20261202-${suffix.toLowerCase()}@dormex-staging.invalid`,
        departmentCode: 'CS',
        admissionYear: 2025,
        academicYear: 1,
        currentSemester: 1,
        category: 'KSAT',
      }),
    });
    const listStudentsRes = await fetch(`${baseUrl}/api/institutional-students`, { headers: adminHeaders });

    // 4. Mess Menu & Notifications
    const messMenusRes = await fetch(`${baseUrl}/api/mess/menus`, { headers: adminHeaders });
    const notifsRes = await fetch(`${baseUrl}/api/notifications`, { headers: adminHeaders });

    // 5. DB Integrity
    const orphanCount = (await db.query(`
      SELECT count(*)::int AS cnt
      FROM student_profiles sp
      LEFT JOIN colleges c ON sp.college_ref_id = c.id
      WHERE sp.college_ref_id IS NOT NULL AND c.id IS NULL
    `)).rows[0].cnt;
    const migCount = (await db.query('SELECT count(*)::int AS cnt FROM schema_migrations')).rows[0].cnt;

    console.log(JSON.stringify({
      adminMfaStatus: mfaRes.status,
      inventory: {
        buildings: buildingsRes.status,
        cycles: cyclesRes.status,
        occupancy: occupancyRes.status,
      },
      institutionalRegistry: {
        testUsn,
        createStudentStatus: createStudentRes.status,
        listStudentsStatus: listStudentsRes.status,
      },
      messAndNotifications: {
        messMenusStatus: messMenusRes.status,
        notificationsStatus: notifsRes.status,
      },
      dbIntegrity: {
        orphanCount,
        migrationCount: migCount,
      },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('BUSINESS E2E FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
