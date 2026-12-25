import crypto from 'crypto';
import nodemailer from 'nodemailer';

export interface EmailDeliveryPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  purpose?: string;
}

export interface EmailDeliveryResult {
  success: boolean;
  messageId?: string;
  error?: string;
  provider: string;
}

/**
 * Replaceable Email Service Interface
 */
export interface EmailServiceProvider {
  readonly name: string;
  sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult>;
}

export interface EmailProviderConfiguration {
  provider: 'SMTP_GATEWAY' | 'RESEND' | 'TEST_IN_MEMORY' | 'UNAVAILABLE';
  configured: boolean;
}

function hasConfiguredResendKey(env: NodeJS.ProcessEnv): boolean {
  const key = env.RESEND_API_KEY?.trim();
  return Boolean(key && !key.includes('your_') && !key.includes('mock'));
}

function hasConfiguredSmtp(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.SMTP_HOST?.trim() && env.SMTP_USER?.trim() && env.SMTP_PASS?.trim());
}

export function resolveEmailProviderConfiguration(env: NodeJS.ProcessEnv = process.env): EmailProviderConfiguration {
  const isTestEnv = env.NODE_ENV === 'test' || env.VITEST === 'true';
  if (isTestEnv) return { provider: 'TEST_IN_MEMORY', configured: true };

  const explicitProvider = (env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const smtpConfigured = hasConfiguredSmtp(env);
  const resendConfigured = hasConfiguredResendKey(env);
  const smtpPartiallyConfigured = Boolean(env.SMTP_HOST?.trim() || env.SMTP_USER?.trim() || env.SMTP_PASS?.trim());

  if (explicitProvider === 'smtp') {
    return smtpConfigured
      ? { provider: 'SMTP_GATEWAY', configured: true }
      : { provider: 'UNAVAILABLE', configured: false };
  }
  if (explicitProvider === 'resend') {
    return resendConfigured
      ? { provider: 'RESEND', configured: true }
      : { provider: 'UNAVAILABLE', configured: false };
  }
  if (explicitProvider) return { provider: 'UNAVAILABLE', configured: false };

  if (smtpConfigured) return { provider: 'SMTP_GATEWAY', configured: true };
  if (resendConfigured) return { provider: 'RESEND', configured: true };
  if (smtpPartiallyConfigured) return { provider: 'UNAVAILABLE', configured: false };

  const appEnv = (env.DORMEX_APP_ENV || env.NODE_ENV || '').trim().toLowerCase();
  return appEnv === 'production' || appEnv === 'staging'
    ? { provider: 'UNAVAILABLE', configured: false }
    : { provider: 'TEST_IN_MEMORY', configured: true };
}

export function getEmailDeliveryStatus(result: EmailDeliveryResult): 'SENT' | 'FAILED' | 'UNAVAILABLE' {
  if (result.success) return 'SENT';
  return result.provider === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'FAILED';
}

export function getEmailOutboxDeliveryMethod(provider: string): 'EMAIL' | 'TEST_MAILER' {
  return provider === 'TEST_IN_MEMORY' ? 'TEST_MAILER' : 'EMAIL';
}

/**
 * Fallback / Test Email Service Provider
 * Records emails in-memory for testing and non-production local development without credentials.
 */
export class TestEmailProvider implements EmailServiceProvider {
  readonly name = 'TEST_IN_MEMORY';

  async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
    if (process.env.SIMULATE_SMTP_FAILURE === 'true') {
      return {
        success: false,
        error: 'SIMULATED_SMTP_DELIVERY_FAILURE',
        provider: this.name,
      };
    }
    const messageId = `msg_test_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    return {
      success: true,
      messageId,
      provider: this.name,
    };
  }
}

class UnavailableEmailProvider implements EmailServiceProvider {
  readonly name = 'UNAVAILABLE';

  async sendEmail(): Promise<EmailDeliveryResult> {
    return {
      success: false,
      error: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      provider: this.name,
    };
  }
}

/**
 * Resend Email Service Provider
 * Integrates Resend HTTP API (generous free development tier of 100 emails/day, 3,000/month).
 */
export class ResendEmailProvider implements EmailServiceProvider {
  readonly name = 'RESEND';

  constructor(
    private apiKey: string,
    private fromAddress: string = 'DORMEX SIT <onboarding@resend.dev>',
    private recipientAllowlist: string[] = [],
    private isRestricted: boolean = false
  ) {}

  async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
    if (!this.apiKey) {
      return {
        success: false,
        error: 'RESEND_API_KEY_MISSING: Provider not configured',
        provider: this.name,
      };
    }

    // Staging and Restricted recipient protection:
    // When delivery is restricted (e.g. staging), emails are blocked by default unless an allowlist is provided
    // and the recipient matches an allowlisted address or domain.
    const cleanTo = payload.to.trim().toLowerCase();
    if (this.isRestricted) {
      if (this.recipientAllowlist.length === 0) {
        return {
          success: false,
          error: `RECIPIENT_RESTRICTED: Email delivery to '${payload.to}' blocked because staging allowlist is empty (disabled by default)`,
          provider: this.name,
        };
      }
      const isAllowed = this.recipientAllowlist.some(pattern => {
        if (pattern.startsWith('@')) {
          return cleanTo.endsWith(pattern);
        }
        return cleanTo === pattern;
      });
      if (!isAllowed) {
        return {
          success: false,
          error: `RECIPIENT_RESTRICTED: Email delivery to '${payload.to}' blocked by staging environment policy`,
          provider: this.name,
        };
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second delivery timeout

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.fromAddress,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errorDetail = (data as any)?.message || `HTTP ${response.status}`;
        return {
          success: false,
          error: `RESEND_API_ERROR: ${errorDetail}`,
          provider: this.name,
        };
      }

      return {
        success: true,
        messageId: (data as any)?.id,
        provider: this.name,
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isTimeout = err?.name === 'AbortError';
      return {
        success: false,
        error: isTimeout ? 'DELIVERY_TIMEOUT: Resend API timed out' : `DELIVERY_FAILED: ${err?.message || 'Network error'}`,
        provider: this.name,
      };
    }
  }
}

/**
 * Standard SMTP Provider Adapter (e.g. Brevo, SendGrid, Mailgun, Amazon SES or Institutional Exchange/Postfix)
 * Uses standard HTTP or environment-configured SMTP gateway.
 */
export class StandardSmtpEmailProvider implements EmailServiceProvider {
  readonly name = 'SMTP_GATEWAY';

  constructor(
    private host: string,
    private port: number,
    private user: string,
    private pass: string,
    private fromAddress: string,
    private secure = false
  ) {}

  async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
    if (process.env.SIMULATE_SMTP_FAILURE === 'true') {
      return {
        success: false,
        error: 'SIMULATED_SMTP_DELIVERY_FAILURE',
        provider: this.name,
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: this.host,
        port: this.port,
        secure: this.secure,
        auth: {
          user: this.user,
          pass: this.pass,
        },
      });

      const info = await transporter.sendMail({
        from: this.fromAddress || this.user,
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      });

      return {
        success: true,
        messageId: info.messageId || `msg_smtp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        provider: this.name,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'SMTP_DELIVERY_FAILED',
        provider: this.name,
      };
    }
  }
}

/**
 * Unified Email Service
 * Resolves active provider according to environment variables and dispatches cleanly.
 */
export class EmailService {
  private activeProvider: EmailServiceProvider;
  private configurationStatus: EmailProviderConfiguration;

  constructor(customProvider?: EmailServiceProvider, env: NodeJS.ProcessEnv = process.env) {
    if (customProvider) {
      this.activeProvider = customProvider;
      this.configurationStatus = { provider: customProvider.name as EmailProviderConfiguration['provider'], configured: true };
      return;
    }

    const selection = resolveEmailProviderConfiguration(env);
    this.configurationStatus = selection;
    const resendApiKey = env.RESEND_API_KEY?.trim();
    const smtpHost = env.SMTP_HOST?.trim();
    const smtpUser = env.SMTP_USER?.trim();
    const smtpPass = env.SMTP_PASS?.trim();
    const smtpSecure = env.SMTP_SECURE === 'true';
    const smtpFrom = (env.SMTP_FROM_EMAIL || env.SMTP_FROM || smtpUser || '').trim();

    if (selection.provider === 'TEST_IN_MEMORY') {
      this.activeProvider = new TestEmailProvider();
      return;
    }
    if (selection.provider === 'SMTP_GATEWAY') {
      this.activeProvider = new StandardSmtpEmailProvider(
        smtpHost!,
        parseInt(env.SMTP_PORT || '587', 10),
        smtpUser!,
        smtpPass!,
        smtpFrom || smtpUser!,
        smtpSecure
      );
      return;
    }

    if (selection.provider === 'RESEND') {
      const fromAddr = env.EMAIL_FROM || 'DORMEX SIT <onboarding@resend.dev>';
      const isRestricted = env.DORMEX_APP_ENV === 'staging' || env.RESTRICT_EMAIL_DELIVERY === 'true';
      const allowlist = (env.STAGING_EMAIL_ALLOWLIST || env.EMAIL_RECIPIENT_ALLOWLIST || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
      this.activeProvider = new ResendEmailProvider(resendApiKey!, fromAddr, allowlist, isRestricted);
    } else {
      this.activeProvider = new UnavailableEmailProvider();
    }
  }

  getActiveProviderName(): string {
    return this.activeProvider.name;
  }

  getConfigurationStatus(): EmailProviderConfiguration {
    return { ...this.configurationStatus, provider: this.activeProvider.name as EmailProviderConfiguration['provider'] };
  }

  setActiveProvider(provider: EmailServiceProvider): void {
    this.activeProvider = provider;
    this.configurationStatus = {
      provider: provider.name as EmailProviderConfiguration['provider'],
      configured: provider.name !== 'UNAVAILABLE',
    };
  }

  async sendVerificationOtp(toEmail: string, otpCode: string, studentName?: string): Promise<EmailDeliveryResult> {
    const { html, text } = generateVerificationOtpTemplate(otpCode, studentName);
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: 'DORMEX — Your verification code',
      html,
      text,
      purpose: 'LOGIN_MFA_OTP',
    });
  }

  async sendRecoveryOtp(toEmail: string, otpCode: string, studentName?: string): Promise<EmailDeliveryResult> {
    const { html, text } = generateRecoveryOtpTemplate(otpCode, studentName);
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: 'DORMEX — Your account recovery verification code',
      html,
      text,
      purpose: 'ACCOUNT_RECOVERY_OTP',
    });
  }

  async sendPasswordResetToken(
    toEmail: string,
    rawToken: string,
    userCollegeId: string,
    resetUrl?: string
  ): Promise<EmailDeliveryResult> {
    const safeUrl = resetUrl ? escapeHtml(resetUrl) : '';
    const safeUsn = escapeHtml(userCollegeId);
    const safeToken = escapeHtml(rawToken);
    const linkLineText = resetUrl ? `\nReset link:\n${resetUrl}\n` : '';
    const text = `Siddaganga Institute of Technology, Tumakuru\nDORMEX Hostel Residency Portal\n\nPassword reset was requested for account ${userCollegeId}.${linkLineText}\nYour single-use reset token:\n${rawToken}\n\nThis token expires in 15 minutes. If you did not request this, contact the Hostel Office Desk immediately.`;
    const linkHtml = resetUrl
      ? `<p style="margin: 18px 0;"><a href="${safeUrl}" style="display:inline-block;padding:12px 22px;background:#2C8279;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px;">Reset DORMEX Password</a></p>`
      : '';
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #203653; margin-top: 0;">DORMEX Password Recovery</h2>
        <p style="color: #627084; font-size: 14px;">Siddaganga Institute of Technology, Tumakuru</p>
        <p style="font-size: 14px; color: #203653;">A password reset was requested for account <strong>${safeUsn}</strong>.</p>
        ${linkHtml}
        <p style="font-size: 12px; color: #627084;">Or paste this single-use reset token into the recovery screen:</p>
        <div style="background: #F0F4F6; padding: 14px; border-radius: 8px; font-family: monospace; font-size: 14px; word-break: break-all; margin: 12px 0;">
          ${safeToken}
        </div>
        <p style="font-size: 12px; color: #C93B3B;"><strong>Security Notice:</strong> This token is valid for 15 minutes and can only be used once. Never share it with anyone.</p>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: 'DORMEX — Password Reset Instructions',
      html,
      text,
      purpose: 'PASSWORD_RESET',
    });
  }

  async sendAccountActivationEmail(
    toEmail: string,
    activationUrl: string,
    fullName: string,
    usn: string
  ): Promise<EmailDeliveryResult> {
    const safeName = escapeHtml(fullName || usn);
    const safeUsn = escapeHtml(usn);
    const safeUrl = escapeHtml(activationUrl);
    const text = `Hello ${fullName || usn},\n\nYour DORMEX Hostel Residency account for Siddaganga Institute of Technology (${usn}) has been prepared by the Hostel Office.\n\nActivate your account and set your personal password using the single-use link below (expires in 48 hours):\n${activationUrl}\n\nIf you did not expect this message, contact the SIT Hostel Office.`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #E2E6E8; border-radius: 14px; overflow: hidden; background: #ffffff;">
        <div style="background: #203653; padding: 20px 24px;">
          <h1 style="color: #ffffff; margin: 0; font-size: 19px;">DORMEX &mdash; SIT Hostel Portal</h1>
          <p style="color: #B7C6D8; margin: 4px 0 0 0; font-size: 12px;">Siddaganga Institute of Technology, Tumakuru</p>
        </div>
        <div style="padding: 24px; color: #263345;">
          <p style="margin-top: 0; font-size: 14px;">Hello <strong>${safeName}</strong>,</p>
          <p style="font-size: 14px; line-height: 1.5; color: #627084;">Your institutional hostel portal account for USN <strong style="font-family: monospace; color: #203653;">${safeUsn}</strong> is ready for activation. Click the button below to choose your own secure password.</p>
          <p style="margin: 22px 0; text-align: center;">
            <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;background:#2C8279;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px;">Activate Account &amp; Set Password</a>
          </p>
          <p style="font-size: 12px; color: #627084;">This activation link expires in <strong>48 hours</strong> and can only be used once. Do not share this link with anyone.</p>
        </div>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: `DORMEX SIT — Activate your hostel portal account (${usn})`,
      html,
      text,
      purpose: 'ACCOUNT_ACTIVATION',
    });
  }

  async sendPasswordResetConfirmation(toEmail: string, fullName: string, usn: string): Promise<EmailDeliveryResult> {
    const safeName = escapeHtml(fullName || usn);
    const safeUsn = escapeHtml(usn);
    const text = `Hello ${fullName || usn},\n\nYour DORMEX password for ${usn} was reset successfully and prior sessions were revoked. If you did not perform this change, contact the SIT Hostel Office immediately.`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #203653; margin-top: 0;">Password Reset Confirmed</h2>
        <p style="font-size: 14px; color: #263345;">Hello <strong>${safeName}</strong>, the password for institutional account <strong style="font-family: monospace;">${safeUsn}</strong> has been reset and previous sessions were revoked.</p>
        <p style="font-size: 12px; color: #C93B3B;">If you did not perform this change, contact the SIT Hostel Office immediately.</p>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: 'DORMEX — Password Reset Confirmation',
      html,
      text,
      purpose: 'PASSWORD_RESET_CONFIRMATION',
    });
  }

  async sendPasswordChangeConfirmation(toEmail: string, fullName: string, usn: string): Promise<EmailDeliveryResult> {
    const safeName = escapeHtml(fullName || usn);
    const safeUsn = escapeHtml(usn);
    const text = `Hello ${fullName || usn},\n\nYour DORMEX password for ${usn} was changed successfully. Other active sessions were invalidated. If you did not perform this change, contact the SIT Hostel Office immediately.`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #203653; margin-top: 0;">Password Changed Successfully</h2>
        <p style="font-size: 14px; color: #263345;">Hello <strong>${safeName}</strong>, the password for institutional account <strong style="font-family: monospace;">${safeUsn}</strong> was updated from Settings and prior sessions were invalidated.</p>
        <p style="font-size: 12px; color: #C93B3B;">If you did not perform this change, contact the SIT Hostel Office immediately.</p>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: 'DORMEX — Password Change Confirmation',
      html,
      text,
      purpose: 'PASSWORD_CHANGE_CONFIRMATION',
    });
  }

  async sendAllocationConfirmationEmail(
    toEmail: string,
    details: { fullName: string; usn: string; buildingName: string; roomNumber: string; seatLabel: string }
  ): Promise<EmailDeliveryResult> {
    const safeName = escapeHtml(details.fullName || details.usn);
    const text = `Hello ${details.fullName || details.usn},\n\nYour hostel allocation at Siddaganga Institute of Technology is confirmed.\nBuilding: ${details.buildingName}\nRoom: ${details.roomNumber}\nBed / Seat: ${details.seatLabel}`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #016A62; margin-top: 0;">Hostel Seat Allocation Confirmed</h2>
        <p style="font-size: 14px; color: #263345;">Hello <strong>${safeName}</strong> (${escapeHtml(details.usn)}), your hostel room allocation has been confirmed:</p>
        <ul style="font-size: 14px; color: #203653;">
          <li><strong>Building:</strong> ${escapeHtml(details.buildingName)}</li>
          <li><strong>Room:</strong> ${escapeHtml(details.roomNumber)}</li>
          <li><strong>Seat / Bed:</strong> ${escapeHtml(details.seatLabel)}</li>
        </ul>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: `DORMEX — Hostel Allocation Confirmed (Room ${details.roomNumber})`,
      html,
      text,
      purpose: 'ALLOCATION_CONFIRMED',
    });
  }

  async sendRoommateInvitationEmail(
    toEmail: string,
    details: { inviteeName: string; leaderName: string; roomNumber: string; buildingName: string }
  ): Promise<EmailDeliveryResult> {
    const text = `Hello ${details.inviteeName},\n\n${details.leaderName} has invited you to join a roommate group for Room ${details.roomNumber} (${details.buildingName}). Sign in to your DORMEX student portal to accept or decline.`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #203653; margin-top: 0;">Roommate Group Invitation</h2>
        <p style="font-size: 14px; color: #263345;">Hello <strong>${escapeHtml(details.inviteeName)}</strong>, <strong>${escapeHtml(details.leaderName)}</strong> invited you to Room <strong>${escapeHtml(details.roomNumber)}</strong> (${escapeHtml(details.buildingName)}). Sign in to DORMEX to accept or decline.</p>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: `DORMEX — Roommate Invitation for Room ${details.roomNumber}`,
      html,
      text,
      purpose: 'ROOMMATE_INVITATION',
    });
  }

  async sendRoommateResponseEmail(
    toEmail: string,
    details: { leaderName: string; inviteeName: string; accepted: boolean; roomNumber: string; seatLabel?: string }
  ): Promise<EmailDeliveryResult> {
    const verb = details.accepted ? 'accepted' : 'declined';
    const seatSuffix = details.accepted && details.seatLabel ? ` Assigned Bed: ${details.seatLabel}.` : '';
    const text = `Hello ${details.leaderName},\n\n${details.inviteeName} has ${verb} your roommate invitation for Room ${details.roomNumber}.${seatSuffix}`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #203653; margin-top: 0;">Roommate Invitation ${details.accepted ? 'Accepted' : 'Declined'}</h2>
        <p style="font-size: 14px; color: #263345;">Hello <strong>${escapeHtml(details.leaderName)}</strong>, <strong>${escapeHtml(details.inviteeName)}</strong> has ${verb} your invitation for Room <strong>${escapeHtml(details.roomNumber)}</strong>.${escapeHtml(seatSuffix)}</p>
      </div>
    `;
    return this.activeProvider.sendEmail({
      to: toEmail,
      subject: `DORMEX — Roommate Invitation ${details.accepted ? 'Accepted' : 'Declined'}`,
      html,
      text,
      purpose: 'ROOMMATE_RESPONSE',
    });
  }
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Professional HTML & Text Email Templates with Institutional Branding
 */
export function generateVerificationOtpTemplate(otpCode: string, recipientName?: string): { html: string; text: string } {
  const greeting = recipientName ? `Hello ${recipientName},` : 'Hello,';
  const text = `
${greeting}

Your DORMEX verification code is: ${otpCode}

This code will expire in 5 minutes.

Security Notice:
Do not share this code with anyone. DORMEX administrators and SIT staff will never ask for your verification code.

Institution:
Siddaganga Institute of Technology, Tumakuru
DORMEX Hostel Residence Allocation & Administration Platform
`.trim();

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>DORMEX — Your verification code</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F7F6F1; margin: 0; padding: 24px;">
  <div style="max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 14px; border: 1px solid #E2E6E8; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
    <div style="background: #203653; padding: 20px 24px; text-align: left;">
      <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.5px;">DORMEX</h1>
      <p style="color: #B7C6D8; margin: 4px 0 0 0; font-size: 12px;">Siddaganga Institute of Technology, Tumakuru</p>
    </div>
    <div style="padding: 28px 24px; color: #263345;">
      <p style="margin-top: 0; font-size: 14px; font-weight: 600;">${greeting}</p>
      <p style="font-size: 14px; line-height: 1.5; color: #627084;">Use the following single-use verification code to complete your institutional sign in to the residency portal:</p>
      
      <div style="margin: 24px 0; text-align: center;">
        <div style="display: inline-block; padding: 14px 28px; background: #E7F2ED; border: 1px solid #A8D5C2; border-radius: 10px; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #016A62; font-family: monospace;">
          ${otpCode}
        </div>
        <p style="font-size: 12px; color: #627084; margin-top: 8px;">Valid for <strong>5 minutes</strong></p>
      </div>

      <div style="background: #FAF4E6; border-left: 4px solid #9C7A2E; padding: 12px 16px; border-radius: 4px; margin: 20px 0;">
        <p style="margin: 0; font-size: 12px; color: #7A5B14; line-height: 1.4;">
          <strong>Security Warning:</strong> Never share this code with anyone. DORMEX wardens and SIT IT staff will never ask for your verification code.
        </p>
      </div>

      <p style="font-size: 12px; color: #91A4BA; margin-bottom: 0;">If you did not attempt to sign in to DORMEX, please contact the Hostel Office Desk immediately.</p>
    </div>
    <div style="background: #F0F4F6; padding: 14px 24px; text-align: center; border-top: 1px solid #E2E6E8;">
      <p style="margin: 0; font-size: 11px; color: #627084;">
        Institutional Residence Allocation System &bull; Siddaganga Institute of Technology
      </p>
    </div>
  </div>
</body>
</html>
`.trim();

  return { html, text };
}

export function generateRecoveryOtpTemplate(otpCode: string, recipientName?: string): { html: string; text: string } {
  const greeting = recipientName ? `Hello ${recipientName},` : 'Hello,';
  const text = `
${greeting}

A request was received to recover your DORMEX institutional account.
Your account recovery verification code is: ${otpCode}

This code expires in 5 minutes.

Security Notice:
If you did not initiate this recovery request, please contact the Hostel Office Desk immediately.

Institution:
Siddaganga Institute of Technology, Tumakuru
`.trim();

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>DORMEX — Account Recovery Code</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F7F6F1; margin: 0; padding: 24px;">
  <div style="max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 14px; border: 1px solid #E2E6E8; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
    <div style="background: #203653; padding: 20px 24px; text-align: left;">
      <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.5px;">DORMEX</h1>
      <p style="color: #B7C6D8; margin: 4px 0 0 0; font-size: 12px;">Siddaganga Institute of Technology, Tumakuru &bull; Account Recovery</p>
    </div>
    <div style="padding: 28px 24px; color: #263345;">
      <p style="margin-top: 0; font-size: 14px; font-weight: 600;">${greeting}</p>
      <p style="font-size: 14px; line-height: 1.5; color: #627084;">A request was made to recover access to your institutional account. Enter the verification code below to authorize MFA recovery:</p>
      
      <div style="margin: 24px 0; text-align: center;">
        <div style="display: inline-block; padding: 14px 28px; background: #EBF3FC; border: 1px solid #A5C7F3; border-radius: 10px; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #1D63B8; font-family: monospace;">
          ${otpCode}
        </div>
        <p style="font-size: 12px; color: #627084; margin-top: 8px;">Valid for <strong>5 minutes</strong></p>
      </div>

      <div style="background: #FDE8E8; border-left: 4px solid #C93B3B; padding: 12px 16px; border-radius: 4px; margin: 20px 0;">
        <p style="margin: 0; font-size: 12px; color: #C93B3B; line-height: 1.4;">
          <strong>Security Notice:</strong> Authorizing account recovery allows resetting your enrolled authenticator. If you did not request this, alert the Hostel Office immediately.
        </p>
      </div>
    </div>
    <div style="background: #F0F4F6; padding: 14px 24px; text-align: center; border-top: 1px solid #E2E6E8;">
      <p style="margin: 0; font-size: 11px; color: #627084;">
        Institutional Residence Allocation System &bull; Siddaganga Institute of Technology
      </p>
    </div>
  </div>
</body>
</html>
`.trim();

  return { html, text };
}

export const defaultEmailService = new EmailService();
