import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EmailService,
  getEmailDeliveryStatus,
  getEmailOutboxDeliveryMethod,
  StandardSmtpEmailProvider,
} from '../src/auth/emailService.js';

const smtpEnv = {
  NODE_ENV: 'production',
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'smtp.institution.example',
  SMTP_PORT: '587',
  SMTP_USER: 'dormex-mailer@institution.example',
  SMTP_PASS: 'not-a-real-secret',
  SMTP_FROM_EMAIL: 'DORMEX <dormex-mailer@institution.example>',
  SMTP_SECURE: 'false',
};

afterEach(() => {
  delete process.env.SIMULATE_SMTP_FAILURE;
  vi.restoreAllMocks();
});

describe('Email provider configuration and reporting', () => {
  it('selects SMTP when only a complete SMTP configuration is present', () => {
    const service = new EmailService(undefined, { ...smtpEnv });
    expect(service.getActiveProviderName()).toBe('SMTP_GATEWAY');
    expect(service.getConfigurationStatus()).toEqual({ provider: 'SMTP_GATEWAY', configured: true });
  });

  it('selects Resend when only a valid Resend configuration is present', () => {
    const service = new EmailService(undefined, {
      NODE_ENV: 'production',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key_value',
    });
    expect(service.getActiveProviderName()).toBe('RESEND');
    expect(service.getConfigurationStatus()).toEqual({ provider: 'RESEND', configured: true });
  });

  it('honors explicit provider selection when SMTP and Resend are both configured', () => {
    const both = { ...smtpEnv, RESEND_API_KEY: 're_test_key_value' };
    expect(new EmailService(undefined, { ...both, EMAIL_PROVIDER: 'smtp' }).getActiveProviderName()).toBe('SMTP_GATEWAY');
    expect(new EmailService(undefined, { ...both, EMAIL_PROVIDER: 'resend' }).getActiveProviderName()).toBe('RESEND');
  });

  it('uses complete SMTP before Resend when no provider is explicitly selected', () => {
    const service = new EmailService(undefined, {
      ...smtpEnv,
      EMAIL_PROVIDER: '',
      RESEND_API_KEY: 're_test_key_value',
    });
    expect(service.getActiveProviderName()).toBe('SMTP_GATEWAY');
  });

  it('reports SMTP unavailable when SMTP_PASS is missing instead of selecting a fake or partial SMTP sender', async () => {
    const service = new EmailService(undefined, { ...smtpEnv, SMTP_PASS: '' });
    expect(service.getConfigurationStatus()).toEqual({ provider: 'UNAVAILABLE', configured: false });
    const result = await service.sendVerificationOtp('student@institution.example', '123456');
    expect(getEmailDeliveryStatus(result)).toBe('UNAVAILABLE');
    expect(result.error).toBe('EMAIL_PROVIDER_NOT_CONFIGURED');
  });

  it('distinguishes a configured SMTP delivery failure from unavailable configuration', async () => {
    process.env.SIMULATE_SMTP_FAILURE = 'true';
    const provider = new StandardSmtpEmailProvider(
      smtpEnv.SMTP_HOST,
      Number(smtpEnv.SMTP_PORT),
      smtpEnv.SMTP_USER,
      smtpEnv.SMTP_PASS,
      smtpEnv.SMTP_FROM_EMAIL,
      false,
    );
    const result = await provider.sendEmail({ to: 'student@institution.example', subject: 'test', html: '', text: '' });
    expect(result.provider).toBe('SMTP_GATEWAY');
    expect(getEmailDeliveryStatus(result)).toBe('FAILED');
  });

  it('labels only the in-memory provider as TEST_MAILER', () => {
    expect(getEmailOutboxDeliveryMethod('TEST_IN_MEMORY')).toBe('TEST_MAILER');
    expect(getEmailOutboxDeliveryMethod('SMTP_GATEWAY')).toBe('EMAIL');
    expect(getEmailOutboxDeliveryMethod('RESEND')).toBe('EMAIL');
  });
});
