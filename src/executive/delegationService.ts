import { DatabaseService } from '../db/index.js';
import { AuthActor, PermissionAction, ResourceContext, can } from '../auth/policy.js';
import crypto from 'crypto';

export interface GrantDelegationParams {
  delegatorUserId: string;
  granteeUserId: string;
  permissionAction: PermissionAction;
  resourceType?: 'STUDENT' | 'BUILDING' | 'ROOM' | 'CYCLE' | 'COMPLAINT' | 'ALLOCATION' | 'SYSTEM';
  scopeId?: string | null;
  expiresAt: string; // ISO string
  delegationNotes?: string;
}

export interface RevokeDelegationParams {
  delegationId: string;
  revokedBy: string;
  revocationReason: string;
}

export interface DelegationRecord {
  id: string;
  delegator_user_id: string;
  delegator_name?: string;
  grantee_user_id: string;
  grantee_name?: string;
  permission_action: PermissionAction;
  resource_type: string;
  scope_id?: string | null;
  expires_at: string;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  revoked_at?: string | null;
  revoked_by?: string | null;
  revocation_reason?: string | null;
  delegation_notes?: string | null;
  created_at: string;
}

export class DelegationService {
  constructor(private db: DatabaseService) {}

  /**
   * Grant a granular, time-bound permission delegation from Chief Warden to any staff member.
   * Enforces:
   * - delegator must be active Chief Warden
   * - grantee must exist and be active
   * - grantee cannot be granted Chief Warden singleton or Super Admin succession via simple delegation
   * - expiresAt must be in the future
   */
  async grantDelegation(params: GrantDelegationParams): Promise<DelegationRecord> {
    const { delegatorUserId, granteeUserId, permissionAction, resourceType = 'SYSTEM', scopeId = null, expiresAt, delegationNotes } = params;

    const expiryDate = new Date(expiresAt);
    if (isNaN(expiryDate.getTime()) || expiryDate.getTime() <= Date.now()) {
      throw new Error('INVALID_EXPIRATION: Delegation expiry must be a valid future ISO timestamp.');
    }

    // Check delegator is Chief Warden
    const govCheck = await this.db.query(
      `SELECT chief_warden_user_id FROM institutional_governance WHERE singleton_id = 1`
    );
    if (govCheck.rows.length === 0 || govCheck.rows[0].chief_warden_user_id !== delegatorUserId) {
      throw new Error('UNAUTHORIZED_DELEGATOR: Only the active Chief Warden can delegate institutional permissions.');
    }

    // Check grantee exists and is active
    const granteeCheck = await this.db.query(
      `SELECT id, is_active FROM users WHERE id = $1`,
      [granteeUserId]
    );
    if (granteeCheck.rows.length === 0) {
      throw new Error('GRANTEE_NOT_FOUND: The target staff member does not exist.');
    }
    if (!granteeCheck.rows[0].is_active) {
      throw new Error('GRANTEE_INACTIVE: Cannot delegate permissions to a deactivated staff member.');
    }

    // Block delegating governance succession / super-admin core lifecycle
    const blockedActions: PermissionAction[] = ['governance.manage', 'device.manage'];
    if (blockedActions.includes(permissionAction)) {
      throw new Error(`DISALLOWED_DELEGATION: Action ${permissionAction} requires statutory governance procedure and cannot be delegated.`);
    }

    const delegationId = `del_${crypto.randomUUID()}`;

    const res = await this.db.query(
      `INSERT INTO permission_delegations (
        id, delegator_user_id, grantee_user_id, permission_action, resource_type, scope_id, expires_at, status, delegation_notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', $8)
      RETURNING *`,
      [delegationId, delegatorUserId, granteeUserId, permissionAction, resourceType, scopeId, expiryDate.toISOString(), delegationNotes || null]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        delegatorUserId,
        'DELEGATION_GRANTED',
        'PERMISSION_DELEGATION',
        delegationId,
        delegationNotes || 'Granted time-bound permission delegation',
        JSON.stringify({ granteeUserId, permissionAction, resourceType, scopeId, expiresAt })
      ]
    );

    return res.rows[0];
  }

  /**
   * Revoke an active delegation immediately.
   */
  async revokeDelegation(params: RevokeDelegationParams): Promise<DelegationRecord> {
    const { delegationId, revokedBy, revocationReason } = params;

    const current = await this.db.query(
      `SELECT * FROM permission_delegations WHERE id = $1`,
      [delegationId]
    );
    if (current.rows.length === 0) {
      throw new Error('DELEGATION_NOT_FOUND: Delegation record does not exist.');
    }

    const row = current.rows[0];
    if (row.status !== 'ACTIVE') {
      throw new Error(`DELEGATION_ALREADY_INACTIVE: Delegation is already ${row.status}.`);
    }

    const res = await this.db.query(
      `UPDATE permission_delegations
       SET status = 'REVOKED', revoked_at = CURRENT_TIMESTAMP, revoked_by = $1, revocation_reason = $2
       WHERE id = $3
       RETURNING *`,
      [revokedBy, revocationReason, delegationId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        revokedBy,
        'DELEGATION_REVOKED',
        'PERMISSION_DELEGATION',
        delegationId,
        revocationReason,
        JSON.stringify({ granteeUserId: row.grantee_user_id, permissionAction: row.permission_action, revocationReason })
      ]
    );

    return res.rows[0];
  }

  /**
   * List delegations, with optional filters.
   */
  async listDelegations(filters?: { granteeUserId?: string; status?: string }): Promise<DelegationRecord[]> {
    let query = `
      SELECT pd.*, 
             u_del.full_name as delegator_name,
             u_grant.full_name as grantee_name
      FROM permission_delegations pd
      LEFT JOIN users u_del ON pd.delegator_user_id = u_del.id
      LEFT JOIN users u_grant ON pd.grantee_user_id = u_grant.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (filters?.granteeUserId) {
      params.push(filters.granteeUserId);
      query += ` AND pd.grantee_user_id = $${params.length}`;
    }

    if (filters?.status) {
      params.push(filters.status);
      query += ` AND pd.status = $${params.length}`;
    }

    query += ` ORDER BY pd.created_at DESC`;

    const res = await this.db.query(query, params);
    return res.rows;
  }

  /**
   * Check if an actor has an active delegation for a given action and resource context.
   */
  async hasActiveDelegation(
    actorId: string,
    action: PermissionAction,
    resource?: ResourceContext
  ): Promise<boolean> {
    const res = await this.db.query(
      `SELECT * FROM permission_delegations
       WHERE grantee_user_id = $1 
         AND permission_action = $2 
         AND status = 'ACTIVE' 
         AND expires_at > $3`,
      [actorId, action, new Date().toISOString()]
    );

    if (res.rows.length === 0) {
      return false;
    }

    // Verify scope if delegation is scope-constrained
    for (const delegation of res.rows) {
      if (!delegation.scope_id) {
        return true; // System-wide delegation for this action
      }
      if (resource?.building_id && delegation.scope_id === resource.building_id) {
        return true;
      }
      if (resource?.student_id && delegation.scope_id === resource.student_id) {
        return true;
      }
    }

    return false;
  }
}
