import { DatabaseService } from '../db/index.js';
import crypto from 'crypto';

export interface SystemOverviewMetrics {
  totalStudents: number;
  eligibleStudents: number;
  totalBuildings: number;
  totalRooms: number;
  totalSeats: number;
  occupiedSeats: number;
  occupancyRatePercent: number;
  activeCycles: number;
  openComplaints: number;
  totalStaff: number;
  activeDelegations: number;
}

export interface StaffMemberRecord {
  id: string;
  college_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  role: string;
  scope_type: string;
  scope_id: string | null;
  building_name?: string | null;
  appointment_id?: string | null;
  appointment_status?: string | null;
  supervisor_warden_name?: string | null;
  session_version: number;
  created_at: string;
}

export interface CreateStaffParams {
  collegeId: string;
  email: string;
  fullName: string;
  passwordHash: string;
  role: string;
  scopeType?: string;
  scopeId?: string | null;
  assignedBuildingId?: string | null;
  supervisorWardenApptId?: string | null;
  actorId: string;
}

export interface UpdateStaffParams {
  staffUserId: string;
  fullName?: string;
  email?: string;
  isActive?: boolean;
  role?: string;
  scopeType?: string;
  scopeId?: string | null;
  actorId: string;
}

export interface EmergencyIncidentParams {
  incidentType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  affectedModule: string;
  actionTaken: string;
  actorId: string;
}

export class ExecutiveService {
  constructor(private db: DatabaseService) {}

  /**
   * System Overview metrics aggregation.
   */
  async getSystemOverview(): Promise<SystemOverviewMetrics> {
    const studentsRes = await this.db.query(`SELECT COUNT(*)::int as count FROM student_profiles`);
    const eligibleRes = await this.db.query(`SELECT COUNT(*)::int as count FROM student_profiles WHERE eligibility_status = 'ELIGIBLE'`);
    const buildingsRes = await this.db.query(`SELECT COUNT(*)::int as count FROM buildings`);
    const roomsRes = await this.db.query(`SELECT COUNT(*)::int as count FROM rooms`);
    const seatsRes = await this.db.query(`SELECT COUNT(*)::int as count FROM seats`);
    const occupiedRes = await this.db.query(`SELECT COUNT(*)::int as count FROM allocations WHERE status = 'CONFIRMED'`);
    const cyclesRes = await this.db.query(`SELECT COUNT(*)::int as count FROM allocation_cycles WHERE status = 'ACTIVE'`);
    const complaintsRes = await this.db.query(`SELECT COUNT(*)::int as count FROM complaints WHERE status IN ('OPEN', 'ASSIGNED')`);
    const staffRes = await this.db.query(`
      SELECT COUNT(DISTINCT u.id)::int as count 
      FROM users u 
      JOIN user_roles ur ON u.id = ur.user_id 
      JOIN roles r ON ur.role_id = r.id 
      WHERE r.name != 'STUDENT'
    `);
    const delegationsRes = await this.db.query(`
      SELECT COUNT(*)::int as count 
      FROM permission_delegations 
      WHERE status = 'ACTIVE' AND expires_at > $1
    `, [new Date().toISOString()]);

    const totalSeats = seatsRes.rows[0]?.count ?? 0;
    const occupiedSeats = occupiedRes.rows[0]?.count ?? 0;
    const occupancyRatePercent = totalSeats > 0 ? Math.round((occupiedSeats / totalSeats) * 100) : 0;

    return {
      totalStudents: studentsRes.rows[0]?.count ?? 0,
      eligibleStudents: eligibleRes.rows[0]?.count ?? 0,
      totalBuildings: buildingsRes.rows[0]?.count ?? 0,
      totalRooms: roomsRes.rows[0]?.count ?? 0,
      totalSeats,
      occupiedSeats,
      occupancyRatePercent,
      activeCycles: cyclesRes.rows[0]?.count ?? 0,
      openComplaints: complaintsRes.rows[0]?.count ?? 0,
      totalStaff: staffRes.rows[0]?.count ?? 0,
      activeDelegations: delegationsRes.rows[0]?.count ?? 0,
    };
  }

  /**
   * List all institutional staff members with current roles, appointments, and building assignments.
   */
  async listStaff(): Promise<StaffMemberRecord[]> {
    const res = await this.db.query(`
      SELECT 
        u.id,
        u.college_id,
        u.email,
        u.full_name,
        u.is_active,
        u.session_version,
        u.created_at,
        COALESCE(r.name, 'NONE') as role,
        COALESCE(ur.scope_type, 'SYSTEM') as scope_type,
        ur.scope_id,
        b.name as building_name,
        COALESCE(wa.id, da.id) as appointment_id,
        COALESCE(wa.appointment_status, da.appointment_status) as appointment_status,
        u_sup.full_name as supervisor_warden_name
      FROM users u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      LEFT JOIN buildings b ON ur.scope_id = b.id
      LEFT JOIN warden_appointments wa ON (u.id = wa.user_id AND wa.appointment_status = 'ACTIVE')
      LEFT JOIN deputy_appointments da ON (u.id = da.user_id AND da.appointment_status = 'ACTIVE')
      LEFT JOIN warden_appointments wa_sup ON da.supervisor_warden_appt_id = wa_sup.id
      LEFT JOIN users u_sup ON wa_sup.user_id = u_sup.id
      WHERE r.name != 'STUDENT' OR r.name IS NULL
      ORDER BY 
        CASE 
          WHEN r.name = 'SUPER_ADMIN' THEN 1
          WHEN r.name = 'CHIEF_WARDEN' THEN 2
          WHEN r.name = 'WARDEN' THEN 3
          WHEN r.name = 'DEPUTY_WARDEN' THEN 4
          WHEN r.name = 'HOSTEL_OFFICE' THEN 5
          ELSE 6
        END,
        u.college_id ASC
    `);

    return res.rows;
  }

  /**
   * Create a new staff member account.
   */
  async createStaff(params: CreateStaffParams): Promise<StaffMemberRecord> {
    const { collegeId, email, fullName, passwordHash, role, scopeType = 'SYSTEM', scopeId = null, actorId } = params;

    // Check unique college_id and email
    const dupCheck = await this.db.query(
      `SELECT id FROM users WHERE college_id = $1 OR email = $2`,
      [collegeId, email]
    );
    if (dupCheck.rows.length > 0) {
      throw new Error('DUPLICATE_IDENTITY: College ID or Email already exists.');
    }

    const userId = `usr_staff_${crypto.randomUUID().slice(0, 8)}`;

    await this.db.query(
      `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)`,
      [userId, collegeId, email, fullName, passwordHash]
    );

    // Resolve role ID
    const roleRes = await this.db.query(`SELECT id FROM roles WHERE name = $1`, [role]);
    if (roleRes.rows.length === 0) {
      throw new Error(`INVALID_ROLE: Role ${role} is not a recognized system role.`);
    }
    const roleId = roleRes.rows[0].id;

    await this.db.query(
      `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [`ur_${userId}`, userId, roleId, scopeType, scopeId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'STAFF_CREATED',
        'USER',
        userId,
        `Created staff account for ${fullName} (${collegeId})`,
        JSON.stringify({ collegeId, email, fullName, role, scopeType, scopeId })
      ]
    );

    const list = await this.listStaff();
    return list.find((s) => s.id === userId)!;
  }

  /**
   * Update staff member account, role, or active status.
   */
  async updateStaff(params: UpdateStaffParams): Promise<StaffMemberRecord> {
    const { staffUserId, fullName, email, isActive, role, scopeType, scopeId, actorId } = params;

    const userCheck = await this.db.query(`SELECT * FROM users WHERE id = $1`, [staffUserId]);
    if (userCheck.rows.length === 0) {
      throw new Error('USER_NOT_FOUND: Staff user does not exist.');
    }

    // Guard Chief Warden account deactivation
    const govRes = await this.db.query(`SELECT chief_warden_user_id FROM institutional_governance WHERE singleton_id = 1`);
    if (govRes.rows[0]?.chief_warden_user_id === staffUserId && isActive === false) {
      throw new Error('ILLEGAL_OPERATION: Active Chief Warden singleton cannot be deactivated. Handover office first.');
    }

    if (fullName || email || isActive !== undefined) {
      const updates: string[] = [];
      const values: any[] = [];

      if (fullName) {
        values.push(fullName);
        updates.push(`full_name = $${values.length}`);
      }
      if (email) {
        values.push(email);
        updates.push(`email = $${values.length}`);
      }
      if (isActive !== undefined) {
        values.push(isActive);
        updates.push(`is_active = $${values.length}`);
      }

      values.push(staffUserId);
      await this.db.query(
        `UPDATE users SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length}`,
        values
      );
    }

    // Role update
    if (role) {
      const roleRes = await this.db.query(`SELECT id FROM roles WHERE name = $1`, [role]);
      if (roleRes.rows.length > 0) {
        const roleId = roleRes.rows[0].id;
        await this.db.query(
          `UPDATE user_roles
           SET role_id = $1, scope_type = $2, scope_id = $3
           WHERE user_id = $4`,
          [roleId, scopeType || 'SYSTEM', scopeId || null, staffUserId]
        );
      }
    }

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'STAFF_UPDATED',
        'USER',
        staffUserId,
        `Updated staff record for user ${staffUserId}`,
        JSON.stringify({ fullName, email, isActive, role, scopeType, scopeId })
      ]
    );

    const list = await this.listStaff();
    return list.find((s) => s.id === staffUserId)!;
  }

  /**
   * Emergency Session Revocation / Bump for a staff member.
   */
  async forceSessionRevocation(staffUserId: string, actorId: string, reason: string): Promise<void> {
    await this.db.query(
      `UPDATE users SET session_version = session_version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [staffUserId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'FORCE_SESSION_REVOCATION',
        'USER',
        staffUserId,
        reason,
        JSON.stringify({ staffUserId, revokedAt: new Date().toISOString() })
      ]
    );
  }

  /**
   * System Settings management.
   */
  async getSystemSettings(): Promise<Record<string, any>> {
    const res = await this.db.query(`SELECT key, value_json FROM system_settings`);
    const settings: Record<string, any> = {};
    for (const row of res.rows) {
      settings[row.key] = row.value_json;
    }
    return settings;
  }

  async updateSystemSetting(key: string, value: any, actorId: string, description?: string): Promise<void> {
    await this.db.query(
      `INSERT INTO system_settings (key, value_json, description, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (key) DO UPDATE
       SET value_json = EXCLUDED.value_json,
           description = COALESCE(EXCLUDED.description, system_settings.description),
           updated_by = EXCLUDED.updated_by,
           updated_at = CURRENT_TIMESTAMP`,
      [key, JSON.stringify(value), description || null, actorId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'SYSTEM_SETTING_UPDATED',
        'SYSTEM_SETTING',
        key,
        description || 'System setting updated',
        JSON.stringify({ value })
      ]
    );
  }

  /**
   * Record and log emergency operational incident.
   */
  async recordIncident(params: EmergencyIncidentParams): Promise<any> {
    const { incidentType, severity, description, affectedModule, actionTaken, actorId } = params;
    const incidentId = `inc_${crypto.randomUUID()}`;

    const res = await this.db.query(
      `INSERT INTO system_incidents (
        id, incident_type, severity, description, affected_module, action_taken, actor_id, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN')
      RETURNING *`,
      [incidentId, incidentType, severity, description, affectedModule, actionTaken, actorId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'EMERGENCY_INCIDENT_RECORDED',
        'SYSTEM_INCIDENT',
        incidentId,
        description,
        JSON.stringify({ incidentType, severity, affectedModule, actionTaken })
      ]
    );

    return res.rows[0];
  }

  /**
   * Emergency Kill Switch / Pause Active Cycles.
   */
  async pauseAllActiveCycles(actorId: string, reason: string): Promise<number> {
    const res = await this.db.query(
      `UPDATE allocation_cycles SET status = 'PAUSED' WHERE status = 'ACTIVE' RETURNING id`
    );
    const affectedCount = res.rows.length;

    await this.recordIncident({
      incidentType: 'EMERGENCY_CYCLE_PAUSE',
      severity: 'HIGH',
      description: `Emergency halt called by Chief Warden. Reason: ${reason}`,
      affectedModule: 'ALLOCATION_ENGINE',
      actionTaken: `Paused ${affectedCount} active allocation cycles.`,
      actorId,
    });

    return affectedCount;
  }
}
