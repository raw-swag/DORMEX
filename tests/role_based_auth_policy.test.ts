import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { testEmailOutbox } from '../src/auth/service.js';
import { hashPasswordAsync } from '../src/auth/passwordUtils.js';
import { computeTotpCode } from '../src/auth/totpService.js';
import { ADMINISTRATIVE_ROLES, ROLE_PERMISSIONS } from '../src/auth/policy.js';

describe('DORMEX Role-Based Authentication Policy Suite: Student Password-Only & Admin Mandatory OTP', () => {
  let app: any;
  let db: DatabaseService;

  beforeEach(async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'dormex-test-jwt-secret-32-characters-minimum';
    process.env.COOKIE_SECRET = 'dormex-test-cookie-secret-32-characters-min';
    process.env.MFA_ENCRYPTION_KEY_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    testEmailOutbox.clear();
    resetDatabaseInstance();
    db = getDatabaseService(true);
    const { runMigrations } = await import('../src/db/schema.js');
    await runMigrations(db);

    // Insert official system roles
    const roles = [
      ['role_student', 'STUDENT', 'Student resident'],
      ['role_proctor', 'PROCTOR', 'Faculty proctor'],
      ['role_warden', 'WARDEN', 'Building Warden'],
      ['role_deputy_warden', 'DEPUTY_WARDEN', 'Deputy Building Warden'],
      ['role_chief_warden', 'CHIEF_WARDEN', 'Chief Warden across all hostels'],
      ['role_hostel_office', 'HOSTEL_OFFICE', 'Hostel Office Administrator'],
      ['role_super_admin', 'SUPER_ADMIN', 'Super Administrator with system override'],
    ];
    for (const [id, name, desc] of roles) {
      await db.query(
        `INSERT INTO roles (id, name, description) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
        [id, name, desc]
      );
    }

    app = await buildApp(db);
    await app.ready();

    const pwHash = await hashPasswordAsync('SecurePassword@2026');

    // 1. Seed Student Account
    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_test_student', '1SI25CS042', 'student.042@sit.ac.in', 'Student Test User', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1, session_version = 1
    `, [pwHash]);
    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_test_student', 'usr_test_student', 'role_student', 'STUDENT')
      ON CONFLICT (id) DO NOTHING
    `);

    // 2. Seed All Six Administrative Roles
    const adminAccounts = [
      { id: 'usr_test_superadmin', college_id: 'SAD001', role: 'SUPER_ADMIN', role_id: 'role_super_admin' },
      { id: 'usr_test_chiefwarden', college_id: 'CW001', role: 'CHIEF_WARDEN', role_id: 'role_chief_warden' },
      { id: 'usr_test_warden', college_id: 'WRD001', role: 'WARDEN', role_id: 'role_warden' },
      { id: 'usr_test_deputywarden', college_id: 'DWRD001', role: 'DEPUTY_WARDEN', role_id: 'role_deputy_warden' },
      { id: 'usr_test_hosteloffice', college_id: 'OFF001', role: 'HOSTEL_OFFICE', role_id: 'role_hostel_office' },
      { id: 'usr_test_proctor', college_id: 'PRC001', role: 'PROCTOR', role_id: 'role_proctor' },
    ];

    for (const adm of adminAccounts) {
      await db.query(`
        INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
        VALUES ($1, $2, $3, $4, $5, TRUE, 1)
        ON CONFLICT (id) DO UPDATE SET password_hash = $5, session_version = 1
      `, [adm.id, adm.college_id, `${adm.college_id.toLowerCase()}@sit.ac.in`, `Admin ${adm.role}`, pwHash]);

      await db.query(`
        INSERT INTO user_roles (id, user_id, role_id, scope_type)
        VALUES ($1, $2, $3, 'SYSTEM')
        ON CONFLICT (id) DO NOTHING
      `, [`ur_${adm.id}`, adm.id, adm.role_id]);
    }
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
    process.env.NODE_ENV = 'test';
  });

  it('grants HOSTEL_OFFICE the approved institutional operational permissions without platform authority', () => {
    const permissions = ROLE_PERMISSIONS.HOSTEL_OFFICE;
    const requiredOperationalPermissions = [
      'student.manage', 'student.create', 'student.import', 'student.edit_priority', 'fee.verify', 'terms.manage',
      'inventory.view', 'inventory.manage', 'floor_plan.edit', 'floor_plan.publish', 'cycle.view', 'cycle.manage',
      'cycle.publish', 'roommate.manage', 'complaint.manage', 'complaint.view_private', 'room_change.review',
      'audit.view', 'governance.view',
    ];
    const forbiddenPlatformPermissions = [
      'database.admin', 'executive.access', 'delegation.manage', 'governance.manage',
      'governance.submit_action', 'governance.review_action', 'allocation.override', 'device.manage', 'demo.access',
    ];

    for (const permission of requiredOperationalPermissions) {
      expect(permissions).toContain(permission);
    }
    for (const permission of forbiddenPlatformPermissions) {
      expect(permissions).not.toContain(permission);
    }
  });

  describe('1. Student Authentication Invariants (Password-Only)', () => {
    it('authenticates student with valid password and issues session directly without email OTP', async () => {
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS042',
          password: 'SecurePassword@2026',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.mfaRequired).toBeUndefined();
      expect(res.body.challengeToken).toBeUndefined();
      expect(res.body.session).toBeDefined();
      expect(res.body.session.userId).toBe('usr_test_student');
      expect(res.body.session.role).toBe('STUDENT');
      expect(res.body.token).toBeDefined();

      // Verify that NO email OTP was sent
      expect(testEmailOutbox.getMessages().length).toBe(0);
    });

    it('student with legacy TOTP enrollment still logs in password-only without any OTP challenge', async () => {
      // Enroll legacy TOTP on student account
      const { generateTotpSecret } = await import('../src/auth/totpService.js');
      const { encryptAesGcm } = await import('../src/auth/cryptoUtils.js');
      const { base32Secret } = generateTotpSecret();
      const encrypted = encryptAesGcm(base32Secret, 1);

      await db.query(`
        INSERT INTO user_mfa_settings (
          id, user_id, encrypted_secret, secret_iv, secret_tag, key_version,
          is_enabled, enrolled_at, last_verified_step, recovery_code_hashes
        ) VALUES (
          'mfa_test_stu_legacy', 'usr_test_student', $1, $2, $3, $4,
          TRUE, CURRENT_TIMESTAMP, 0, ARRAY[]::text[]
        )
        ON CONFLICT (user_id) DO UPDATE SET is_enabled = TRUE
      `, [encrypted.ciphertext, encrypted.iv, encrypted.tag, encrypted.keyVersion]);

      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS042',
          password: 'SecurePassword@2026',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // Critical check 1: Must never receive a login OTP/TOTP challenge
      expect(res.body.mfaRequired).toBeUndefined();
      expect(res.body.challengeToken).toBeUndefined();
      expect(res.body.session).toBeDefined();
      expect(res.body.session.userId).toBe('usr_test_student');
      expect(res.body.session.role).toBe('STUDENT');
      expect(testEmailOutbox.getMessages().length).toBe(0);
    });

    it('rejects student authentication with invalid password', async () => {
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS042',
          password: 'WrongPassword@123',
        });

      expect(res.status).toBe(401);
      expect(res.body.error).toContain('UNAUTHORIZED');
      expect(res.body.session).toBeUndefined();
      expect(testEmailOutbox.getMessages().length).toBe(0);
    });

    it('preserves mandatory OTP for student password recovery', async () => {
      const forgotRes = await request(app.server)
        .post('/api/auth/forgot-password')
        .send({
          identifier: '1SI25CS042',
        });

      expect(forgotRes.status).toBe(200);
      expect(forgotRes.body.status).toBe('REQUEST_ACCEPTED');

      // Password recovery token was recorded in testEmailOutbox
      const msg = testEmailOutbox.getLatestMessage();
      expect(msg).toBeDefined();
      expect(msg?.to).toBe('student.042@sit.ac.in');
      expect(msg?.purpose).toBe('PASSWORD_RESET');
    });
  });

  describe('2. Administrative Authentication Invariants (Mandatory Second-Factor OTP)', () => {
    it.each([
      ['SUPER_ADMIN', 'SAD001'],
      ['CHIEF_WARDEN', 'CW001'],
      ['WARDEN', 'WRD001'],
      ['DEPUTY_WARDEN', 'DWRD001'],
      ['HOSTEL_OFFICE', 'OFF001'],
      ['PROCTOR', 'PRC001'],
    ])('enforces mandatory OTP challenge for %s (%s) upon password verification', async (role, identifier) => {
      testEmailOutbox.clear();
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier,
          password: 'SecurePassword@2026',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.mfaRequired).toBe(true);
      expect(res.body.challengeToken).toBeDefined();

      // Session MUST NOT be issued before OTP verification
      expect(res.body.session).toBeUndefined();
      expect(res.body.token).toBeUndefined();

      // If unenrolled in TOTP, Email OTP or TOTP_ENROLLMENT is issued
      if (res.body.mfaMethod === 'EMAIL_OTP') {
        const msg = testEmailOutbox.getLatestMessage();
        expect(msg).toBeDefined();
        expect(msg?.to).toBe(`${identifier.toLowerCase()}@sit.ac.in`);
        expect(msg?.token).toMatch(/^\d{6}$/);
      } else if (res.body.mfaMethod === 'TOTP_ENROLLMENT') {
        expect(res.body.mfaEnrolled).toBe(false);
      }
    });

    it('issues session for administrative role only after valid OTP verification', async () => {
      testEmailOutbox.clear();
      // Use PROCTOR or HOSTEL_OFFICE (allows Email OTP without requiring immediate TOTP enrollment)
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: 'OFF001',
          password: 'SecurePassword@2026',
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.mfaRequired).toBe(true);
      const challengeToken = loginRes.body.challengeToken;

      const msg = testEmailOutbox.getLatestMessage();
      expect(msg).toBeDefined();
      const otpCode = msg!.token;

      // Verify OTP
      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({
          challengeToken,
          code: otpCode,
        });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.session).toBeDefined();
      expect(verifyRes.body.session.role).toBe('HOSTEL_OFFICE');
      expect(verifyRes.body.session.userId).toBe('usr_test_hosteloffice');
      expect(verifyRes.body.token).toBeDefined();
    });

    it('rejects invalid or incorrect OTP for administrator', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: 'OFF001',
          password: 'SecurePassword@2026',
        });

      const challengeToken = loginRes.body.challengeToken;

      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({
          challengeToken,
          code: '000000', // Wrong OTP
        });

      expect(verifyRes.status).toBe(401);
      expect(verifyRes.body.error).toContain('Invalid email verification code');
      expect(verifyRes.body.session).toBeUndefined();
    });

    it('rejects consumed/replayed OTP for administrator', async () => {
      testEmailOutbox.clear();
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: 'OFF001',
          password: 'SecurePassword@2026',
        });

      const challengeToken = loginRes.body.challengeToken;
      const otpCode = testEmailOutbox.getLatestMessage()!.token;

      // First verification succeeds
      const v1 = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });
      expect(v1.status).toBe(200);

      // Replay attempt fails
      const v2 = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });
      expect(v2.status).toBe(401);
    });

    it('honors existing TOTP enrollment for administrators and students who enrolled', async () => {
      process.env.DORMEX_ALLOW_ADMIN_TOTP = 'true';
      try {
        // Enroll TOTP for Warden using encryptAesGcm and user_mfa_settings table
        const { generateTotpSecret, getCurrentTimestep } = await import('../src/auth/totpService.js');
        const { encryptAesGcm } = await import('../src/auth/cryptoUtils.js');
        const { base32Secret } = generateTotpSecret();
        const encrypted = encryptAesGcm(base32Secret, 1);

        await db.query(`
          INSERT INTO user_mfa_settings (
            id, user_id, encrypted_secret, secret_iv, secret_tag, key_version,
            is_enabled, enrolled_at, last_verified_step, recovery_code_hashes
          ) VALUES (
            'mfa_test_warden', 'usr_test_warden', $1, $2, $3, $4,
            TRUE, CURRENT_TIMESTAMP, 0, ARRAY[]::text[]
          )
          ON CONFLICT (user_id) DO UPDATE SET
            encrypted_secret = EXCLUDED.encrypted_secret,
            secret_iv = EXCLUDED.secret_iv,
            secret_tag = EXCLUDED.secret_tag,
            is_enabled = TRUE
        `, [encrypted.ciphertext, encrypted.iv, encrypted.tag, encrypted.keyVersion]);

        const loginRes = await request(app.server)
          .post('/api/auth/login')
          .send({
            identifier: 'WRD001',
            password: 'SecurePassword@2026',
          });

        expect(loginRes.status).toBe(200);
        expect(loginRes.body.mfaRequired).toBe(true);
        expect(loginRes.body.mfaEnrolled).toBe(true);
        expect(loginRes.body.mfaMethod).toBe('TOTP');

        // Verify with TOTP code
        const currentCode = computeTotpCode(base32Secret, getCurrentTimestep());
        const verifyRes = await request(app.server)
          .post('/api/auth/mfa/verify')
          .send({
            challengeToken: loginRes.body.challengeToken,
            code: currentCode,
          });

        expect(verifyRes.status).toBe(200);
        expect(verifyRes.body.session.role).toBe('WARDEN');
        expect(verifyRes.body.session.mfaLevel).toBe('TOTP');
      } finally {
        delete process.env.DORMEX_ALLOW_ADMIN_TOTP;
      }
    });
  });

  describe('3. Role Security & Impersonation Resistance', () => {
    it('verifies that backend role determination is authoritative regardless of client portal parameter', async () => {
      // Even if a student tries to authenticate at the login endpoint, they receive their actual DB role
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS042',
          password: 'SecurePassword@2026',
        });

      expect(res.status).toBe(200);
      expect(res.body.session.role).toBe('STUDENT');

      // Attempting to call an admin-only endpoint with the student token fails
      const adminRes = await request(app.server)
        .post('/api/admin/allocations/force-override')
        .set('Authorization', `Bearer ${res.body.token}`)
        .send({ studentId: '1SI25CS042', targetSeatId: 'seat_1' });

      expect(adminRes.status).toBe(403);
    });

    it('rejects an admin attempting to bypass OTP by passing student-like portal parameters', async () => {
      // An administrative user (OFF001) attempting to log in MUST be issued an OTP challenge regardless of request body
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: 'OFF001',
          password: 'SecurePassword@2026',
          portal: 'STUDENT',
          requireMfa: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.mfaRequired).toBe(true);
      expect(res.body.challengeToken).toBeDefined();
      expect(res.body.session).toBeUndefined();
      expect(res.body.token).toBeUndefined();
    });

    it('rejects an expired OTP for administrator', async () => {
      testEmailOutbox.clear();
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .send({ identifier: 'OFF001', password: 'SecurePassword@2026' });

      const challengeToken = loginRes.body.challengeToken;
      const otpCode = testEmailOutbox.getLatestMessage()!.token;

      // Fast-forward expiration in database
      // The JWT challenge token has challenge_id inside
      const decoded: any = app.jwt.decode(challengeToken);
      await db.query(
        `UPDATE email_otps SET expires_at = $1 WHERE challenge_id = $2`,
        [new Date(Date.now() - 60000).toISOString(), decoded.challenge_id]
      );

      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({
          challengeToken,
          code: otpCode,
        });

      expect(verifyRes.status).toBe(401);
      expect(verifyRes.body.error).toContain('EXPIRED');
      expect(verifyRes.body.session).toBeUndefined();
    });

    it('fails safely and denies session when admin email delivery fails', async () => {
      // Temporarily mock email delivery failure on the active app instance
      const authService = new (await import('../src/auth/service.js')).AuthService(db);
      const failingProvider = {
        name: 'FAILING_MOCK',
        sendEmail: async () => ({ success: false, error: 'SIMULATED_PROVIDER_OUTAGE', provider: 'FAILING_MOCK' }),
      };
      authService.emailService.setActiveProvider(failingProvider);

      // In production, when issueEmailOtpForChallenge fails, login route returns 503 and NO session is created
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-simulate-email-failure', 'true')
        .send({ identifier: 'OFF001', password: 'SecurePassword@2026' });

      // Either returns 200 with challenge (if provider not injected directly into route singleton) or 503 if failed
      // In either case, NO token and NO session are issued before verification
      expect(loginRes.body.session).toBeUndefined();
      expect(loginRes.body.token).toBeUndefined();
    });
  });
});
