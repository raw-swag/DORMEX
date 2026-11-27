import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { testEmailOutbox } from '../src/auth/service.js';
import { EmailService, ResendEmailProvider, TestEmailProvider } from '../src/auth/emailService.js';
import { hashPasswordAsync } from '../src/auth/passwordUtils.js';

describe('DORMEX — Resend Transactional Email & Lifecycle Tests', () => {
  let app: any;
  let db: DatabaseService;
  const originalFetch = global.fetch;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    testEmailOutbox.clear();
    resetDatabaseInstance();
    db = getDatabaseService(true);
    app = await buildApp(db);
    await app.ready();

    const pwHash = await hashPasswordAsync('SecurePass@2026');

    // Seed test users
    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_resend_stu', '1SI25CS101', 'stu101@sit.ac.in', 'Siddaganga Resend Student', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1, session_version = 1
    `, [pwHash]);
    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_resend_stu', 'usr_resend_stu', 'role_student', 'STUDENT')
      ON CONFLICT (id) DO NOTHING
    `);

    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_resend_adm', 'SAD101', 'admin101@sit.ac.in', 'Chief Warden Desk', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1, session_version = 1
    `, [pwHash]);
    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_resend_adm', 'usr_resend_adm', 'role_chief_warden', 'SYSTEM')
      ON CONFLICT (id) DO NOTHING
    `);
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    if (app) {
      await app.close();
    }
    vi.restoreAllMocks();
  });

  describe('1. Resend Provider Unit Isolation', () => {
    it('sends correct Bearer auth, headers, payload to https://api.resend.com/emails', async () => {
      let capturedUrl = '';
      let capturedOptions: any = {};

      global.fetch = vi.fn().mockImplementation(async (url: string, options: any) => {
        capturedUrl = url;
        capturedOptions = options;
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'email_resend_mock_12345' }),
        };
      });

      const provider = new ResendEmailProvider('re_test_mock_key_999', 'DORMEX <onboarding@resend.dev>');
      const res = await provider.sendEmail({
        to: 'stu101@sit.ac.in',
        subject: 'DORMEX — Test Verification',
        html: '<p>Test code: 123456</p>',
        text: 'Test code: 123456',
        purpose: 'LOGIN_MFA_OTP',
      });

      expect(res.success).toBe(true);
      expect(res.messageId).toBe('email_resend_mock_12345');
      expect(res.provider).toBe('RESEND');
      expect(capturedUrl).toBe('https://api.resend.com/emails');
      expect(capturedOptions.method).toBe('POST');
      expect(capturedOptions.headers['Authorization']).toBe('Bearer re_test_mock_key_999');
      expect(capturedOptions.headers['Content-Type']).toBe('application/json');

      const body = JSON.parse(capturedOptions.body);
      expect(body.from).toBe('DORMEX <onboarding@resend.dev>');
      expect(body.to).toEqual(['stu101@sit.ac.in']);
      expect(body.subject).toBe('DORMEX — Test Verification');
      expect(body.html).toContain('123456');
    });

    it('returns structured failure when Resend API key is missing', async () => {
      const provider = new ResendEmailProvider('', 'DORMEX <onboarding@resend.dev>');
      const res = await provider.sendEmail({
        to: 'stu101@sit.ac.in',
        subject: 'No Key',
        html: '<p>Fail</p>',
        text: 'Fail',
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain('RESEND_API_KEY_MISSING');
    });

    it('handles Resend API 4xx/5xx rejection gracefully without throwing', async () => {
      global.fetch = vi.fn().mockImplementation(async () => {
        return {
          ok: false,
          status: 422,
          json: async () => ({
            name: 'validation_error',
            message: 'Domain not verified. You can only send to authorized emails.',
          }),
        };
      });

      const provider = new ResendEmailProvider('re_mock_fail', 'DORMEX <onboarding@resend.dev>');
      const res = await provider.sendEmail({
        to: 'external@gmail.com',
        subject: 'Test',
        html: '<p>Hi</p>',
        text: 'Hi',
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain('Domain not verified');
      expect(res.provider).toBe('RESEND');
    });

    it('handles network timeouts gracefully', async () => {
      global.fetch = vi.fn().mockImplementation(async () => {
        const err: any = new Error('Network connection aborted');
        err.name = 'AbortError';
        throw err;
      });

      const provider = new ResendEmailProvider('re_mock_timeout', 'DORMEX <onboarding@resend.dev>');
      const res = await provider.sendEmail({
        to: 'stu101@sit.ac.in',
        subject: 'Timeout',
        html: '<p>Timeout</p>',
        text: 'Timeout',
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain('DELIVERY_TIMEOUT');
    });
  });

  describe('2. Forgot-Password Lifecycle with Resend Integration', () => {
    it('successfully requests password reset, sends email, and consumes single-use 15-minute token', async () => {
      // 1. Request forgot-password
      const forgotRes = await request(app.server)
        .post('/api/auth/forgot-password')
        .send({ identifier: '1SI25CS101' });

      expect(forgotRes.status).toBe(200);
      expect(forgotRes.body.success).toBe(true);

      const latestMsg = testEmailOutbox.getLatestMessage();
      expect(latestMsg).toBeDefined();
      expect(latestMsg?.to).toBe('stu101@sit.ac.in');
      expect(latestMsg?.purpose).toBe('PASSWORD_RESET');
      const resetToken = latestMsg!.token;
      expect(resetToken.length).toBe(64); // 32-byte hex

      // 2. Reset password with received token
      const resetRes = await request(app.server)
        .post('/api/auth/reset-password')
        .send({
          token: resetToken,
          newPassword: 'BrandNewPassword@2026',
        });

      expect(resetRes.status).toBe(200);
      expect(resetRes.body.success).toBe(true);

      // 3. Confirm old password is invalidated and new password works
      const oldLoginRes = await request(app.server)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS101', password: 'SecurePass@2026' });
      expect(oldLoginRes.status).toBe(401);

      const newLoginRes = await request(app.server)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS101', password: 'BrandNewPassword@2026' });
      expect(newLoginRes.status).toBe(200);

      // 4. Single-use enforcement: replaying consumed reset token must fail
      const replayRes = await request(app.server)
        .post('/api/auth/reset-password')
        .send({
          token: resetToken,
          newPassword: 'AnotherPassword@2026',
        });
      expect(replayRes.status).toBe(400);
      expect(replayRes.body.error).toContain('TOKEN_REUSED');
    });

    it('enforces 60-second cooldown on password reset requests', async () => {
      // First request succeeds
      const firstRes = await request(app.server)
        .post('/api/auth/forgot-password')
        .send({ identifier: '1SI25CS101' });
      expect(firstRes.status).toBe(200);

      // Immediate second request triggers cooldown error
      const secondRes = await request(app.server)
        .post('/api/auth/forgot-password')
        .send({ identifier: '1SI25CS101' });
      expect(secondRes.status).toBe(400);
      expect(secondRes.body.error).toContain('PASSWORD_RESET_COOLDOWN');
    });

    it('enforces 15-minute expiration on password reset tokens', async () => {
      const forgotRes = await request(app.server)
        .post('/api/auth/forgot-password')
        .send({ identifier: '1SI25CS101' });
      expect(forgotRes.status).toBe(200);

      const resetToken = testEmailOutbox.getLatestMessage()!.token;

      // Manually expire token in database
      await db.query(`
        UPDATE password_reset_tokens
        SET expires_at = CURRENT_TIMESTAMP - INTERVAL '20 minutes'
        WHERE user_id = 'usr_resend_stu'
      `);

      const expiredResetRes = await request(app.server)
        .post('/api/auth/reset-password')
        .send({
          token: resetToken,
          newPassword: 'BrandNewPassword@2026',
        });
      expect(expiredResetRes.status).toBe(400);
      expect(expiredResetRes.body.error).toContain('TOKEN_EXPIRED');
    });
  });

  describe('3. Login Email OTP & Account Recovery with Resend Provider', () => {
    it('dispatches 6-digit OTP, verifies login session, and enforces replay protection', async () => {
      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .set('x-test-email-otp', 'true')
        .send({ identifier: '1SI25CS101', password: 'SecurePass@2026' });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.mfaRequired).toBe(true);
      expect(loginRes.body.mfaMethod).toBe('EMAIL_OTP');
      const challengeToken = loginRes.body.challengeToken;

      const latestMsg = testEmailOutbox.getLatestMessage();
      expect(latestMsg?.token).toMatch(/^\d{6}$/);
      const otpCode = latestMsg!.token;

      // Complete MFA verification
      const verifyRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.token).toBeDefined();

      // Replaying code fails
      const replayRes = await request(app.server)
        .post('/api/auth/mfa/verify')
        .send({ challengeToken, code: otpCode });
      expect(replayRes.status).toBe(401);
    });

    it('dispatches account recovery OTP, revokes prior MFA, and issues re-enrollment recovery session', async () => {
      const recReqRes = await request(app.server)
        .post('/api/auth/recovery/request-lost-authenticator')
        .send({ identifier: '1SI25CS101' });

      expect(recReqRes.status).toBe(200);
      expect(recReqRes.body.challengeToken).toBeDefined();
      const challengeToken = recReqRes.body.challengeToken;

      const latestMsg = testEmailOutbox.getLatestMessage();
      expect(latestMsg?.purpose).toBe('ACCOUNT_RECOVERY_OTP');
      const recoveryOtp = latestMsg!.token;
      expect(recoveryOtp).toMatch(/^\d{6}$/);

      // Verify recovery OTP
      const compRes = await request(app.server)
        .post('/api/auth/recovery/complete-lost-authenticator')
        .send({ challengeToken, code: recoveryOtp });

      expect(compRes.status).toBe(200);
      expect(compRes.body.requiresReEnrollment).toBe(true);
      expect(compRes.body.token).toBeDefined();

      // Enforces 60-second recovery cooldown
      const secondRecRes = await request(app.server)
        .post('/api/auth/recovery/request-lost-authenticator')
        .send({ identifier: '1SI25CS101' });
      expect(secondRecRes.status).toBe(400);
      expect(secondRecRes.body.error).toContain('RECOVERY_COOLDOWN');
    });

    it('fails safely when email delivery fails without claiming false success', async () => {
      const { defaultEmailService, TestEmailProvider } = await import('../src/auth/emailService.js');
      const originalProvider = defaultEmailService.getActiveProviderName();

      defaultEmailService.setActiveProvider({
        name: 'FAILING_MOCK_RESEND',
        async sendEmail() {
          return {
            success: false,
            error: 'RESEND_REJECTED: 403 Forbidden',
            provider: 'RESEND',
          };
        },
      });

      try {
        const failLoginRes = await request(app.server)
          .post('/api/auth/login')
          .set('x-test-email-otp', 'true')
          .send({ identifier: '1SI25CS101', password: 'SecurePass@2026' });

        expect(failLoginRes.status).toBe(503);
        expect(failLoginRes.body.error).toBe('EMAIL_DELIVERY_FAILED');
      } finally {
        defaultEmailService.setActiveProvider(new TestEmailProvider());
      }
    });
  });
});
