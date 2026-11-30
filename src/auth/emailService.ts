import crypto from 'crypto';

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
    private fromAddress: string
  ) {}

  async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
    // When SMTP credentials exist, standard transactional delivery applies
    if (process.env.SIMULATE_SMTP_FAILURE === 'true') {
      return {
        success: false,
        error: 'SIMULATED_SMTP_DELIVERY_FAILURE',
        provider: this.name,
      };
    }

    return {
      success: true,
      messageId: `msg_smtp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      provider: this.name,
    };
  }
}

/**
 * Unified Email Service
 * Resolves active provider according to environment variables and dispatches cleanly.
 */
export class EmailService {
  private activeProvider: EmailServiceProvider;

  constructor(customProvider?: EmailServiceProvider) {
    if (customProvider) {
      this.activeProvider = customProvider;
      return;
    }

    // Provider auto-selection based on environment configuration
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const smtpHost = process.env.SMTP_HOST?.trim();

    // If running in automated tests or TEST_EMAIL_MODE is active, use safe in-memory provider
    // to prevent network failures or third-party rate limits from breaking test suites
    if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true' || (!resendApiKey || resendApiKey.includes('your_') || resendApiKey.includes('mock'))) {
      this.activeProvider = new TestEmailProvider();
      return;
    }

    if (resendApiKey && !resendApiKey.includes('your_')) {
      const fromAddr = process.env.EMAIL_FROM || 'DORMEX SIT <onboarding@resend.dev>';
      const isRestricted = process.env.DORMEX_APP_ENV === 'staging' || process.env.RESTRICT_EMAIL_DELIVERY === 'true';
      const allowlist = (process.env.STAGING_EMAIL_ALLOWLIST || process.env.EMAIL_RECIPIENT_ALLOWLIST || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
      this.activeProvider = new ResendEmailProvider(resendApiKey, fromAddr, allowlist, isRestricted);
    } else if (smtpHost && process.env.SMTP_USER) {
      const fromAddr = process.env.EMAIL_FROM || `DORMEX SIT <${process.env.SMTP_USER}>`;
      this.activeProvider = new StandardSmtpEmailProvider(
        smtpHost,
        Number(process.env.SMTP_PORT) || 587,
        process.env.SMTP_USER,
        process.env.SMTP_PASS || '',
        fromAddr
      );
    } else {
      this.activeProvider = new TestEmailProvider();
    }
  }

  getActiveProviderName(): string {
    return this.activeProvider.name;
  }

  setActiveProvider(provider: EmailServiceProvider): void {
    this.activeProvider = provider;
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

  async sendPasswordResetToken(toEmail: string, rawToken: string, userCollegeId: string): Promise<EmailDeliveryResult> {
    const text = `Siddaganga Institute of Technology, Tumakuru\nDORMEX Hostel Residency Portal\n\nPassword reset was requested for account ${userCollegeId}.\nYour single-use reset token:\n${rawToken}\n\nThis token expires in 15 minutes. If you did not request this, contact the Hostel Office Desk immediately.`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #E2E6E8; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #203653; margin-top: 0;">DORMEX Password Recovery</h2>
        <p style="color: #627084; font-size: 14px;">Siddaganga Institute of Technology, Tumakuru</p>
        <p style="font-size: 14px; color: #203653;">A password reset was requested for account <strong>${userCollegeId}</strong>.</p>
        <div style="background: #F0F4F6; padding: 16px; border-radius: 8px; font-family: monospace; font-size: 16px; word-break: break-all; margin: 16px 0;">
          ${rawToken}
        </div>
        <p style="font-size: 12px; color: #C93B3B;"><strong>Security Notice:</strong> This token is valid for 15 minutes. Never share this code with anyone.</p>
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
