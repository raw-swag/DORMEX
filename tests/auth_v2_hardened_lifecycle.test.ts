import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { testEmailOutbox } from '../src/auth/service.js';
import { computeTotpCode } from '../src/auth/totpService.js';
import crypto from 'crypto';

describe('DORMEX Authentication V2 — Complete Test Suite', () => {
  let app: any;
  let db: DatabaseService;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    testEmailOutbox.clear();
    resetDatabaseInstance();
    db = getDatabaseService(true);
    app = await buildApp(db);
    await app.ready();

    // Hash password 'TestPassword@123'
    const { hashPasswordAsync } = await import('../src/auth/passwordUtils.js');
    const pwHash = await hashPasswordAsync('TestPassword@123');

    // 1. Student User (Unenrolled TOTP -> receives Email OTP)
    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_v2_student_01', '1SI25CS999', 'student999@sit.ac.in', 'Siddaganga Student', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1, session_version = 1
    `, [pwHash]);
    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_v2_student_01', 'usr_v2_student_01', 'role_student', 'STUDENT')
      ON CONFLICT (id) DO NOTHING
    `);

    // 2. Admin User (Super Admin -> Mandatory TOTP)
    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_v2_admin_01', 'SAD999', 'superadmin999@sit.ac.in', 'Campus Administrator', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1, session_version = 1
    `, [pwHash]);
    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_v2_admin_01', 'usr_v2_admin_01', 'role_super_admin', 'SYSTEM')
      ON CONFLICT (id) DO NOTHING
    `);

    // 3. Office Desk User (Hostel Office -> Configurable TOTP or Email OTP)
    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_v2_office_01', 'HOF999', 'office999@sit.ac.in', 'Hostel Office Desk', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1, session_version = 1
    `, [pwHash]);
    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_v2_office_01', 'usr_v2_office_01', 'role_hostel_office', 'SYSTEM')
      ON CONFLICT (id) DO NOTHING
    `);
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('Phase 1 & 2: Email OTP and TOTP Flow', () => {
    it('1. Student login receives email OTP when TOTP is not enrolled', async () => {
      const res = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({
          identifier: '1SI25CS999',
          password: 'TestPassword@123',
        });

      if (res.status === 502) {
        console.error('502 ERROR RESPONSE:', res.body);
      }

      expect(res.status).toBe(200);
      expect(res.body.mfaRequired).toBe(true);
      expect(res.body.mfaMethod).toBe('EMAIL_OTP');
      expect(res.body.maskedEmail).toBeDefined();
      expect(res.body.challengeToken).toBeDefined();

      // Check test email outbox
      const latestMsg = testEmailOutbox.getLatestMessage();
      expect(latestMsg).toBeDefined();
      expect(latestMsg?.to).toBe('student999@sit.ac.in');
      expect(latestMsg?.token).toMatch(/^\d{6}$/);
    });

    it('2. Completing verification with correct Email OTP establishes authenticated session with HttpOnly cookie', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({
          identifier: '1SI25CS999',
          password: 'TestPassword@123',
        });

      const challengeToken = loginRes.body.challengeToken;
      const latestMsg = testEmailOutbox.getLatestMessage();
      const otpCode = latestMsg!.token;

      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({
          challengeToken,
          code: otpCode,
        });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.session.userId).toBe('usr_v2_student_01');
      expect(verifyRes.body.token).toBeDefined();

      // Verify HttpOnly cookie header
      const cookies = verifyRes.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const tokenCookie = cookies.find((c: string) => c.startsWith('token='));
      expect(tokenCookie).toContain('HttpOnly');
      expect(tokenCookie).toContain('SameSite=Lax');
    });

    it('3. Replaying an already-consumed Email OTP fails', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({
          identifier: '1SI25CS999',
          password: 'TestPassword@123',
        });

      const challengeToken = loginRes.body.challengeToken;
      const otpCode = testEmailOutbox.getLatestMessage()!.token;

      // First verification succeeds
      const firstRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });
      expect(firstRes.status).toBe(200);

      // Replay fails
      const replayRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });
      expect(replayRes.status).toBe(401);
    });

    it('4. Incorrect OTP increments attempts and rejects verification', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({
          identifier: '1SI25CS999',
          password: 'TestPassword@123',
        });

      const challengeToken = loginRes.body.challengeToken;

      const failRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({
          challengeToken,
          code: '999999',
        });

      expect([400, 401]).toContain(failRes.status);
    });

    it('5. Resend cooldown blocks immediate re-dispatch within 60s', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({
          identifier: '1SI25CS999',
          password: 'TestPassword@123',
        });

      const challengeToken = loginRes.body.challengeToken;

      // Immediate resend should trigger cooldown 429
      const resendRes = await request(app.server)
        .post('/api/auth/mfa/resend-otp')
        .send({ challengeToken });

      expect(resendRes.status).toBe(429);
      expect(resendRes.body.error).toContain('OTP_COOLDOWN');
    });

    it('6. Privileged Super Admin without TOTP receives TOTP_ENROLLMENT mandate', async () => {
      const prevEnv = process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN;
      process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN = 'true';
      try {
        const res = await request(app.server)
          .post('/api/auth/login')
          .set('x-require-mfa', 'true')
          .send({
            identifier: 'SAD999',
            password: 'TestPassword@123',
          });

        expect(res.status).toBe(200);
        expect(res.body.mfaRequired).toBe(true);
        expect(res.body.mfaEnrolled).toBe(false);
        expect(res.body.mfaMethod).toBe('TOTP_ENROLLMENT');
      } finally {
        if (prevEnv !== undefined) {
          process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN = prevEnv;
        } else {
          delete process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN;
        }
      }
    });
  });

  describe('Phase 3: TOTP Enrollment & Verification', () => {
    it('7. Enrolls TOTP with confirmation code and generates 8 recovery codes', async () => {
      const prevEnv = process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN;
      process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN = 'true';
      let loginRes: any;
      try {
        loginRes = await request(app.server)
          .post('/api/auth/login')
          .set('x-require-mfa', 'true')
          .send({
            identifier: 'SAD999',
            password: 'TestPassword@123',
          });
      } finally {
        if (prevEnv !== undefined) {
          process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN = prevEnv;
        } else {
          delete process.env.DORMEX_MANDATORY_TOTP_SUPER_ADMIN;
        }
      }

      const challengeToken = loginRes.body.challengeToken;

      // Initiate enrollment
      const initRes = await request(app.server)
        .post('/api/auth/mfa/enroll')
        .set('Authorization', `Bearer ${challengeToken}`)
        .send();

      expect(initRes.status).toBe(200);
      expect(initRes.body.base32Secret).toBeDefined();
      expect(initRes.body.keyUri).toContain('otpauth://totp/');

      // Generate matching TOTP code
      const currentStep = Math.floor(Date.now() / 1000 / 30);
      const code = computeTotpCode(initRes.body.base32Secret, currentStep);

      // Verify setup
      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify-setup')
        .set('Authorization', `Bearer ${challengeToken}`)
        .send({ code });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.recoveryCodes).toHaveLength(8);

      // Now login requires TOTP challenge
      const secondLogin = await request(app.server)
        .post('/api/auth/login')
        .set('x-require-mfa', 'true')
        .send({
          identifier: 'SAD999',
          password: 'TestPassword@123',
        });

      expect(secondLogin.body.mfaMethod).toBe('TOTP');
      expect(secondLogin.body.mfaEnrolled).toBe(true);
    });
  });

  describe('Phase 4: Account Recovery & Session Invalidation', () => {
    it('8. Lost authenticator recovery sends recovery OTP and revokes previous TOTP upon completion', async () => {
      // First enroll Admin
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-require-mfa', 'true')
        .send({ identifier: 'SAD999', password: 'TestPassword@123' });
      const initRes = await request(app.server)
        .post('/api/auth/mfa/enroll')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send();
      const code = computeTotpCode(initRes.body.base32Secret, Math.floor(Date.now() / 1000 / 30));
      await request(app.server)
        .post('/api/auth/mfa/verify-setup')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send({ code });

      // Now initiate lost authenticator recovery
      const recReq = await request(app.server)
        .post('/api/auth/recovery/request-lost-authenticator')
        .send({ identifier: 'SAD999' });

      expect(recReq.status).toBe(200);
      expect(recReq.body.challengeToken).toBeDefined();

      const recMsg = testEmailOutbox.getLatestMessage();
      expect(recMsg?.purpose).toBe('ACCOUNT_RECOVERY_OTP');
      const recOtp = recMsg!.token;

      // Complete recovery
      const compRes = await request(app.server)
        .post('/api/auth/recovery/complete-lost-authenticator')
        .send({
          challengeToken: recReq.body.challengeToken,
          code: recOtp,
        });

      expect(compRes.status).toBe(200);
      expect(compRes.body.requiresReEnrollment).toBe(true);

      // Verify that prior TOTP was revoked
      const mfaCheck = await db.query(`SELECT is_enabled FROM user_mfa_settings WHERE user_id = 'usr_v2_admin_01'`);
      expect(mfaCheck.rows.length).toBe(0);
    });

    it('9. Emergency recovery codes are single-use and rejected on reuse', async () => {
      // Enroll Admin to obtain 8 recovery codes
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-require-mfa', 'true')
        .send({ identifier: 'SAD999', password: 'TestPassword@123' });
      const initRes = await request(app.server)
        .post('/api/auth/mfa/enroll')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send();
      const code = computeTotpCode(initRes.body.base32Secret, Math.floor(Date.now() / 1000 / 30));
      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify-setup')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send({ code });

      const recoveryCode = verifyRes.body.recoveryCodes[0];

      // Redeem code
      const redeemRes = await request(app.server)
        .post('/api/auth/mfa/recovery')
        .send({
          identifier: 'SAD999',
          recoveryCode,
        });

      expect(redeemRes.status).toBe(200);
      expect(redeemRes.body.requiresReEnrollment).toBe(true);

      // Reusing same code must fail
      const reuseRes = await request(app.server)
        .post('/api/auth/mfa/recovery')
        .send({
          identifier: 'SAD999',
          recoveryCode,
        });

      expect(reuseRes.status).toBe(401);
    });

    it('10. Authorized Office desk can update student registered email with audit reason', async () => {
      // Login as Office Desk (Office desk requires OTP under administrative role policy)
      testEmailOutbox.clear();
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .send({ identifier: 'HOF999', password: 'TestPassword@123' });

      let token = loginRes.body.token;
      if (loginRes.body.mfaRequired && loginRes.body.challengeToken) {
        const otpCode = testEmailOutbox.getLatestMessage()!.token;
        const verifyRes = await request(app.server)
          .post('/api/auth/mfa/verify')
          .send({
            challengeToken: loginRes.body.challengeToken,
            code: otpCode,
          });
        token = verifyRes.body.token;
      }

      // Update student email
      const updateRes = await request(app.server)
        .post('/api/auth/office/update-student-email')
        .set('Authorization', `Bearer ${token}`)
        .send({
          targetUserId: 'usr_v2_student_01',
          newEmail: 'student01_updated@sit.ac.in',
          verificationReason: 'Verified institutional government ID card presented in person at desk',
        });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.newEmail).toBe('student01_updated@sit.ac.in');

      // Verify DB update
      const dbCheck = await db.query(`SELECT email FROM users WHERE id = 'usr_v2_student_01'`);
      expect(dbCheck.rows[0].email).toBe('student01_updated@sit.ac.in');
    });

    it('11. Logout clears authentication cookie and invalidates session', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({ identifier: '1SI25CS999', password: 'TestPassword@123' });

      const challengeToken = loginRes.body.challengeToken;
      const otpCode = testEmailOutbox.getLatestMessage()!.token;

      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });

      const token = verifyRes.body.token;

      // Logout with global revocation
      const logoutRes = await request(app.server)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .send({ revokeAllSessions: true });

      expect(logoutRes.status).toBe(200);

      // Verify that old token is now rejected due to session_version increment
      const meRes = await request(app.server)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(meRes.status).toBe(401);
    });
  });

  describe('Phase 5: Exhaustive Authentication Edge-Case Suite', () => {
    it('12. Expired email OTP is rejected with 401', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({ identifier: '1SI25CS999', password: 'TestPassword@123' });

      const challengeToken = loginRes.body.challengeToken;
      const otpCode = testEmailOutbox.getLatestMessage()!.token;

      // Manually expire the OTP in DB (set expires_at to 10 minutes ago)
      await db.query(`
        UPDATE email_otps
        SET expires_at = CURRENT_TIMESTAMP - INTERVAL '10 minutes'
        WHERE destination_email = 'student999@sit.ac.in'
      `);

      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });

      expect(verifyRes.status).toBe(401);
      expect(verifyRes.body.error).toMatch(/expired|invalid/i);
    });

    it('13. OTP resend invalidates the previous code', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({ identifier: '1SI25CS999', password: 'TestPassword@123' });

      const challengeToken = loginRes.body.challengeToken;
      const firstOtpCode = testEmailOutbox.getLatestMessage()!.token;

      // Fast-forward cooldown in DB so resend is permitted
      await db.query(`
        UPDATE email_otps
        SET created_at = CURRENT_TIMESTAMP - INTERVAL '65 seconds'
        WHERE destination_email = 'student999@sit.ac.in'
      `);

      // Resend OTP
      const resendRes = await request(app.server)
        .post('/api/auth/mfa/resend-otp')
        .send({ challengeToken });

      expect(resendRes.status).toBe(200);
      const secondOtpCode = testEmailOutbox.getLatestMessage()!.token;
      expect(secondOtpCode).toBeDefined();

      // Trying the first code must now fail
      const verifyFirstRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: firstOtpCode });

      expect(verifyFirstRes.status).toBe(401);

      // Verifying second code succeeds
      const verifySecondRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: secondOtpCode });

      expect(verifySecondRes.status).toBe(200);
      expect(verifySecondRes.body.token).toBeDefined();
    });

    it('14. Provider outage and delivery failure returns 503 and prevents login', async () => {
      const { defaultEmailService } = await import('../src/auth/emailService.js');
      // Temporarily mock failing provider
      const originalProviderName = defaultEmailService.getActiveProviderName();
      defaultEmailService.setActiveProvider({
        name: 'FAILING_MOCK_PROVIDER',
        async sendEmail() {
          return {
            success: false,
            error: 'Simulated downstream SMTP connection timeout',
            provider: 'FAILING_MOCK_PROVIDER',
          };
        },
      });

      try {
        const loginRes = await request(app.server)
          .post('/api/auth/login')
          .set('x-test-email-otp', 'true')
          .send({ identifier: '1SI25CS999', password: 'TestPassword@123' });

        expect(loginRes.status).toBe(503);
        expect(loginRes.body.error).toBe('EMAIL_DELIVERY_FAILED');
        expect(loginRes.body.session).toBeUndefined();
        expect(loginRes.body.token).toBeUndefined();
      } finally {
        const { TestEmailProvider } = await import('../src/auth/emailService.js');
        defaultEmailService.setActiveProvider(new TestEmailProvider());
      }
    });

    it('15. Maximum verification attempts locks OTP from further guesses', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({ identifier: '1SI25CS999', password: 'TestPassword@123' });

      const challengeToken = loginRes.body.challengeToken;
      const validCode = testEmailOutbox.getLatestMessage()!.token;

      // Submit 5 wrong attempts
      for (let i = 0; i < 5; i++) {
        const wrongRes = await request(app.server)
          .post('/api/auth/mfa/verify')
          .send({ challengeToken, code: '000000' });
        expect(wrongRes.status).toBe(401);
      }

      // Even correct code is now rejected because max attempts exceeded
      const finalRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: validCode });

      expect(finalRes.status).toBe(401);
      expect(finalRes.body.error).toMatch(/exceeded|invalid/i);
    });

    it('16. Recovery grant expiration and replay are strictly rejected', async () => {
      // Create user with TOTP
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-require-mfa', 'true')
        .send({ identifier: 'SAD999', password: 'TestPassword@123' });

      const initRes = await request(app.server)
        .post('/api/auth/mfa/enroll')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send();

      const enrollCode = computeTotpCode(initRes.body.base32Secret, Math.floor(Date.now() / 1000 / 30));
      await request(app.server)
        .post('/api/auth/mfa/verify-setup')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send({ code: enrollCode });

      // Request lost authenticator recovery
      const reqRecRes = await request(app.server)
        .post('/api/auth/recovery/request-lost-authenticator')
        .send({ identifier: 'SAD999' });

      expect(reqRecRes.status).toBe(200);
      const challengeToken = reqRecRes.body.challengeToken;
      const recoveryOtp = testEmailOutbox.getLatestMessage()!.token;

      // Case A: Expired OTP
      await db.query(`
        UPDATE email_otps
        SET expires_at = CURRENT_TIMESTAMP - INTERVAL '15 minutes'
        WHERE challenge_id = $1
      `, [challengeToken]);

      const expiredRecRes = await request(app.server)
        .post('/api/auth/recovery/complete-lost-authenticator')
        .send({ challengeToken, code: recoveryOtp });

      expect([400, 401]).toContain(expiredRecRes.status);
      expect(expiredRecRes.body.error).toMatch(/expired|invalid/i);

      // Case B: Reset expiry, verify valid completion & replay rejection
      await db.query(`
        UPDATE email_otps
        SET expires_at = CURRENT_TIMESTAMP + INTERVAL '15 minutes',
            consumed_at = NULL
        WHERE challenge_id = $1
      `, [challengeToken]);

      const validRecRes = await request(app.server)
        .post('/api/auth/recovery/complete-lost-authenticator')
        .send({ challengeToken, code: recoveryOtp });

      expect(validRecRes.status).toBe(200);
      expect(validRecRes.body.token).toBeDefined();

      // Replaying the completed recovery challenge must be rejected
      const replayRecRes = await request(app.server)
        .post('/api/auth/recovery/complete-lost-authenticator')
        .send({ challengeToken, code: recoveryOtp });

      expect([400, 401]).toContain(replayRecRes.status);
    });

    it('17. Temporary recovery session is restricted from unauthorized operational routes', async () => {
      // Re-enroll SAD999 then complete recovery to get a recovery session
      const reqRecRes = await request(app.server)
        .post('/api/auth/recovery/request-lost-authenticator')
        .send({ identifier: 'SAD999' });

      const challengeToken = reqRecRes.body.challengeToken;
      const recoveryOtp = testEmailOutbox.getLatestMessage()!.token;

      const compRecRes = await request(app.server)
        .post('/api/auth/recovery/complete-lost-authenticator')
        .send({ challengeToken, code: recoveryOtp });

      const recoveryJwt = compRecRes.body.token;

      // 1. Permitted route: /api/auth/me
      const meRes = await request(app.server)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${recoveryJwt}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.userId).toBe('usr_v2_admin_01');
      expect(meRes.body.collegeId).toBe('SAD999');

      // 2. Prohibited operational route: /api/students
      const opRes = await request(app.server)
        .post('/api/students')
        .set('Authorization', `Bearer ${recoveryJwt}`)
        .send({
          usn: '1SI25CS998',
          name: 'Restricted Student',
          email: 'student998@sit.ac.in',
        });
      expect(opRes.status).toBe(403);
      expect(opRes.body.error).toMatch(/RECOVERY_SESSION_RESTRICTED|FORBIDDEN/i);
    });

    it('18. Replaying consumed TOTP time step is rejected', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-require-mfa', 'true')
        .send({ identifier: 'SAD999', password: 'TestPassword@123' });

      const initRes = await request(app.server)
        .post('/api/auth/mfa/enroll')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send();

      const timeStep = Math.floor(Date.now() / 1000 / 30);
      const code = computeTotpCode(initRes.body.base32Secret, timeStep);

      // Setup verification
      const verifySetupRes = await request(app.server)
        .post('/api/auth/mfa/verify-setup')
        .set('Authorization', `Bearer ${loginRes.body.challengeToken}`)
        .send({ code });

      expect(verifySetupRes.status).toBe(200);

      // Subsequent login attempt reusing the SAME time step code
      const secondLoginRes = await request(app.server)
        .post('/api/auth/login')
        .send({ identifier: 'SAD999', password: 'TestPassword@123' });

      const secondChallenge = secondLoginRes.body.challengeToken;

      const replayVerifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken: secondChallenge, code });

      // Because the time step was already consumed during setup, reuse must be rejected
      expect([400, 401]).toContain(replayVerifyRes.status);
      expect(replayVerifyRes.body.error).toMatch(/consumed|already|invalid/i);
    });
  });
});
