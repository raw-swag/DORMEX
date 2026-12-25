import { DatabaseService } from '../db/index.js';
import crypto from 'crypto';

export interface SystemOverviewMetrics {
  totalInstitutions?: number;
  activeInstitutions?: number;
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
  openIncidents?: number;
  auditLogsLast24h?: number;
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
  isActive?: boolean;
  role: string;
  scopeType?: string;
  scopeId?: string | null;
  assignedBuildingId?: string | null;
  supervisorWardenApptId?: string | null;
  actorId: string;
}

export interface UpdateStaffParams {
  staffUserId: string;
  collegeId?: string;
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
  severity: string;
  description: string;
  affectedModule: string;
  actionTaken: string;
  actorId: string;
}

export interface CollegeRecord {
  id: string;
  code: string;
  name: string;
  domain: string | null;
  city: string;
  state: string;
  chief_warden_user_id: string | null;
  chief_warden_college_id?: string | null;
  chief_warden_name?: string | null;
  chief_warden_email?: string | null;
  building_count: number;
  student_count: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateCollegeOperatorParams {
  operatorId?: string;
  fullName: string;
  email: string;
  passwordHash: string;
}

export interface CreateCollegeParams {
  code: string;
  name: string;
  domain?: string | null;
  city: string;
  state: string;
  chiefWardenUserId?: string | null;
  operator?: CreateCollegeOperatorParams | null;
  actorId: string;
}

export interface UpdateCollegeParams {
  collegeId: string;
  code?: string;
  name?: string;
  domain?: string | null;
  city?: string;
  state?: string;
  chiefWardenUserId?: string | null;
  isActive?: boolean;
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
    const occupiedRes = await this.db.query(`SELECT COUNT(*)::int as count FROM allocations WHERE status = 'CURRENT'`);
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

    let totalInstitutions = 0;
    let activeInstitutions = 0;
    let openIncidents = 0;
    let auditLogsLast24h = 0;
    try {
      const colRes = await this.db.query(`SELECT COUNT(*)::int as total, COALESCE(SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END), 0)::int as active FROM colleges`);
      totalInstitutions = colRes.rows[0]?.total ?? 0;
      activeInstitutions = colRes.rows[0]?.active ?? 0;
    } catch {}
    try {
      const incRes = await this.db.query(`SELECT COUNT(*)::int as count FROM system_incidents WHERE status = 'OPEN'`);
      openIncidents = incRes.rows[0]?.count ?? 0;
    } catch {}
    try {
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const audRes = await this.db.query(`SELECT COUNT(*)::int as count FROM audit_logs WHERE created_at >= $1`, [since24h]);
      auditLogsLast24h = audRes.rows[0]?.count ?? 0;
    } catch {}

    return {
      totalInstitutions,
      activeInstitutions,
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
      openIncidents,
      auditLogsLast24h,
    };
  }

  /**
   * Provider-level platform audit & system incident logs.
   */
  async getPlatformLogs(search?: string, limit: number = 100): Promise<{ auditLogs: any[]; incidents: any[] }> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const params: any[] = [];
    let auditSql = `SELECT id, actor_id, action, target_type, target_id, reason, created_at FROM audit_logs`;
    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      auditSql += ` WHERE action ILIKE $1 OR actor_id ILIKE $1 OR target_id ILIKE $1 OR COALESCE(reason, '') ILIKE $1`;
    }
    params.push(safeLimit);
    auditSql += ` ORDER BY created_at DESC LIMIT $${params.length}`;

    const auditRes = await this.db.query(auditSql, params);
    let incidents: any[] = [];
    try {
      const incRes = await this.db.query(
        `SELECT id, incident_type, severity, description, affected_module, action_taken, actor_id, status, created_at
         FROM system_incidents ORDER BY created_at DESC LIMIT 50`
      );
      incidents = incRes.rows;
    } catch {}

    return {
      auditLogs: auditRes.rows,
      incidents,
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
    const {
      collegeId,
      email,
      fullName,
      passwordHash,
      isActive = true,
      role,
      scopeType = 'SYSTEM',
      scopeId = null,
      actorId,
    } = params;

    const cleanCollegeId = collegeId.trim().toUpperCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanFullName = fullName.trim();

    // Check unique college_id and email case-insensitively
    const dupCheck = await this.db.query(
      `SELECT id FROM users WHERE LOWER(college_id) = $1 OR LOWER(email) = $2`,
      [cleanCollegeId.toLowerCase(), cleanEmail]
    );
    if (dupCheck.rows.length > 0) {
      throw new Error('DUPLICATE_IDENTITY: College ID or Email already exists.');
    }

    const userId = `usr_staff_${crypto.randomUUID().slice(0, 8)}`;

    await this.db.transaction(async (client) => {
      await client.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, cleanCollegeId, cleanEmail, cleanFullName, passwordHash, isActive]
      );

      // Resolve role ID
      const roleRes = await client.query(`SELECT id FROM roles WHERE name = $1`, [role]);
      if (roleRes.rows.length === 0) {
        throw new Error(`INVALID_ROLE: Role ${role} is not a recognized system role.`);
      }
      const roleId = roleRes.rows[0].id;

      await client.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [`ur_${userId}`, userId, roleId, scopeType, scopeId]
      );

      // Audit log
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          `aud_${crypto.randomUUID()}`,
          actorId,
          'STAFF_CREATED',
          'USER',
          userId,
          `Created staff account for ${cleanFullName} (${cleanCollegeId})`,
          JSON.stringify({ collegeId: cleanCollegeId, fullName: cleanFullName, role, scopeType, scopeId, isActive }),
        ]
      );
    });

    const list = await this.listStaff();
    return list.find((s) => s.id === userId)!;
  }

  /**
   * Update staff member login identifier, display name, contact email, role, or active status
   * without breaking user ID ownership or historical audit trails.
   */
  async updateStaff(params: UpdateStaffParams): Promise<StaffMemberRecord> {
    const { staffUserId, collegeId, fullName, email, isActive, role, scopeType, scopeId, actorId } = params;

    await this.db.transaction(async (client) => {
      const userCheck = await client.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [staffUserId]);
      if (userCheck.rows.length === 0) {
        throw new Error('USER_NOT_FOUND: Staff user does not exist.');
      }
      const prevUser = userCheck.rows[0];

      // Guard Chief Warden account deactivation
      const govRes = await client.query(`SELECT chief_warden_user_id FROM institutional_governance WHERE singleton_id = 1`);
      if (govRes.rows[0]?.chief_warden_user_id === staffUserId && isActive === false) {
        throw new Error('ILLEGAL_OPERATION: Active Chief Warden singleton cannot be deactivated. Handover office first.');
      }

      const cleanCollegeId = collegeId !== undefined ? collegeId.trim().toUpperCase() : undefined;
      const cleanEmail = email !== undefined ? email.trim().toLowerCase() : undefined;
      const cleanFullName = fullName !== undefined ? fullName.trim() : undefined;

      if (cleanCollegeId !== undefined) {
        if (!cleanCollegeId) {
          throw new Error('INVALID_INPUT: Staff login identifier cannot be empty.');
        }
        const dupId = await client.query(
          `SELECT id FROM users WHERE LOWER(college_id) = $1 AND id != $2`,
          [cleanCollegeId.toLowerCase(), staffUserId]
        );
        if (dupId.rows.length > 0) {
          throw new Error(`DUPLICATE_IDENTITY: Login identifier '${cleanCollegeId}' is already assigned to another account.`);
        }
      }

      if (cleanEmail !== undefined) {
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Error('INVALID_EMAIL: A valid contact email address is required.');
        }
        const dupEmail = await client.query(
          `SELECT id FROM users WHERE LOWER(email) = $1 AND id != $2`,
          [cleanEmail, staffUserId]
        );
        if (dupEmail.rows.length > 0) {
          throw new Error('DUPLICATE_IDENTITY: Contact email is already assigned to another account.');
        }
      }

      if (cleanCollegeId || cleanFullName || cleanEmail || isActive !== undefined) {
        const updates: string[] = [];
        const values: any[] = [];

        if (cleanCollegeId) {
          values.push(cleanCollegeId);
          updates.push(`college_id = $${values.length}`);
        }
        if (cleanFullName) {
          values.push(cleanFullName);
          updates.push(`full_name = $${values.length}`);
        }
        if (cleanEmail) {
          values.push(cleanEmail);
          updates.push(`email = $${values.length}`);
        }
        if (isActive !== undefined) {
          values.push(isActive);
          updates.push(`is_active = $${values.length}`);
        }
        if (cleanCollegeId || isActive === false || role) {
          updates.push(`session_version = session_version + 1`);
        }

        values.push(staffUserId);
        await client.query(
          `UPDATE users SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length}`,
          values
        );
      }

      // Role update
      if (role) {
        const roleRes = await client.query(`SELECT id FROM roles WHERE name = $1`, [role]);
        if (roleRes.rows.length > 0) {
          const roleId = roleRes.rows[0].id;
          await client.query(
            `UPDATE user_roles
             SET role_id = $1, scope_type = $2, scope_id = $3
             WHERE user_id = $4`,
            [roleId, scopeType || 'SYSTEM', scopeId || null, staffUserId]
          );
        }
      }

      // Record immutable audit trail keeping original users.id ownership intact
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, before_state, after_state)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          `aud_${crypto.randomUUID()}`,
          actorId,
          'STAFF_UPDATED',
          'USER',
          staffUserId,
          `Updated institutional staff account metadata for user ${staffUserId}`,
          JSON.stringify({
            collegeId: prevUser.college_id,
            fullName: prevUser.full_name,
            isActive: prevUser.is_active,
          }),
          JSON.stringify({
            collegeId: cleanCollegeId ?? prevUser.college_id,
            fullName: cleanFullName ?? prevUser.full_name,
            isActive: isActive ?? prevUser.is_active,
            emailUpdated: Boolean(cleanEmail && cleanEmail !== (prevUser.email || '').toLowerCase()),
            role,
            scopeType,
            scopeId,
          }),
        ]
      );
    });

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

  /**
   * List all registered colleges / institutions in the multi-tenant platform.
   */
  async listColleges(): Promise<CollegeRecord[]> {
    const res = await this.db.query(`
      SELECT 
        c.id,
        c.code,
        c.name,
        c.domain,
        c.city,
        c.state,
        c.chief_warden_user_id,
        u.college_id as chief_warden_college_id,
        u.full_name as chief_warden_name,
        u.email as chief_warden_email,
        c.is_active,
        c.created_at,
        c.updated_at
      FROM colleges c
      LEFT JOIN users u ON c.chief_warden_user_id = u.id
      ORDER BY c.created_at ASC
    `);

    // Fetch counts cleanly without correlated subqueries for maximum database portability
    const collegesList: CollegeRecord[] = [];
    for (const r of res.rows) {
      let buildingCount = 0;
      let studentCount = 0;
      try {
        const bRes = await this.db.query(`SELECT COUNT(*)::int as count FROM buildings WHERE college_ref_id = $1`, [r.id]);
        buildingCount = parseInt(bRes.rows[0]?.count || '0', 10);
      } catch {}

      try {
        const sRes = await this.db.query(
          `SELECT COUNT(*)::int as count FROM users WHERE college_id LIKE $1 OR email LIKE $2`,
          [`${r.code}%`, `%@${r.domain || 'nomatch.invalid'}`]
        );
        studentCount = parseInt(sRes.rows[0]?.count || '0', 10);
      } catch {}

      collegesList.push({
        id: r.id,
        code: r.code,
        name: r.name,
        domain: r.domain,
        city: r.city,
        state: r.state,
        chief_warden_user_id: r.chief_warden_user_id,
        chief_warden_college_id: r.chief_warden_college_id,
        chief_warden_name: r.chief_warden_name,
        chief_warden_email: r.chief_warden_email,
        building_count: buildingCount,
        student_count: studentCount,
        is_active: r.is_active,
        created_at: r.created_at,
        updated_at: r.updated_at,
      });
    }

    return collegesList;
  }

  /**
   * Create a new college / institution, optionally provisioning its Chief Warden Operator account.
   */
  async createCollege(params: CreateCollegeParams): Promise<CollegeRecord> {
    const { code, name, domain, city, state, chiefWardenUserId, operator, actorId } = params;
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode || !name.trim() || !city.trim() || !state.trim()) {
      throw new Error('INVALID_DATA: College code, name, city, and state are required.');
    }

    // Check code uniqueness
    const existing = await this.db.query(`SELECT id FROM colleges WHERE code = $1`, [cleanCode]);
    if (existing.rows.length > 0) {
      throw new Error(`CONFLICT: A college with code '${cleanCode}' already exists.`);
    }

    let resolvedWardenId: string | null = chiefWardenUserId || null;
    let provisionedOperator: StaffMemberRecord | null = null;

    if (operator) {
      const opCollegeId = (operator.operatorId?.trim() || `OP-${cleanCode}-01`).toUpperCase();
      provisionedOperator = await this.createStaff({
        collegeId: opCollegeId,
        email: operator.email.trim(),
        fullName: operator.fullName.trim(),
        passwordHash: operator.passwordHash,
        role: 'CHIEF_WARDEN',
        scopeType: 'SYSTEM',
        scopeId: null,
        actorId,
      });
      resolvedWardenId = provisionedOperator.id;
    }

    const collegeId = `col_${cleanCode.toLowerCase()}_${crypto.randomBytes(3).toString('hex')}`;

    const res = await this.db.query(
      `INSERT INTO colleges (
        id, code, name, domain, city, state, chief_warden_user_id, is_active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
      RETURNING *`,
      [collegeId, cleanCode, name.trim(), domain?.trim() || null, city.trim(), state.trim(), resolvedWardenId]
    );

    if (provisionedOperator) {
      await this.db.query(`UPDATE users SET college_ref_id = $1 WHERE id = $2`, [collegeId, provisionedOperator.id]);
    }

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'COLLEGE_CREATED',
        'COLLEGE',
        collegeId,
        `Created institution ${name.trim()} (${cleanCode})`,
        JSON.stringify(res.rows[0])
      ]
    );

    return {
      ...res.rows[0],
      chief_warden_college_id: provisionedOperator?.college_id ?? null,
      chief_warden_name: provisionedOperator?.full_name ?? null,
      chief_warden_email: provisionedOperator?.email ?? null,
      building_count: 0,
      student_count: 0
    };
  }

  /**
   * Update an existing college / institution.
   */
  async updateCollege(params: UpdateCollegeParams): Promise<CollegeRecord> {
    const { collegeId, code, name, domain, city, state, chiefWardenUserId, isActive, actorId } = params;

    const existingRes = await this.db.query(`SELECT * FROM colleges WHERE id = $1`, [collegeId]);
    if (existingRes.rows.length === 0) {
      throw new Error(`NOT_FOUND: College '${collegeId}' does not exist.`);
    }
    const current = existingRes.rows[0];

    const newCode = code !== undefined ? code.trim().toUpperCase() : current.code;
    const newName = name !== undefined ? name.trim() : current.name;
    const newDomain = domain !== undefined ? (domain ? domain.trim() : null) : current.domain;
    const newCity = city !== undefined ? city.trim() : current.city;
    const newState = state !== undefined ? state.trim() : current.state;
    const newChiefWarden = chiefWardenUserId !== undefined ? (chiefWardenUserId || null) : current.chief_warden_user_id;
    const newActive = isActive !== undefined ? isActive : current.is_active;

    if (newCode !== current.code) {
      const codeCheck = await this.db.query(`SELECT id FROM colleges WHERE code = $1 AND id != $2`, [newCode, collegeId]);
      if (codeCheck.rows.length > 0) {
        throw new Error(`CONFLICT: Another college with code '${newCode}' already exists.`);
      }
    }

    const res = await this.db.query(
      `UPDATE colleges 
       SET code = $1, name = $2, domain = $3, city = $4, state = $5, 
           chief_warden_user_id = $6, is_active = $7, updated_at = CURRENT_TIMESTAMP
       WHERE id = $8
       RETURNING *`,
      [newCode, newName, newDomain, newCity, newState, newChiefWarden, newActive, collegeId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'COLLEGE_UPDATED',
        'COLLEGE',
        collegeId,
        `Updated institution details for ${newCode}`,
        JSON.stringify(current),
        JSON.stringify(res.rows[0])
      ]
    );

    return {
      ...res.rows[0],
      building_count: 0,
      student_count: 0
    };
  }
}
