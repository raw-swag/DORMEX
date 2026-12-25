/**
 * DORMEX Phase 3B.5C.6: RBAC-Correct Business Workflow & Allocation Rehearsal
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

    // 1. Provision isolated HOSTEL_OFFICE user
    const officePassword = generateSecureInitialPassword();
    const suffix = crypto.randomBytes(3).toString('hex');
    const officeUserId = `usr_e2e_office_${suffix}`;
    const officeEmail = `e2e-20261202-office-${suffix}@dormex-staging.invalid`;
    const officeCollegeId = `E2E_OFF_${suffix.toUpperCase()}`;

    await db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)`,
      [officeUserId, officeCollegeId, officeEmail, 'E2E Hostel Office', authService.hashPassword(officePassword)]
    );
    const roleRow = (await db.query(`SELECT id FROM roles WHERE name = 'HOSTEL_OFFICE'`)).rows[0];
    if (!roleRow) throw new Error('HOSTEL_OFFICE role not found');
    await db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
       VALUES ($1, $2, $3, 'SYSTEM', NULL)`,
      [`ur_${officeUserId}`, officeUserId, roleRow.id]
    );

    // 2. Authenticate HOSTEL_OFFICE via login + MFA
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: officeEmail, password: officePassword }),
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
    const officeHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${mfaBody.token}`,
    };

    // 3. Create synthetic institutional student as HOSTEL_OFFICE
    const usnSuffix = String(Math.floor(800 + Math.random() * 199));
    const testUsn = `1SI25CS${usnSuffix}`;
    const createStudentRes = await fetch(`${baseUrl}/api/institutional-students`, {
      method: 'POST',
      headers: officeHeaders,
      body: JSON.stringify({
        usn: testUsn,
        full_name: `E2E Student ${usnSuffix}`,
        email: `e2e-20261202-stu-${usnSuffix.toLowerCase()}@dormex-staging.invalid`,
        department: 'CS',
        admission_year: 2025,
        academic_year: 1,
        current_semester: 1,
        quota_category: 'KSAT',
      }),
    });

    const createStudentBody = await createStudentRes.json().catch(() => ({}));

    // 4. DB Integrity
    const orphanCount = (await db.query(`
      SELECT count(*)::int AS cnt
      FROM student_profiles sp
      LEFT JOIN colleges c ON sp.college_ref_id = c.id
      WHERE sp.college_ref_id IS NOT NULL AND c.id IS NULL
    `)).rows[0].cnt;
    const migCount = (await db.query('SELECT count(*)::int AS cnt FROM schema_migrations')).rows[0].cnt;

    console.log(JSON.stringify({
      officeUserId,
      officeLoginStatus: loginRes.status,
      officeMfaStatus: mfaRes.status,
      createStudentAsOfficeStatus: createStudentRes.status,
      createStudentBody,
      testUsn,
      dbIntegrity: { orphanCount, migrationCount: migCount },
    }, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error('RBAC E2E FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
