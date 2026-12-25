# DORMEX — EMAIL DELIVERY PROVIDER SETUP GUIDE

**Institution**: Siddaganga Institute of Technology, Tumakuru  
**Document**: `docs/security/EMAIL_DELIVERY_SETUP.md`  

---

## 1. Replaceable Email Service Adapter Architecture

DORMEX employs an email provider interface in `src/auth/emailService.ts`. Set `EMAIL_PROVIDER` explicitly in hosted environments so provider choice is clear. `smtp` selects institutional SMTP; `resend` selects Resend. If omitted, a complete SMTP configuration takes precedence over Resend, then local development may use the in-memory test provider. Production and staging fail closed when no provider is configured.

```typescript
export interface EmailServiceProvider {
  readonly name: string;
  sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult>;
}
```

The system automatically resolves the active delivery provider based on configured environment variables without requiring code changes to the authentication or recovery pipeline.

---

## 2. Supported Email Providers

### A. Resend (Recommended Development Tier)
- **Free Tier Allowance**: 100 emails/day, 3,000 emails/month (ideal for pilot development).
- **Setup Requirements**:
  1. Create a free account at [resend.com](https://resend.com).
  2. Generate an API Key under **API Keys**.
  3. Set the following environment variables:
     ```env
     RESEND_API_KEY=re_your_api_key_here
     EMAIL_FROM=DORMEX SIT <onboarding@resend.dev> # or your verified domain
     ```
  4. In production, verify the institutional domain (`sit.ac.in`) in Resend DNS settings (SPF, DKIM, DMARC) and update `EMAIL_FROM=DORMEX Notifications <noreply@sit.ac.in>`.

### B. Standard SMTP Gateway (Institutional Exchange / Brevo / SendGrid / SES)
- **Supported Backends**: Campus Microsoft Exchange, Postfix, Amazon SES, Brevo, or Google Workspace SMTP Relay.
- **Environment Configuration**:
  ```env
  EMAIL_PROVIDER=smtp
  SMTP_HOST=smtp.sit.ac.in
  SMTP_PORT=587
  SMTP_USER=dormex-mailer@sit.ac.in
  SMTP_PASS=your_secure_smtp_password
  SMTP_SECURE=false
  SMTP_FROM_EMAIL=DORMEX Notifications <dormex-mailer@sit.ac.in>
  ```

- `SMTP_PASS` is the password variable read by the runtime. `SMTP_PASSWORD` is not supported.
- `SMTP_FROM_EMAIL` is the preferred sender variable. `SMTP_FROM` is accepted as a compatibility fallback; `SMTP_USER` is the final fallback.
- `SMTP_PORT` defaults to `587`; `SMTP_SECURE` defaults to `false` for STARTTLS-style submission. Set `SMTP_SECURE=true` when the SMTP service requires implicit TLS, commonly on port `465`.
- Do not set `EMAIL_FROM` for SMTP; that variable configures the Resend sender.
- SMTP readiness is reported only when host, user, and password are all present. Diagnostics do not expose credential values.

### C. Test & Development In-Memory Fallback
- Automated tests always use the deterministic in-memory provider. Local development without partial provider configuration may also use it:
  - DORMEX uses `TestEmailProvider`.
  - Dispatches are recorded into the authoritative test outbox (`testEmailOutbox`) for verification and headless test inspection.
  - Production and staging report delivery as unavailable rather than falling back to this test provider.

---

## 3. Email Template Specifications

The system sends branded transactional HTML and plain-text emails for all authentication events:
1. **Subject**: `DORMEX — Your verification code`
2. **Content Standards**:
   - Institutional Header: Siddaganga Institute of Technology, Tumakuru.
   - Large 6-digit verification code with letter-spacing.
   - 5-minute expiration notice.
   - Prominent security advisory warning never to disclose the code.
   - No passwords or student PII included.
