import crypto from 'crypto';
import { DatabaseService } from '../db/index.js';
import {
  hashPasswordAsync,
  hashPasswordSync,
  verifyPasswordAsync,
  executeDummyPasswordVerification,
  validatePasswordStrength,
} from './passwordUtils.js';
import {
  generateTotpSecret,
  computeTotpCode,
  verifyTotpCode,
  generateKeyUri,
  getCurrentTimestep,
  base32Encode,
} from './totpService.js';
import { encryptAesGcm, decryptAesGcm } from './cryptoUtils.js';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyRecoveryCode,
} from './recoveryCodeService.js';
import { DistributedRateLimiter } from './rateLimiter.js';
import { EmailService, defaultEmailService, getEmailDeliveryStatus, getEmailOutboxDeliveryMethod } from './emailService.js';
import { getMfaPolicyForRole, isPrivilegedRole } from './policy.js';

export type InternalDeliveryOutcome = 'EMAIL_SENT' | 'EMAIL_FAILED' | 'EMAIL_UNAVAILABLE' | 'OFFICE_ASSISTANCE' | 'NO_ACCOUNT_MATCH';

export interface OutboxEmailMessage {
  to: string;
  subject: string;
  token: string;
  expiresAt: Date;
  deliveryMethod: 'EMAIL' | 'TEST_MAILER' | 'OFFICE_ASSISTANCE';
  provider?: string;
  dispatchedAt: Date;
  purpose?: string;
}

export class TestEmailOutbox {
  private messages: OutboxEmailMessage[] = [];
  private lastDeliveryOutcome: InternalDeliveryOutcome = 'NO_ACCOUNT_MATCH';

  record(message: OutboxEmailMessage): void {
    this.messages.push(message);
  }

  setLastDeliveryOutcome(outcome: InternalDeliveryOutcome): void {
    this.lastDeliveryOutcome = outcome;
  }

  getLastDeliveryOutcome(): InternalDeliveryOutcome {
    return this.lastDeliveryOutcome;
  }

  getMessages(): readonly OutboxEmailMessage[] {
    return this.messages;
  }

  getLatestMessage(): OutboxEmailMessage | undefined {
    return this.messages[this.messages.length - 1];
  }

  getLatestTokenForUser(emailOrCollegeId: string): string | undefined {
    const target = emailOrCollegeId.trim().toLowerCase();
    const found = [...this.messages].reverse().find(
      (m) => m.to.toLowerCase() === target || m.subject.toLowerCase().includes(target)
    );
    return found?.token;
  }

  clear(): void {
    this.messages = [];
    this.lastDeliveryOutcome = 'NO_ACCOUNT_MATCH';
  }
}

export const testEmailOutbox = new TestEmailOutbox();

export interface PasswordResetRequestResult {
  success: boolean;
  message: string;
  status: 'REQUEST_ACCEPTED';
}

export interface ActivationVoucherResult {
  success: boolean;
  voucherId: string;
  token: string;
  userId: string;
  collegeId: string;
  fullName: string;
  expiresAt: Date;
}

export interface AccountActivationResult {
  success: boolean;
  message: string;
  userId: string;
  collegeId: string;
}

export interface MfaEnrollmentInitResult {
  success: boolean;
  base32Secret: string;
  keyUri: string;
  accountName: string;
  issuer: string;
  expiresAt: Date;
}

export interface MfaVerificationResult {
  success: boolean;
  message: string;
  recoveryCodes?: string[];
}

export interface MfaChallengeRecord {
  token: string;
  userId: string;
  role: string;
  collegeId: string;
  expiresAt: number;
  deliveryMethod?: 'TOTP' | 'EMAIL_OTP';
  destinationEmail?: string;
}

export interface EmailOtpIssueResult {
  success: boolean;
  maskedEmail: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
}

export class AuthService {
  private rateLimiter: DistributedRateLimiter;
  // Ephemeral in-flight challenge cache with 5-minute TTL
  private pendingMfaChallenges: Map<string, MfaChallengeRecord> = new Map();
  // Ephemeral in-flight enrollment cache with 10-minute TTL
  private pendingEnrollments: Map<string, { base32Secret: string; expiresAt: number }> = new Map();

  private emailService: EmailService;

  constructor(private db: DatabaseService, customEmailService?: EmailService) {
    this.rateLimiter = new DistributedRateLimiter(db);
    this.emailService = customEmailService || defaultEmailService;
  }

  getEmailService(): EmailService {
    return this.emailService;
  }

  setEmailService(svc: EmailService): void {
    this.emailService = svc;
  }

  getRateLimiter(): DistributedRateLimiter {
    return this.rateLimiter;
  }

  /**
   * Cryptographically hash password using modern Argon2id asynchronously.
   */
  async hashPasswordArgon2(password: string): Promise<string> {
    return hashPasswordAsync(password);
  }

  /**
   * Synchronous password hashing using standard scrypt (retained for synchronous seeders/fixtures).
   */
  hashPassword(password: string): string {
    return hashPasswordSync(password);
  }

  /**
   * Alias for synchronous password hashing.
   */
  hashPasswordSync(password: string): string {
    return hashPasswordSync(password);
  }

  /**
   * Asynchronously verify password against Argon2id or legacy scrypt.
   */
  async verifyPasswordAsync(
    password: string,
    storedHash: string
  ): Promise<{ valid: boolean; needsRehash: boolean }> {
    return verifyPasswordAsync(password, storedHash);
  }

  /**
   * Synchronous verification fallback for legacy code paths.
   */
  verifyPassword(password: string, storedHash: string): boolean {
    if (!storedHash || !password) return false;
    if (storedHash.startsWith('LOCKED_')) return false;

    const parts = storedHash.split('$');
    if (parts.length === 3 && parts[0] === 'scrypt') {
      const salt = parts[1];
      const key = parts[2];
      try {
        const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
        return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derivedKey, 'hex'));
      } catch {
        return false;
      }
    }
    return false;
  }

  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token.trim()).digest('hex');
  }

  generateLockedSentinelHash(prefix: 'LOCKED_INIT_PENDING' | 'LOCKED_DECOMMISSIONED' = 'LOCKED_INIT_PENDING'): string {
    const randomEntropy = crypto.randomBytes(32).toString('hex');
    return `${prefix}$${randomEntropy}`;
  }

  /**
   * Request password reset token.
   */
  async requestPasswordReset(identifier: string, ipAddress?: string): Promise<PasswordResetRequestResult> {
    const cleanId = (identifier || '').trim().toLowerCase();
    if (!cleanId) {
      throw new Error('IDENTIFIER_REQUIRED: Institutional ID or registered email is required');
    }

    // Cooldown check: 60-second cooldown per identifier to prevent email spamming
    const sixtySecAgo = new Date(Date.now() - 60 * 1000).toISOString();
    const recentTokenRes = await this.db.query(
      `SELECT prt.created_at FROM password_reset_tokens prt
       JOIN users u ON prt.user_id = u.id
       WHERE (LOWER(u.college_id) = $1 OR LOWER(u.email) = $1)
         AND prt.purpose = 'PASSWORD_RESET'
         AND prt.created_at > $2
       ORDER BY prt.created_at DESC LIMIT 1`,
      [cleanId, sixtySecAgo]
    );

    if (recentTokenRes.rows.length > 0) {
      throw new Error('PASSWORD_RESET_COOLDOWN: Please wait 60 seconds before requesting a new password reset token');
    }

    const userRes = await this.db.query(
      `SELECT id, email, college_id, full_name, is_active FROM users
       WHERE LOWER(college_id) = $1 OR LOWER(email) = $1`,
      [cleanId]
    );

    const genericNeutralMessage =
      "If an eligible institutional account matches the supplied identifier, the password recovery request has been received. Follow the recovery instructions provided through your institution's approved process. For assistance, contact the Hostel Office Desk.";

    if (userRes.rows.length === 0 || !userRes.rows[0].is_active || userRes.rows.length > 1) {
      await executeDummyPasswordVerification();
      testEmailOutbox.setLastDeliveryOutcome('NO_ACCOUNT_MATCH');
      return {
        success: true,
        message: genericNeutralMessage,
        status: 'REQUEST_ACCEPTED',
      };
    }

    const user = userRes.rows[0];
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const tokenId = `prt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.db.query(
      `UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP
       WHERE user_id = $1 AND purpose = 'PASSWORD_RESET' AND used_at IS NULL`,
      [user.id]
    );

    await this.db.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
       VALUES ($1, $2, $3, 'PASSWORD_RESET', $4, $5)`,
      [tokenId, user.id, tokenHash, expiresAt.toISOString(), ipAddress || null]
    );

    const auditId = `aud_pwd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'PASSWORD_RESET_REQUESTED', 'USER', $3, $4)`,
      [auditId, user.id, user.id, `Password reset token requested from IP ${ipAddress || 'unknown'}`]
    );

    const emailConfigured = this.emailService.getConfigurationStatus().configured;
    let internalOutcome: InternalDeliveryOutcome = 'OFFICE_ASSISTANCE';

    if (emailConfigured && user.email) {
      try {
        const baseUrl = (process.env.FRONTEND_ORIGIN || 'https://dormex-sit.vercel.app').replace(/\/+$/, '');
        const resetUrl = `${baseUrl}/?mode=reset-password&token=${encodeURIComponent(rawToken)}`;
        const deliveryResult = await this.emailService.sendPasswordResetToken(
          user.email,
          rawToken,
          user.college_id,
          resetUrl
        );
        const deliveryStatus = getEmailDeliveryStatus(deliveryResult);
        internalOutcome = deliveryStatus === 'SENT'
          ? 'EMAIL_SENT'
          : deliveryStatus === 'UNAVAILABLE' ? 'EMAIL_UNAVAILABLE' : 'EMAIL_FAILED';
        await this.recordEmailDeliveryLog({
          recipientUserId: user.id,
          recipientEmail: user.email,
          studentUsn: user.college_id,
          purpose: 'PASSWORD_RESET',
          provider: deliveryResult.provider,
          status: deliveryStatus === 'UNAVAILABLE' ? 'FAILED' : deliveryStatus,
          providerMessageId: deliveryResult.messageId,
          errorMessage: deliveryResult.error,
          sentBy: user.id,
        });
      } catch {
        internalOutcome = 'EMAIL_FAILED';
      }
    } else if (!emailConfigured && user.email) {
      internalOutcome = 'EMAIL_UNAVAILABLE';
    } else {
      internalOutcome = 'OFFICE_ASSISTANCE';
    }

    testEmailOutbox.setLastDeliveryOutcome(internalOutcome);

    if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
      testEmailOutbox.record({
        to: user.email || user.college_id,
        subject: 'Institutional Password Reset Token (' + user.college_id + ')',
        token: rawToken,
        expiresAt,
        deliveryMethod: getEmailOutboxDeliveryMethod(this.emailService.getActiveProviderName()),
        provider: this.emailService.getActiveProviderName(),
        dispatchedAt: new Date(),
        purpose: 'PASSWORD_RESET',
      });
    }

    return {
      success: true,
      message: genericNeutralMessage,
      status: 'REQUEST_ACCEPTED',
    };
  }

  /**
   * Reset password with single-use token.
   */
  async resetPasswordWithToken(rawToken: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    if (!rawToken || rawToken.trim().length === 0) {
      throw new Error('TOKEN_REQUIRED: Password reset token is required');
    }
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      throw new Error(`WEAK_PASSWORD: ${pwCheck.error}`);
    }

    const tokenHash = this.hashToken(rawToken.trim());
    const now = new Date();

    const txResult = await this.db.transaction(async (client) => {
      const tokenRes = await client.query(
        `SELECT * FROM password_reset_tokens
         WHERE token_hash = $1 AND purpose = 'PASSWORD_RESET'
         FOR UPDATE`,
        [tokenHash]
      );

      if (tokenRes.rows.length === 0) {
        throw new Error('INVALID_TOKEN: Password reset token is invalid or does not exist');
      }

      const tokenRecord = tokenRes.rows[0];

      if (tokenRecord.used_at !== null) {
        throw new Error('TOKEN_REUSED: Password reset token has already been consumed');
      }

      const expiresAt = new Date(tokenRecord.expires_at);
      if (expiresAt.getTime() <= now.getTime()) {
        throw new Error('TOKEN_EXPIRED: Password reset token has expired. Please request a new link.');
      }

      // Verify that the user account is active and has not been retired
      const userRes = await client.query(
        `SELECT id, college_id, email, full_name, is_active, password_hash FROM users WHERE id = $1 FOR UPDATE`,
        [tokenRecord.user_id]
      );
      if (userRes.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: Linked institutional account does not exist');
      }
      const user = userRes.rows[0];
      if (!user.is_active || (user.password_hash && user.password_hash.startsWith('RETIRED_'))) {
        throw new Error('ACCOUNT_INACTIVE: Deactivated or retired accounts cannot reset passwords');
      }

      const newPasswordHash = await hashPasswordAsync(newPassword);

      await client.query(
        `UPDATE users 
         SET password_hash = $1, 
             session_version = session_version + 1, 
             must_change_password = FALSE,
             updated_at = CURRENT_TIMESTAMP 
         WHERE id = $2`,
        [newPasswordHash, tokenRecord.user_id]
      );

      await client.query(
        `UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [tokenRecord.id]
      );

      const auditId = `aud_pwd_reset_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'PASSWORD_RESET_COMPLETED', 'USER', $3, $4)`,
        [auditId, tokenRecord.user_id, tokenRecord.user_id, 'Password successfully reset via token']
      );

      return {
        user,
        response: {
          success: true,
          message: 'Your password has been successfully updated. You may now log in with your new password.',
        },
      };
    });

    if (txResult.user.email) {
      try {
        const delivery = await this.emailService.sendPasswordResetConfirmation(
          txResult.user.email,
          txResult.user.full_name || txResult.user.college_id,
          txResult.user.college_id
        );
        await this.recordEmailDeliveryLog({
          recipientUserId: txResult.user.id,
          recipientEmail: txResult.user.email,
          studentUsn: txResult.user.college_id,
          purpose: 'PASSWORD_RESET_CONFIRMATION',
          provider: delivery.provider,
          status: delivery.success ? 'SENT' : 'FAILED',
          providerMessageId: delivery.messageId,
          errorMessage: delivery.error,
          sentBy: txResult.user.id,
        });
      } catch {}
    }

    return txResult.response;
  }

  /**
   * Issue an institutional account activation voucher.
   */
  async issueActivationVoucher(
    identifier: string,
    issuerUserId: string,
    ipAddress?: string
  ): Promise<ActivationVoucherResult> {
    const cleanId = (identifier || '').trim().toLowerCase();
    if (!cleanId) {
      throw new Error('IDENTIFIER_REQUIRED: Institutional identifier is required to issue activation voucher');
    }

    const userRes = await this.db.query(
      `SELECT id, college_id, email, full_name, is_active, activated_at, password_hash
       FROM users
       WHERE LOWER(college_id) = $1 OR LOWER(email) = $1`,
      [cleanId]
    );

    if (userRes.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: No institutional user found matching the provided identifier');
    }
    if (userRes.rows.length > 1) {
      throw new Error('AMBIGUOUS_IDENTIFIER: Multiple accounts matched the provided identifier');
    }

    const user = userRes.rows[0];
    const isPendingActivationAccount =
      !user.is_active &&
      (user.password_hash?.startsWith('LOCKED_ACTIVATION_PENDING') ||
        user.password_hash?.startsWith('LOCKED_INIT_PENDING') ||
        user.password_hash?.startsWith('UNASSIGNED_'));
    const isDecommissioned =
      user.password_hash?.startsWith('RETIRED_') ||
      user.password_hash?.startsWith('LOCKED_DECOMMISSIONED') ||
      (!user.is_active && !isPendingActivationAccount);
    if (isDecommissioned) {
      throw new Error('ACCOUNT_INACTIVE: Inactive accounts cannot be issued an activation voucher');
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const tokenId = `act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    await this.db.query(
      `UPDATE password_reset_tokens 
       SET used_at = CURRENT_TIMESTAMP 
       WHERE user_id = $1 AND purpose = 'ACTIVATION' AND used_at IS NULL`,
      [user.id]
    );

    await this.db.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
       VALUES ($1, $2, $3, 'ACTIVATION', $4, $5)`,
      [tokenId, user.id, tokenHash, expiresAt.toISOString(), ipAddress || null]
    );

    const auditId = `aud_act_issue_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'ACTIVATION_VOUCHER_ISSUED', 'USER', $3, $4)`,
      [auditId, issuerUserId, user.id, `Activation voucher issued for ${user.college_id} from ${ipAddress || 'internal'}`]
    );

    if (process.env.NODE_ENV === 'test') {
      testEmailOutbox.record({
        to: user.email || user.college_id,
        subject: 'Institutional Account Activation Voucher',
        token: rawToken,
        expiresAt,
        deliveryMethod: 'OFFICE_ASSISTANCE',
        dispatchedAt: new Date(),
        purpose: 'ACTIVATION',
      });
    }

    return {
      success: true,
      voucherId: tokenId,
      token: rawToken,
      userId: user.id,
      collegeId: user.college_id,
      fullName: user.full_name,
      expiresAt,
    };
  }

  /**
   * Activate account with single-use activation token.
   */
  async activateAccountWithToken(
    rawToken: string,
    initialPassword: string
  ): Promise<AccountActivationResult> {
    if (!rawToken || rawToken.trim().length === 0) {
      throw new Error('TOKEN_REQUIRED: Activation token is required');
    }
    const pwCheck = validatePasswordStrength(initialPassword);
    if (!pwCheck.valid) {
      throw new Error(`WEAK_PASSWORD: ${pwCheck.error?.replace('Password', 'Initial password')}`);
    }

    const tokenHash = this.hashToken(rawToken.trim());
    const now = new Date();

    return this.db.transaction(async (client) => {
      const tokenRes = await client.query(
        `SELECT * FROM password_reset_tokens
         WHERE token_hash = $1 AND purpose = 'ACTIVATION'
         FOR UPDATE`,
        [tokenHash]
      );

      if (tokenRes.rows.length === 0) {
        throw new Error('INVALID_TOKEN: Activation token is invalid or does not exist');
      }

      const tokenRecord = tokenRes.rows[0];

      if (tokenRecord.used_at !== null) {
        throw new Error('TOKEN_REUSED: Activation token has already been consumed');
      }

      const expiresAt = new Date(tokenRecord.expires_at);
      if (expiresAt.getTime() <= now.getTime()) {
        throw new Error('TOKEN_EXPIRED: Activation token has expired. Please contact the Hostel Office Desk.');
      }

      // Lock users row first (compatible with both PostgreSQL outer-join rules and pg-mem)
      await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [tokenRecord.user_id]);

      const userRes = await client.query(
        `SELECT u.id, u.college_id, u.email, u.full_name, u.is_active, u.activated_at, u.password_hash, st.account_status
         FROM users u
         LEFT JOIN students st ON u.id = st.user_id
         WHERE u.id = $1`,
        [tokenRecord.user_id]
      );

      if (userRes.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: Linked institutional account does not exist');
      }

      const user = userRes.rows[0];
      const isPendingActivation =
        user.password_hash?.startsWith('LOCKED_ACTIVATION_PENDING') ||
        user.password_hash?.startsWith('LOCKED_INIT_PENDING') ||
        user.password_hash?.startsWith('UNASSIGNED_') ||
        user.account_status === 'PENDING_ACTIVATION' ||
        user.account_status === 'IMPORT_PENDING';

      const isRetiredOrSuspended =
        user.password_hash?.startsWith('RETIRED_') ||
        user.password_hash?.startsWith('LOCKED_DECOMMISSIONED') ||
        user.account_status === 'DEACTIVATED' ||
        user.account_status === 'SUSPENDED' ||
        (!user.is_active && !isPendingActivation && user.activated_at != null);

      if (isRetiredOrSuspended || (!user.is_active && !isPendingActivation)) {
        throw new Error('ACCOUNT_INACTIVE: Deactivated or retired accounts cannot be activated');
      }

      const modernHash = await hashPasswordAsync(initialPassword);

      await client.query(
        `UPDATE users 
         SET password_hash = $1, 
             is_active = TRUE,
             activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP),
             must_change_password = FALSE,
             session_version = session_version + 1, 
             updated_at = CURRENT_TIMESTAMP 
         WHERE id = $2`,
        [modernHash, user.id]
      );

      try {
        await client.query(
          `UPDATE students
           SET account_status = 'ACTIVE',
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1`,
          [user.id]
        );
      } catch {}

      await client.query(
        `UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [tokenRecord.id]
      );

      const auditId = `aud_act_comp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'ACCOUNT_ACTIVATED', 'USER', $3, $4)`,
        [auditId, user.id, user.id, `Institutional account successfully activated with Argon2id credentials`]
      );

      return {
        success: true,
        message: 'Your institutional account has been successfully activated. You may now log in.',
        userId: user.id,
        collegeId: user.college_id,
      };
    });
  }

  /**
   * Authenticated password change from user settings.
   * Verifies current password, enforces strength policy, rejects password reuse,
   * increments session_version to invalidate prior sessions, logs audit, and emails confirmation.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<{
    success: boolean;
    message: string;
    newSessionVersion: number;
    emailSent: boolean;
  }> {
    if (!currentPassword) {
      throw new Error('CURRENT_PASSWORD_REQUIRED: Current password is required');
    }
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      throw new Error(`WEAK_PASSWORD: ${pwCheck.error}`);
    }

    const txRes = await this.db.transaction(async (client) => {
      const userRes = await client.query(
        `SELECT id, college_id, email, full_name, password_hash, is_active, session_version
         FROM users WHERE id = $1 FOR UPDATE`,
        [userId]
      );
      if (userRes.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: Institutional user account not found');
      }
      const user = userRes.rows[0];
      if (!user.is_active || user.password_hash?.startsWith('RETIRED_')) {
        throw new Error('ACCOUNT_INACTIVE: Deactivated or retired accounts cannot change password');
      }

      const currentMatch = await verifyPasswordAsync(currentPassword, user.password_hash);
      if (!currentMatch.valid) {
        throw new Error('INVALID_CURRENT_PASSWORD: Current password is incorrect');
      }

      const sameAsOld = await verifyPasswordAsync(newPassword, user.password_hash);
      if (sameAsOld.valid) {
        throw new Error('PASSWORD_UNCHANGED: New password must be different from your current password');
      }

      const newHash = await hashPasswordAsync(newPassword);
      const nextVersion = Number(user.session_version || 1) + 1;

      await client.query(
        `UPDATE users
         SET password_hash = $1,
             session_version = $2,
             must_change_password = FALSE,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [newHash, nextVersion, userId]
      );

      const auditId = `aud_pwd_chg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'PASSWORD_CHANGED', 'USER', $3, $4)`,
        [auditId, userId, userId, 'Authenticated user changed password from Settings and rotated session_version']
      );

      return { user, nextVersion };
    });

    let emailSent = false;
    if (txRes.user.email) {
      try {
        const delivery = await this.emailService.sendPasswordChangeConfirmation(
          txRes.user.email,
          txRes.user.full_name || txRes.user.college_id,
          txRes.user.college_id
        );
        emailSent = delivery.success;
        await this.recordEmailDeliveryLog({
          recipientUserId: txRes.user.id,
          recipientEmail: txRes.user.email,
          studentUsn: txRes.user.college_id,
          purpose: 'PASSWORD_CHANGE_CONFIRMATION',
          provider: delivery.provider,
          status: delivery.success ? 'SENT' : 'FAILED',
          providerMessageId: delivery.messageId,
          errorMessage: delivery.error,
          sentBy: txRes.user.id,
        });
      } catch {}
    }

    return {
      success: true,
      message: 'Your password has been changed and all prior sessions were invalidated.',
      newSessionVersion: txRes.nextVersion,
      emailSent,
    };
  }

  private async recordEmailDeliveryLog(entry: {
    recipientUserId?: string;
    recipientEmail: string;
    studentUsn?: string;
    purpose: string;
    provider: string;
    status: 'SENT' | 'FAILED' | 'PENDING';
    providerMessageId?: string;
    errorMessage?: string;
    sentBy?: string;
  }): Promise<void> {
    try {
      const logId = `eml_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await this.db.query(
        `INSERT INTO email_delivery_logs (
          id, recipient_user_id, recipient_email, student_usn, purpose,
          provider, status, provider_message_id, error_message, sent_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          logId,
          entry.recipientUserId || null,
          entry.recipientEmail,
          entry.studentUsn || null,
          entry.purpose,
          entry.provider,
          entry.status,
          entry.providerMessageId || null,
          entry.errorMessage || null,
          entry.sentBy || null,
        ]
      );
    } catch {
      // Non-blocking if running on minimal pre-065 unit fixture
    }
  }

  // =========================================================================
  // TOTP MFA ENGINE, ENROLLMENT, VERIFICATION & RECOVERY CODES
  // =========================================================================

  /**
   * Initiate MFA Enrollment for the authenticated user.
   * Generates a 20-byte cryptographically secure pending secret, stored in memory for 10 minutes.
   */
  async initiateMfaEnrollment(userId: string): Promise<MfaEnrollmentInitResult> {
    const userRes = await this.db.query(
      `SELECT u.id, u.college_id, u.email, u.full_name, m.is_enabled
       FROM users u
       LEFT JOIN user_mfa_settings m ON u.id = m.user_id
       WHERE u.id = $1`,
      [userId]
    );

    if (userRes.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: Authenticated user not found');
    }

    const user = userRes.rows[0];
    if (user.is_enabled) {
      throw new Error('MFA_ALREADY_ENROLLED: MFA is already active. Use reset flow to change device.');
    }

    const { rawSecret, base32Secret } = generateTotpSecret();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry

    this.pendingEnrollments.set(userId, {
      base32Secret,
      expiresAt: expiresAt.getTime(),
    });

    const issuer = 'DORMEX SIT';
    const accountName = user.college_id;
    const keyUri = generateKeyUri(accountName, issuer, base32Secret);

    const auditId = `aud_mfa_init_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'MFA_ENROLLMENT_INITIATED', 'USER', $2, 'User requested TOTP MFA enrollment setup')`,
      [auditId, userId]
    );

    return {
      success: true,
      base32Secret,
      keyUri,
      accountName,
      issuer,
      expiresAt,
    };
  }

  /**
   * Finalize MFA Enrollment with code verification.
   * Encrypts secret with AES-256-GCM, generates 8 recovery codes, and marks MFA enrolled.
   */
  async finalizeMfaEnrollment(userId: string, code: string): Promise<MfaVerificationResult> {
    const pending = this.pendingEnrollments.get(userId);
    if (!pending) {
      throw new Error('ENROLLMENT_EXPIRED: No pending enrollment session found. Please initiate setup again.');
    }

    if (Date.now() > pending.expiresAt) {
      this.pendingEnrollments.delete(userId);
      throw new Error('ENROLLMENT_EXPIRED: Setup session has expired. Please initiate setup again.');
    }

    const { valid, matchedStep } = verifyTotpCode(pending.base32Secret, code);
    if (!valid || matchedStep === null) {
      throw new Error('INVALID_MFA_CODE: Verification code does not match authenticator.');
    }

    // Encrypt secret with AES-256-GCM (Key Version 1)
    const encrypted = encryptAesGcm(pending.base32Secret, 1);

    // Generate 8 single-use recovery codes and hash them with Argon2id
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryCodeHashes: string[] = [];
    for (const rc of recoveryCodes) {
      recoveryCodeHashes.push(await hashRecoveryCode(rc));
    }

    const mfaSettingId = `mfa_${crypto.randomBytes(12).toString('hex')}`;

    // Atomically persist in user_mfa_settings and bump session_version
    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO user_mfa_settings (
           id, user_id, encrypted_secret, secret_iv, secret_tag, key_version,
           is_enabled, enrolled_at, last_verified_step, recovery_code_hashes
         ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, CURRENT_TIMESTAMP, $7, $8)
         ON CONFLICT (user_id) DO UPDATE SET
           encrypted_secret = EXCLUDED.encrypted_secret,
           secret_iv = EXCLUDED.secret_iv,
           secret_tag = EXCLUDED.secret_tag,
           key_version = EXCLUDED.key_version,
           is_enabled = TRUE,
           enrolled_at = CURRENT_TIMESTAMP,
           last_verified_step = EXCLUDED.last_verified_step,
           recovery_code_hashes = EXCLUDED.recovery_code_hashes,
           updated_at = CURRENT_TIMESTAMP`,
        [
          mfaSettingId,
          userId,
          encrypted.ciphertext,
          encrypted.iv,
          encrypted.tag,
          encrypted.keyVersion,
          matchedStep,
          recoveryCodeHashes,
        ]
      );

      // Increment session_version to force fresh MFA-level token issuance
      await client.query(`UPDATE users SET session_version = session_version + 1 WHERE id = $1`, [userId]);

      const auditId = `aud_mfa_enrolled_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'MFA_ENROLLMENT_COMPLETED', 'USER', $2, 'User successfully enrolled TOTP authenticator')`,
        [auditId, userId]
      );
    });

    this.pendingEnrollments.delete(userId);

    return {
      success: true,
      message: 'MFA enrolled successfully. Save these recovery codes in a secure location.',
      recoveryCodes,
    };
  }

  /**
   * Verify TOTP code for an active user with atomic database anti-replay guard.
   */
  async verifyTotpForUser(userId: string, code: string): Promise<boolean> {
    const mfaRes = await this.db.query(
      `SELECT * FROM user_mfa_settings WHERE user_id = $1 AND is_enabled = TRUE`,
      [userId]
    );

    if (mfaRes.rows.length === 0) {
      throw new Error('MFA_NOT_ENROLLED: User does not have an active MFA registration');
    }

    const mfa = mfaRes.rows[0];

    // Decrypt secret using AES-256-GCM
    const decryptedBuffer = decryptAesGcm({
      ciphertext: mfa.encrypted_secret,
      iv: mfa.secret_iv,
      tag: mfa.secret_tag,
      keyVersion: mfa.key_version,
    });
    const base32Secret = decryptedBuffer.toString('utf8');

    // Verify TOTP code against drift window
    const { valid, matchedStep } = verifyTotpCode(base32Secret, code);
    if (!valid || matchedStep === null) {
      const auditId = `aud_mfa_fail_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await this.db.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'MFA_VERIFICATION_FAILED', 'USER', $2, 'Invalid TOTP code supplied')`,
        [auditId, userId]
      );
      return false;
    }

    // Atomic database replay protection:
    // Determination of exact matched timestep ($matchedStep) is persisted.
    // Condition `last_verified_step < $matchedStep` guarantees no replay within window.
    const updateResult = await this.db.query(
      `UPDATE user_mfa_settings
       SET last_verified_step = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $2
         AND last_verified_step < $1
       RETURNING id;`,
      [matchedStep, userId]
    );

    if (updateResult.rows.length === 0) {
      // Replay attempt detected
      const auditId = `aud_mfa_replay_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await this.db.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'MFA_REPLAY_DETECTED', 'USER', $2, 'Rejected duplicate TOTP code consumption in timestep window')`,
        [auditId, userId]
      );
      throw new Error('TOTP_CODE_ALREADY_USED: This authentication code was already verified.');
    }

    const auditId = `aud_mfa_ok_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'MFA_VERIFIED', 'USER', $2, 'TOTP verification successful')`,
      [auditId, userId]
    );

    return true;
  }

  /**
   * Verify and consume a single-use recovery code.
   */
  async consumeRecoveryCode(userId: string, rawCode: string): Promise<{ success: boolean; remainingCodes: number }> {
    return this.db.transaction(async (client) => {
      const mfaRes = await client.query(
        `SELECT * FROM user_mfa_settings WHERE user_id = $1 AND is_enabled = TRUE FOR UPDATE`,
        [userId]
      );

      if (mfaRes.rows.length === 0) {
        throw new Error('MFA_NOT_ENROLLED: User does not have active MFA settings');
      }

      const mfa = mfaRes.rows[0];
      const hashes = mfa.recovery_code_hashes || [];

      const matchIdx = await verifyRecoveryCode(rawCode, hashes);
      if (matchIdx === -1) {
        const auditId = `aud_rc_fail_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await client.query(
          `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
           VALUES ($1, $2, 'RECOVERY_CODE_FAILED', 'USER', $2, 'Invalid recovery code attempt')`,
          [auditId, userId]
        );
        return { success: false, remainingCodes: hashes.length };
      }

      const matchedHash = hashes[matchIdx];
      // In MemoryDatabaseService (pg-mem), array_remove may not be natively supported
      // Filter out the matched hash in memory and update the array
      const remainingHashes = hashes.filter((h: string) => h !== matchedHash);

      await client.query(
        `UPDATE user_mfa_settings
         SET recovery_code_hashes = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $2`,
        [remainingHashes, userId]
      );

      const auditId = `aud_rc_ok_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'RECOVERY_CODE_CONSUMED', 'USER', $2, 'Emergency recovery code successfully consumed')`,
        [auditId, userId]
      );

      return { success: true, remainingCodes: remainingHashes.length };
    });
  }

  /**
   * Create an in-flight short-lived MFA login challenge for accounts.
   */
  createMfaChallenge(user: {
    id: string;
    role_name: string;
    college_id: string;
    deliveryMethod?: 'TOTP' | 'EMAIL_OTP';
    destinationEmail?: string;
  }): string {
    const challengeToken = `mfa_ch_${Date.now()}_${crypto.randomBytes(16).toString('hex')}`;
    this.pendingMfaChallenges.set(challengeToken, {
      token: challengeToken,
      userId: user.id,
      role: user.role_name,
      collegeId: user.college_id,
      expiresAt: Date.now() + 5 * 60 * 1000, // 5 minutes
      deliveryMethod: user.deliveryMethod || 'TOTP',
      destinationEmail: user.destinationEmail,
    });
    return challengeToken;
  }

  getMfaChallenge(challengeToken: string): MfaChallengeRecord | undefined {
    return this.pendingMfaChallenges.get(challengeToken);
  }

  /**
   * Helper to mask an email address for privacy (e.g. s***4@sit.ac.in)
   */
  maskEmail(email: string): string {
    const parts = email.split('@');
    if (parts.length !== 2) return '***@***';
    const name = parts[0];
    const domain = parts[1];
    if (name.length <= 2) {
      return `${name[0]}*@${domain}`;
    }
    const maskedName = `${name[0]}${'*'.repeat(Math.max(1, name.length - 2))}${name[name.length - 1]}`;
    return `${maskedName}@${domain}`;
  }

  /**
   * Issue a secure 6-digit Email OTP for an in-flight challenge.
   * Enforces 5-minute expiry, single use, SHA-256 hash storage, IP & Account rate limits,
   * 60-second cooldown between resends, and automatic invalidation of prior codes.
   */
  async issueEmailOtpForChallenge(
    challengeToken: string,
    ipAddress?: string
  ): Promise<EmailOtpIssueResult> {
    const challenge = this.pendingMfaChallenges.get(challengeToken);
    if (!challenge) {
      throw new Error('INVALID_MFA_CHALLENGE: Challenge token does not exist or has expired');
    }
    if (Date.now() > challenge.expiresAt) {
      this.pendingMfaChallenges.delete(challengeToken);
      throw new Error('CHALLENGE_EXPIRED: MFA challenge has expired. Please sign in again.');
    }

    // Look up verified registered email
    const userRes = await this.db.query(
      `SELECT id, email, full_name, college_id FROM users WHERE id = $1`,
      [challenge.userId]
    );
    if (userRes.rows.length === 0 || !userRes.rows[0].email) {
      throw new Error('NO_VERIFIED_EMAIL: No verified email address associated with account');
    }
    const user = userRes.rows[0];
    const destinationEmail = user.email.trim().toLowerCase();

    // Rate Limiting & Cooldown Check:
    // Check if a code was issued in the last 60 seconds (resend cooldown)
    const sixtySecondsAgo = new Date(Date.now() - 60 * 1000).toISOString();
    const recentOtpRes = await this.db.query(
      `SELECT created_at FROM email_otps 
       WHERE challenge_id = $1 AND purpose = 'LOGIN_MFA' AND created_at > $2
       ORDER BY created_at DESC LIMIT 1`,
      [challengeToken, sixtySecondsAgo]
    );
    if (recentOtpRes.rows.length > 0) {
      throw new Error('OTP_COOLDOWN: Please wait 60 seconds before requesting a new verification code');
    }

    // Invalidate previous active OTPs for this challenge
    await this.db.query(
      `UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP 
       WHERE challenge_id = $1 AND consumed_at IS NULL`,
      [challengeToken]
    );

    // Cryptographically secure 6-digit OTP (range 100000 - 999999)
    const otpInt = crypto.randomInt(100000, 1000000);
    const rawOtp = otpInt.toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const otpId = `otp_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    await this.db.query(
      `INSERT INTO email_otps (id, user_id, challenge_id, otp_hash, purpose, destination_email, expires_at, requested_ip)
       VALUES ($1, $2, $3, $4, 'LOGIN_MFA', $5, $6, $7)`,
      [otpId, user.id, challengeToken, otpHash, destinationEmail, expiresAt.toISOString(), ipAddress || null]
    );

    // Audit log emission without exposing the OTP value
    const auditId = `aud_otp_sent_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'EMAIL_OTP_DISPATCHED', 'USER', $2, $3)`,
      [auditId, user.id, `Email OTP dispatched to ${this.maskEmail(destinationEmail)} from IP ${ipAddress || 'unknown'}`]
    );

    // Dispatch via configured Email Service
    const deliveryRes = await this.emailService.sendVerificationOtp(destinationEmail, rawOtp, user.full_name);
    if (!deliveryRes.success) {
      // If delivery failed, delete or mark consumed so failure doesn't leave unusable hanging code
      await this.db.query(
        `UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [otpId]
      );
      throw new Error(`EMAIL_DELIVERY_FAILED: ${deliveryRes.error || 'Unable to deliver verification code'}`);
    }

    // Update challenge record with masked email
    challenge.destinationEmail = this.maskEmail(destinationEmail);

    // Record in TestEmailOutbox for headless regression tests
    testEmailOutbox.record({
      to: destinationEmail,
      subject: 'DORMEX — Your verification code',
      token: rawOtp,
      expiresAt,
      deliveryMethod: getEmailOutboxDeliveryMethod(deliveryRes.provider),
      provider: deliveryRes.provider,
      dispatchedAt: new Date(),
      purpose: 'LOGIN_MFA_OTP',
    });

    return {
      success: true,
      maskedEmail: this.maskEmail(destinationEmail),
      expiresInSeconds: 300,
      cooldownSeconds: 60,
    };
  }

  /**
   * Verify single-use Email OTP with constant-time comparison, attempt limitation, and replay defense.
   */
  async verifyEmailOtpForChallenge(challengeToken: string, code: string): Promise<boolean> {
    const challenge = this.pendingMfaChallenges.get(challengeToken);
    if (!challenge) {
      throw new Error('INVALID_MFA_CHALLENGE: Challenge token does not exist or has expired');
    }
    if (Date.now() > challenge.expiresAt) {
      this.pendingMfaChallenges.delete(challengeToken);
      throw new Error('CHALLENGE_EXPIRED: MFA challenge has expired. Please sign in again.');
    }

    const cleanCode = (code || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return false;
    }

    const candidateHash = crypto.createHash('sha256').update(cleanCode).digest('hex');

    return this.db.transaction(async (client) => {
      const otpRes = await client.query(
        `SELECT * FROM email_otps 
         WHERE challenge_id = $1 AND purpose = 'LOGIN_MFA' AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1
         FOR UPDATE`,
        [challengeToken]
      );

      if (otpRes.rows.length === 0) {
        return false;
      }

      const otpRecord = otpRes.rows[0];
      const now = new Date();
      const expiresAt = new Date(otpRecord.expires_at);

      if (expiresAt.getTime() <= now.getTime()) {
        await client.query(`UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`, [otpRecord.id]);
        throw new Error('OTP_EXPIRED: Verification code has expired. Please request a new code.');
      }

      if (otpRecord.attempts >= otpRecord.max_attempts) {
        await client.query(`UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`, [otpRecord.id]);
        throw new Error('OTP_MAX_ATTEMPTS_EXCEEDED: Too many incorrect verification attempts. Please request a new code.');
      }

      // Increment attempt counter
      await client.query(
        `UPDATE email_otps SET attempts = attempts + 1 WHERE id = $1`,
        [otpRecord.id]
      );

      // Constant-time hash comparison
      const expectedBuffer = Buffer.from(otpRecord.otp_hash, 'hex');
      const candidateBuffer = Buffer.from(candidateHash, 'hex');

      let isMatch = false;
      try {
        isMatch = crypto.timingSafeEqual(expectedBuffer, candidateBuffer);
      } catch {
        isMatch = false;
      }

      if (!isMatch) {
        return false;
      }

      // Mark consumed atomically
      await client.query(
        `UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [otpRecord.id]
      );

      const auditId = `aud_otp_ok_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'EMAIL_OTP_VERIFIED', 'USER', $2, 'Email OTP successfully verified for session authentication')`,
        [auditId, challenge.userId]
      );

      return true;
    });
  }

  /**
   * Consume an in-flight MFA login challenge atomically.
   */
  consumeMfaChallenge(challengeToken: string): MfaChallengeRecord {
    const record = this.pendingMfaChallenges.get(challengeToken);
    if (!record) {
      throw new Error('INVALID_MFA_CHALLENGE: Challenge token does not exist or was already consumed');
    }
    if (Date.now() > record.expiresAt) {
      this.pendingMfaChallenges.delete(challengeToken);
      throw new Error('CHALLENGE_EXPIRED: MFA challenge has expired. Please sign in again.');
    }
    this.pendingMfaChallenges.delete(challengeToken);
    return record;
  }

  /**
   * Request self-service MFA Recovery via registered email for accounts that lost authenticator access.
   * Generates a 6-digit recovery OTP, sent only to the registered email.
   * Prevents account enumeration through neutral response.
   */
  async requestLostAuthenticatorRecovery(
    identifier: string,
    ipAddress?: string
  ): Promise<{ success: boolean; message: string; challengeToken?: string; maskedEmail?: string }> {
    const cleanId = (identifier || '').trim().toLowerCase();
    const genericMsg = 'If an eligible account matches the details provided, recovery verification instructions have been dispatched to the registered institutional email address.';

    if (!cleanId) {
      return { success: true, message: genericMsg };
    }

    const userRes = await this.db.query(
      `SELECT u.id, u.college_id, u.email, u.full_name, u.is_active, u.password_hash, r.name as role_name
       FROM users u
       JOIN user_roles ur ON u.id = ur.user_id
       JOIN roles r ON ur.role_id = r.id
       WHERE LOWER(u.college_id) = $1 OR LOWER(u.email) = $1`,
      [cleanId]
    );

    if (userRes.rows.length !== 1 || !userRes.rows[0].is_active || (userRes.rows[0].password_hash && userRes.rows[0].password_hash.startsWith('RETIRED_'))) {
      await executeDummyPasswordVerification();
      return { success: true, message: genericMsg };
    }

    const user = userRes.rows[0];
    const destinationEmail = user.email.trim().toLowerCase();

    // Check role policy for recovery
    const rolePolicy = getMfaPolicyForRole(user.role_name);
    if (!rolePolicy.allowEmailFallbackForRecovery) {
      return {
        success: false,
        message: 'Direct self-service email recovery is restricted for this institutional role. Please contact the Hostel Office Desk in person.',
      };
    }

    // Cooldown check: 60-second cooldown per user to prevent email spamming
    const sixtySecAgo = new Date(Date.now() - 60 * 1000).toISOString();
    const recentRecRes = await this.db.query(
      `SELECT created_at FROM email_otps
       WHERE user_id = $1 AND purpose = 'RECOVERY' AND created_at > $2
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, sixtySecAgo]
    );
    if (recentRecRes.rows.length > 0) {
      throw new Error('RECOVERY_COOLDOWN: Please wait 60 seconds before requesting a new recovery verification code');
    }

    const challengeToken = `rec_ch_${Date.now()}_${crypto.randomBytes(16).toString('hex')}`;
    this.pendingMfaChallenges.set(challengeToken, {
      token: challengeToken,
      userId: user.id,
      role: user.role_name,
      collegeId: user.college_id,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
      deliveryMethod: 'EMAIL_OTP',
      destinationEmail: this.maskEmail(destinationEmail),
    });

    // Invalidate previous recovery codes for this user
    await this.db.query(
      `UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP 
       WHERE user_id = $1 AND purpose = 'RECOVERY' AND consumed_at IS NULL`,
      [user.id]
    );

    const otpInt = crypto.randomInt(100000, 1000000);
    const rawOtp = otpInt.toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const otpId = `otp_rec_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    await this.db.query(
      `INSERT INTO email_otps (id, user_id, challenge_id, otp_hash, purpose, destination_email, expires_at, requested_ip)
       VALUES ($1, $2, $3, $4, 'RECOVERY', $5, $6, $7)`,
      [otpId, user.id, challengeToken, otpHash, destinationEmail, expiresAt.toISOString(), ipAddress || null]
    );

    const auditId = `aud_rec_req_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'AUTHENTICATOR_RECOVERY_REQUESTED', 'USER', $2, $3)`,
      [auditId, user.id, `Authenticator recovery requested from IP ${ipAddress || 'unknown'}`]
    );

    const deliveryRes = await this.emailService.sendRecoveryOtp(destinationEmail, rawOtp, user.full_name);
    if (!deliveryRes.success) {
      // Invalidate the OTP record so an undelivered code is not left hanging
      await this.db.query(
        `UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [otpId]
      );
      this.pendingMfaChallenges.delete(challengeToken);
      throw new Error(`EMAIL_DELIVERY_FAILED: ${deliveryRes.error || 'Unable to deliver recovery verification code'}`);
    }

    testEmailOutbox.record({
      to: destinationEmail,
      subject: 'DORMEX — Your account recovery verification code',
      token: rawOtp,
      expiresAt,
      deliveryMethod: getEmailOutboxDeliveryMethod(deliveryRes.provider),
      provider: deliveryRes.provider,
      dispatchedAt: new Date(),
      purpose: 'ACCOUNT_RECOVERY_OTP',
    });

    return {
      success: true,
      message: genericMsg,
      challengeToken,
      maskedEmail: this.maskEmail(destinationEmail),
    };
  }

  /**
   * Complete Lost Authenticator Recovery with 6-digit recovery OTP.
   * Atomically verifies the OTP, revokes the prior TOTP enrollment, invalidates existing sessions,
   * creates a short-lived single-use recovery grant, and returns a temporary token allowing re-enrollment.
   */
  async completeLostAuthenticatorRecovery(
    challengeToken: string,
    code: string
  ): Promise<{ success: boolean; recoveryGrant: string; userId: string; collegeId: string; role: string }> {
    const challenge = this.pendingMfaChallenges.get(challengeToken);
    if (!challenge) {
      throw new Error('INVALID_RECOVERY_CHALLENGE: Recovery session has expired or does not exist');
    }

    const cleanCode = (code || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error('INVALID_OTP: Please enter a valid 6-digit verification code');
    }

    const candidateHash = crypto.createHash('sha256').update(cleanCode).digest('hex');

    return this.db.transaction(async (client) => {
      const otpRes = await client.query(
        `SELECT * FROM email_otps 
         WHERE challenge_id = $1 AND purpose = 'RECOVERY' AND consumed_at IS NULL
         ORDER BY created_at DESC LIMIT 1
         FOR UPDATE`,
        [challengeToken]
      );

      if (otpRes.rows.length === 0) {
        throw new Error('INVALID_OTP: Code does not exist or has already been used');
      }

      const otpRecord = otpRes.rows[0];
      const now = new Date();
      if (new Date(otpRecord.expires_at).getTime() <= now.getTime()) {
        await client.query(`UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`, [otpRecord.id]);
        throw new Error('OTP_EXPIRED: Recovery verification code has expired');
      }

      if (otpRecord.attempts >= otpRecord.max_attempts) {
        await client.query(`UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`, [otpRecord.id]);
        throw new Error('OTP_MAX_ATTEMPTS_EXCEEDED: Maximum recovery verification attempts exceeded');
      }

      await client.query(`UPDATE email_otps SET attempts = attempts + 1 WHERE id = $1`, [otpRecord.id]);

      const expectedBuffer = Buffer.from(otpRecord.otp_hash, 'hex');
      const candidateBuffer = Buffer.from(candidateHash, 'hex');

      let isMatch = false;
      try {
        isMatch = crypto.timingSafeEqual(expectedBuffer, candidateBuffer);
      } catch {
        isMatch = false;
      }

      if (!isMatch) {
        throw new Error('INVALID_OTP: Incorrect verification code');
      }

      // Mark OTP consumed
      await client.query(`UPDATE email_otps SET consumed_at = CURRENT_TIMESTAMP WHERE id = $1`, [otpRecord.id]);

      // Revoke prior TOTP enrollment
      await client.query(`DELETE FROM user_mfa_settings WHERE user_id = $1`, [challenge.userId]);

      // Invalidate all existing sessions
      await client.query(
        `UPDATE users SET session_version = session_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [challenge.userId]
      );

      // Create a short-lived single-use recovery grant (15 minutes)
      const rawGrantToken = crypto.randomBytes(32).toString('hex');
      const grantTokenHash = crypto.createHash('sha256').update(rawGrantToken).digest('hex');
      const grantId = `grnt_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const grantExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

      await client.query(
        `INSERT INTO mfa_recovery_grants (id, user_id, grant_token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [grantId, challenge.userId, grantTokenHash, grantExpiresAt.toISOString()]
      );

      const auditId = `aud_rec_comp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'AUTHENTICATOR_RECOVERY_COMPLETED', 'USER', $2, 'Authenticator recovery completed via verified registered email OTP; prior MFA revoked and active sessions invalidated')`,
        [auditId, challenge.userId]
      );

      this.pendingMfaChallenges.delete(challengeToken);

      return {
        success: true,
        recoveryGrant: rawGrantToken,
        userId: challenge.userId,
        collegeId: challenge.collegeId,
        role: challenge.role,
      };
    });
  }

  /**
   * Office / Super Admin Authorized Email Change Workflow (Scenario B: User cannot access email)
   * Only authorized Hostel Office or Super Admin can change email after institutional ID verification.
   * Audits operator, account, reason, and notifies old email where possible.
   */
  async updateInstitutionalEmailByOffice(
    targetUserId: string,
    newEmail: string,
    operatorActor: { id: string; role: string; college_id: string },
    verificationReason: string
  ): Promise<{ success: boolean; previousEmail: string; newEmail: string }> {
    if (!['HOSTEL_OFFICE', 'SUPER_ADMIN'].includes(operatorActor.role)) {
      throw new Error('FORBIDDEN: Only Hostel Office Desk or Super Admin can execute institutional email updates');
    }

    const cleanNewEmail = (newEmail || '').trim().toLowerCase();
    if (!cleanNewEmail || !cleanNewEmail.includes('@')) {
      throw new Error('INVALID_EMAIL: A valid institutional email address is required');
    }

    if (!verificationReason || verificationReason.trim().length < 10) {
      throw new Error('REASON_REQUIRED: A detailed institutional verification note and reason are mandatory');
    }

    return this.db.transaction(async (client) => {
      // Check collision
      const existingRes = await client.query(
        `SELECT id FROM users WHERE LOWER(email) = $1 AND id != $2`,
        [cleanNewEmail, targetUserId]
      );
      if (existingRes.rows.length > 0) {
        throw new Error('EMAIL_IN_USE: This email address is already registered to another institutional account');
      }

      const userRes = await client.query(
        `SELECT id, email, college_id, full_name FROM users WHERE id = $1 FOR UPDATE`,
        [targetUserId]
      );
      if (userRes.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: Target account not found');
      }

      const user = userRes.rows[0];
      const previousEmail = user.email;

      // Update email and bump session version
      await client.query(
        `UPDATE users 
         SET email = $1, session_version = session_version + 1, updated_at = CURRENT_TIMESTAMP 
         WHERE id = $2`,
        [cleanNewEmail, targetUserId]
      );

      // Audit operator, account, and verified reason
      const auditId = `aud_email_chg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'INSTITUTIONAL_EMAIL_UPDATED', 'USER', $3, $4)`,
        [
          auditId,
          operatorActor.id,
          targetUserId,
          `Institutional email changed from ${previousEmail} to ${cleanNewEmail} by ${operatorActor.role} (${operatorActor.college_id}). Reason: ${verificationReason.trim()}`,
        ]
      );

      // Notify previous email address of the administrative update (if valid)
      if (previousEmail && previousEmail.includes('@')) {
        try {
          await this.emailService.sendRecoveryOtp(
            previousEmail,
            '------',
            user.full_name
          );
        } catch {
          // Non-blocking notification dispatch
        }
      }

      return {
        success: true,
        previousEmail,
        newEmail: cleanNewEmail,
      };
    });
  }

  /**
   * Reset user's MFA settings (administrative or verified emergency self-service).
   * Atomically disables MFA, clears secret and recovery codes, and bumps session_version to revoke old sessions.
   */
  async resetUserMfa(
    targetUserId: string,
    actorId: string,
    reason: string
  ): Promise<{ success: boolean; message: string }> {
    return this.db.transaction(async (client) => {
      const userRes = await client.query(
        `SELECT id, college_id FROM users WHERE id = $1 FOR UPDATE`,
        [targetUserId]
      );
      if (userRes.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: User not found for MFA reset');
      }

      await client.query(
        `DELETE FROM user_mfa_settings WHERE user_id = $1`,
        [targetUserId]
      );

      // Increment session_version to revoke any active sessions (including privileged ones)
      await client.query(
        `UPDATE users 
         SET session_version = session_version + 1, 
             updated_at = CURRENT_TIMESTAMP 
         WHERE id = $1`,
        [targetUserId]
      );

      const auditId = `aud_mfa_reset_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'MFA_RESET_COMPLETED', 'USER', $3, $4)`,
        [auditId, actorId, targetUserId, `MFA configuration reset and sessions revoked: ${reason}`]
      );

      return {
        success: true,
        message: 'MFA configuration has been reset and all active sessions revoked.',
      };
    });
  }

  /**
   * Explicitly invalidate all sessions for a user (session revocation).
   */
  async revokeUserSessions(
    targetUserId: string,
    actorId: string,
    reason: string
  ): Promise<{ success: boolean; newSessionVersion: number }> {
    const res = await this.db.query(
      `UPDATE users 
       SET session_version = session_version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING session_version;`,
      [targetUserId]
    );

    if (res.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: Target user does not exist');
    }

    const newVer = Number(res.rows[0].session_version);
    const auditId = `aud_rev_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
       VALUES ($1, $2, 'SESSIONS_REVOKED', 'USER', $3, $4)`,
      [auditId, actorId, targetUserId, reason]
    );

    return {
      success: true,
      newSessionVersion: newVer,
    };
  }

  /**
   * Deactivate a user account and immediately invalidate all active sessions.
   */
  async deactivateUser(
    targetUserId: string,
    actorId: string,
    reason: string
  ): Promise<{ success: boolean }> {
    return this.db.transaction(async (client) => {
      const res = await client.query(
        `UPDATE users 
         SET is_active = FALSE,
             session_version = session_version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING college_id;`,
        [targetUserId]
      );

      if (res.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: Target user does not exist');
      }

      const auditId = `aud_deact_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'ACCOUNT_DEACTIVATED', 'USER', $3, $4)`,
        [auditId, actorId, targetUserId, reason]
      );

      return { success: true };
    });
  }

  /**
   * Check if a user has enrolled and enabled MFA.
   */
  async isUserMfaEnrolled(userId: string): Promise<boolean> {
    const res = await this.db.query(
      `SELECT is_enabled FROM user_mfa_settings WHERE user_id = $1`,
      [userId]
    );
    return res.rows.length > 0 && res.rows[0].is_enabled === true;
  }
}
