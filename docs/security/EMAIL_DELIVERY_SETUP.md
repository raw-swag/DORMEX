# DORMEX — EMAIL DELIVERY PROVIDER SETUP GUIDE

**Institution**: Siddaganga Institute of Technology, Tumakuru  
**Document**: `docs/security/EMAIL_DELIVERY_SETUP.md`  

---

## 1. Replaceable Email Service Adapter Architecture

DORMEX employs an extensible, provider-agnostic email architecture defined by the `EmailServiceProvider` interface in `src/auth/emailService.ts`:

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
  SMTP_HOST=smtp.sit.ac.in
  SMTP_PORT=587
  SMTP_USER=dormex-mailer@sit.ac.in
  SMTP_PASS=your_secure_smtp_password
  EMAIL_FROM=DORMEX Notifications <dormex-mailer@sit.ac.in>
  ```

### C. Test & Development In-Memory Fallback
- If neither `RESEND_API_KEY` nor `SMTP_HOST` is present (default in local development and automated CI tests):
  - DORMEX uses `TestEmailProvider`.
  - Dispatches are recorded into the authoritative test outbox (`testEmailOutbox`) for verification and headless test inspection.
  - Zero mock responses or fake success returned when delivery fails.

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
