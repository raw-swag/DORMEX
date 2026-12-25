import crypto from 'crypto';
import { DatabaseService } from '../db/index.js';
import { EmailService, defaultEmailService, getEmailDeliveryStatus, getEmailOutboxDeliveryMethod } from './emailService.js';
import { testEmailOutbox } from './service.js';

export interface InstitutionalAccountSpec {
  loginIdentifier: string;
  displayName: string;
  contactEmail: string;
  role: 'HOSTEL_OFFICE' | 'CHIEF_WARDEN' | 'WARDEN' | 'DEPUTY_WARDEN' | 'PROCTOR';
  scopeType?: 'SYSTEM' | 'BUILDING';
  scopeId?: string | null;
  collegeRefId?: string | null;
}

export interface ReconcileAccountOutcome {
  loginIdentifier: string;
  role: string;
  action: 'CREATED_PENDING_ACTIVATION' | 'UPDATED_PRESERVING_OWNERSHIP' | 'UNCHANGED_EXISTING';
  userId: string;
  activationRequired: boolean;
  activationEmailSent?: boolean;
  activationEmailError?: string;
  activationEmailProvider?: string;
  activationEmailStatus?: 'SENT' | 'FAILED' | 'UNAVAILABLE';
}

/**
 * Reconciles initial or updated institutional staff accounts idempotently without
 * ever creating hardcoded passwords, breaking user ID ownership, or duplicating accounts.
 */
export class InstitutionalAccountsService {
  private emailService: EmailService;

  constructor(private db: DatabaseService, emailService?: EmailService) {
    this.emailService = emailService || defaultEmailService;
  }

  async reconcileAccounts(
    specs: InstitutionalAccountSpec[],
    actorId: string,
    options?: { sendActivationEmails?: boolean; appBaseUrl?: string; collegeRefId?: string }
  ): Promise<ReconcileAccountOutcome[]> {
    const outcomes: ReconcileAccountOutcome[] = [];
    const pendingEmailDeliveries: Array<{
      userId: string;
      email: string;
      displayName: string;
      loginIdentifier: string;
      rawToken: string;
      expiresAt: Date;
      outcomeIndex: number;
    }> = [];

    for (const spec of specs) {
      const loginId = (spec.loginIdentifier || '').trim().toUpperCase();
      const displayName = (spec.displayName || '').trim();
      const contactEmail = (spec.contactEmail || '').trim().toLowerCase();
      if (!loginId || !displayName || !contactEmail) {
        throw new Error('INVALID_ACCOUNT_SPEC: loginIdentifier, displayName, and contactEmail are required');
      }

      const txRes = await this.db.transaction(async (client) => {
        // Match existing record case-insensitively by login identifier or email to avoid duplicates
        const byIdRes = await client.query(
          `SELECT id, college_id, email, full_name, is_active, activated_at, password_hash, college_ref_id
           FROM users WHERE LOWER(college_id) = $1 FOR UPDATE`,
          [loginId.toLowerCase()]
        );
        const byEmailRes = await client.query(
          `SELECT id, college_id, email, full_name, is_active, activated_at, password_hash, college_ref_id
           FROM users WHERE LOWER(email) = $1 FOR UPDATE`,
          [contactEmail]
        );

        const existing = byIdRes.rows[0] || byEmailRes.rows[0] || null;
        if (byIdRes.rows[0] && byEmailRes.rows[0] && byIdRes.rows[0].id !== byEmailRes.rows[0].id) {
          throw new Error(
            `IDENTITY_CONFLICT: Login identifier '${loginId}' and contact email belong to two distinct existing accounts`
          );
        }

        const roleRes = await client.query(`SELECT id FROM roles WHERE name = $1`, [spec.role]);
        if (roleRes.rows.length === 0) {
          throw new Error(`INVALID_ROLE: Role '${spec.role}' does not exist in roles table`);
        }
        const roleId = roleRes.rows[0].id;
        const scopeType = spec.scopeType || 'SYSTEM';
        const scopeId = spec.scopeId ?? null;
        const collegeRefId = spec.collegeRefId ?? options?.collegeRefId ?? 'col_sit_tumakuru';

        if (!existing) {
          const userId = `usr_staff_${crypto.randomUUID().slice(0, 8)}`;
          const lockedSentinel = `LOCKED_ACTIVATION_PENDING$${crypto.randomBytes(32).toString('hex')}`;

          await client.query(
            `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
             VALUES ($1, $2, $3, $4, $5, FALSE, $6)`,
            [userId, loginId, contactEmail, displayName, lockedSentinel, collegeRefId]
          );

          await client.query(
            `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (id) DO NOTHING`,
            [`ur_${userId}`, userId, roleId, scopeType, scopeId]
          );

          // Ensure single-use SHA-256 activation token without ever storing plaintext token or hardcoded password
          const rawToken = crypto.randomBytes(32).toString('hex');
          const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
          const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
          await client.query(
            `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
             VALUES ($1, $2, $3, 'ACTIVATION', $4, 'INSTITUTIONAL_PROVISION')`,
            [`act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`, userId, tokenHash, expiresAt.toISOString()]
          );

          // If this institutional account is the sole CHIEF_WARDEN and singleton has no chief warden yet, link it cleanly
          if (spec.role === 'CHIEF_WARDEN') {
            try {
              const gov = await client.query(`SELECT chief_warden_user_id FROM institutional_governance WHERE singleton_id = 1`);
              if (gov.rows.length === 0) {
                await client.query(
                  `INSERT INTO institutional_governance (singleton_id, chief_warden_user_id, assigned_by)
                   VALUES (1, $1, $2)`,
                  [userId, actorId]
                );
              }
            } catch {}
          }

          await client.query(
            `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
             VALUES ($1, $2, 'INSTITUTIONAL_ACCOUNT_PROVISIONED', 'USER', $3, $4, $5)`,
            [
              `aud_${crypto.randomUUID()}`,
              actorId,
              userId,
              `Provisioned ${spec.role} account (${loginId}) pending activation`,
              JSON.stringify({ loginIdentifier: loginId, displayName, role: spec.role, isActive: false }),
            ]
          );

          return {
            outcome: {
              loginIdentifier: loginId,
              role: spec.role,
              action: 'CREATED_PENDING_ACTIVATION' as const,
              userId,
              activationRequired: true,
            },
            delivery: { userId, email: contactEmail, displayName, loginIdentifier: loginId, rawToken, expiresAt },
          };
        }

        // Existing matching account found: preserve ownership (existing.id) & password hash
        const changed =
          existing.college_id !== loginId ||
          existing.full_name !== displayName ||
          (existing.email || '').toLowerCase() !== contactEmail;

        if (changed) {
          await client.query(
            `UPDATE users
             SET college_id = $1,
                 full_name = $2,
                 email = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $4`,
            [loginId, displayName, contactEmail, existing.id]
          );

          await client.query(
            `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, before_state, after_state)
             VALUES ($1, $2, 'INSTITUTIONAL_ACCOUNT_UPDATED', 'USER', $3, $4, $5, $6)`,
            [
              `aud_${crypto.randomUUID()}`,
              actorId,
              existing.id,
              `Reconciled institutional metadata for ${loginId} preserving user ownership and audit trail`,
              JSON.stringify({ collegeId: existing.college_id, fullName: existing.full_name }),
              JSON.stringify({ collegeId: loginId, fullName: displayName }),
            ]
          );
        }

        // Ensure role binding matches requested institutional role without duplicating user_roles rows
        const urCheck = await client.query(`SELECT id, role_id FROM user_roles WHERE user_id = $1`, [existing.id]);
        if (urCheck.rows.length === 0) {
          await client.query(
            `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
             VALUES ($1, $2, $3, $4, $5)`,
            [`ur_${existing.id}`, existing.id, roleId, scopeType, scopeId]
          );
        } else if (urCheck.rows[0].role_id !== roleId) {
          await client.query(
            `UPDATE user_roles SET role_id = $1, scope_type = $2, scope_id = $3 WHERE user_id = $4`,
            [roleId, scopeType, scopeId, existing.id]
          );
        }

        const pendingActivation =
          !existing.is_active &&
          (existing.password_hash?.startsWith('LOCKED_ACTIVATION_PENDING') ||
            existing.password_hash?.startsWith('LOCKED_INIT_PENDING'));

        return {
          outcome: {
            loginIdentifier: loginId,
            role: spec.role,
            action: changed ? ('UPDATED_PRESERVING_OWNERSHIP' as const) : ('UNCHANGED_EXISTING' as const),
            userId: existing.id,
            activationRequired: Boolean(pendingActivation),
          },
          delivery: null,
        };
      });

      const idx = outcomes.push(txRes.outcome) - 1;
      if (txRes.delivery) {
        pendingEmailDeliveries.push({ ...txRes.delivery, outcomeIndex: idx });
      }
    }

    if (options?.sendActivationEmails && pendingEmailDeliveries.length > 0) {
      const baseUrl = (options.appBaseUrl || process.env.FRONTEND_ORIGIN || 'https://dormex-sit.vercel.app').replace(/\/+$/, '');
      for (const item of pendingEmailDeliveries) {
        const activationUrl = `${baseUrl}/?mode=activate&token=${encodeURIComponent(item.rawToken)}`;
        const delivery = await this.emailService.sendAccountActivationEmail(
          item.email,
          activationUrl,
          item.displayName,
          item.loginIdentifier
        );

        if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
          testEmailOutbox.record({
            to: item.email,
            subject: `Activate your DORMEX SIT account (${item.loginIdentifier})`,
            token: item.rawToken,
            expiresAt: item.expiresAt,
            deliveryMethod: getEmailOutboxDeliveryMethod(delivery.provider),
            provider: delivery.provider,
            dispatchedAt: new Date(),
            purpose: 'ACTIVATION',
          });
        }

        try {
          await this.db.query(
            `INSERT INTO email_delivery_logs (
              id, recipient_user_id, recipient_email, student_usn, purpose,
              provider, status, provider_message_id, error_message, sent_by
            ) VALUES ($1, $2, $3, $4, 'ACCOUNT_ACTIVATION', $5, $6, $7, $8, $9)`,
            [
              `eml_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
              item.userId,
              item.email,
              item.loginIdentifier,
              delivery.provider,
              getEmailDeliveryStatus(delivery) === 'UNAVAILABLE' ? 'FAILED' : getEmailDeliveryStatus(delivery),
              delivery.messageId || null,
              delivery.error || null,
              actorId,
            ]
          );
        } catch {}

        outcomes[item.outcomeIndex].activationEmailSent = delivery.success;
        outcomes[item.outcomeIndex].activationEmailProvider = delivery.provider;
        outcomes[item.outcomeIndex].activationEmailStatus = getEmailDeliveryStatus(delivery);
        if (!delivery.success) {
          outcomes[item.outcomeIndex].activationEmailError = delivery.error;
        }
      }
    }

    return outcomes;
  }
}
