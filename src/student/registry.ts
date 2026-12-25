import { DatabaseService } from '../db/index.js';
import { AuthActor, can, canAsync } from '../auth/policy.js';
import { AuthService } from '../auth/service.js';
import crypto from 'crypto';

export interface RegisterStudentInput {
  college_id: string;
  email: string;
  full_name: string;
  phone?: string;
  academic_year: number;
  department: string;
  gender: 'MALE' | 'FEMALE';
  quota_category: 'GENERAL' | 'MERIT' | 'SPORTS' | 'PWD' | 'NRI';
  eligibility_status: 'PENDING' | 'ELIGIBLE' | 'INELIGIBLE' | 'FEE_PENDING';
  proctor_user_id?: string;
}

export class StudentRegistryService {
  constructor(private db: DatabaseService) {}

  async registerStudent(input: RegisterStudentInput, actor: AuthActor): Promise<{ userId: string; profileId: string }> {
    const canCreate = await canAsync(actor, 'student.create', this.db);
    if (!canCreate) {
      throw new Error('FORBIDDEN: Only an authorized HOSTEL_OFFICE account may register students');
    }

    return this.db.transaction(async (client) => {
      const canonicalId = input.college_id.trim().toUpperCase();
      const userId = `usr_${canonicalId.toLowerCase()}`;
      const profileId = `prof_${canonicalId.toLowerCase()}`;
      const authService = new AuthService(this.db);
      const lockedPasswordHash = authService.generateLockedSentinelHash('LOCKED_INIT_PENDING');

      await client.query(
        `INSERT INTO users (id, college_id, email, full_name, phone, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE)`,
        [userId, canonicalId, input.email.trim().toLowerCase(), input.full_name.trim(), input.phone || null, lockedPasswordHash]
      );

      // Assign STUDENT role
      const roleRes = await client.query(`SELECT id FROM roles WHERE name = 'STUDENT'`);
      const roleId = roleRes.rows[0]?.id || 'role_student';

      await client.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
         VALUES ($1, $2, $3, 'STUDENT', NULL)`,
        [`ur_${userId}`, userId, roleId]
      );

      // Derive admission batch year if USN matches institutional pattern
      let admissionBatchYear: string | null = null;
      if (/^1SI[0-9]{2}[A-Z]{2}[0-9]{3}$/i.test(input.college_id)) {
        admissionBatchYear = `20${input.college_id.substring(3, 5)}`;
      }

      // Create authoritative student profile
      await client.query(
        `INSERT INTO student_profiles (
          id, user_id, college_id, college_ref_id, full_name, admission_batch_year, academic_year, department, gender, quota_category, eligibility_status, proctor_user_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          profileId,
          userId,
          input.college_id,
          actor.college_ref_id || 'col_sit_tumakuru',
          input.full_name,
          admissionBatchYear,
          input.academic_year,
          input.department,
          input.gender,
          input.quota_category,
          input.eligibility_status,
          input.proctor_user_id || null,
        ]
      );

      return { userId, profileId };
    });
  }

  async updateEligibility(
    studentProfileId: string,
    eligibilityStatus: 'PENDING' | 'ELIGIBLE' | 'INELIGIBLE' | 'FEE_PENDING',
    actor: AuthActor
  ): Promise<void> {
    if (!can(actor, 'student.manage')) {
      throw new Error('FORBIDDEN: Only authorized staff can update student eligibility');
    }

    await this.db.query(
      `UPDATE student_profiles SET eligibility_status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [eligibilityStatus, studentProfileId]
    );
  }

  async updatePriority(
    studentProfileId: string,
    priority: number,
    actor: AuthActor,
    options?: { reason?: string; buildingId?: string | null }
  ): Promise<{ previousPriority: number | null; newPriority: number; priorityStatus: 'PRIORITY_ASSIGNED' | 'PRIORITY_UPDATED' }> {
    const canEdit = await canAsync(actor, 'student.edit_priority', this.db);
    if (!canEdit) {
      throw new Error('FORBIDDEN: Only an authorized HOSTEL_OFFICE account can assign or edit student priority');
    }

    if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 1) {
      throw new Error('INVALID_PRIORITY: Priority number must be a positive integer (>= 1)');
    }

    const cleanReason = (options?.reason || '').trim();

    return this.db.transaction(async (client) => {
      const spRes = await client.query(
        `SELECT sp.*, u.college_ref_id, st.account_status, st.usn as student_usn
         FROM student_profiles sp
         JOIN users u ON sp.user_id = u.id
         LEFT JOIN students st ON sp.college_id = st.usn OR sp.user_id = st.user_id
         WHERE sp.id = $1 FOR UPDATE`,
        [studentProfileId]
      );
      if (spRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Student profile not found');
      }
      const sp = spRes.rows[0];
      if (sp.account_status === 'DEACTIVATED' || sp.account_status === 'SUSPENDED') {
        throw new Error(`ACCOUNT_DEACTIVATED: Cannot assign priority to ${sp.account_status} student account`);
      }

      const prevPriority: number | null =
        sp.assigned_priority !== null && sp.assigned_priority !== undefined
          ? Number(sp.assigned_priority)
          : null;

      // Updating/correcting an existing priority requires an explicit reason
      if (prevPriority !== null && prevPriority !== priority && !cleanReason) {
        throw new Error('REASON_REQUIRED: A clear audit reason is mandatory when updating an already assigned priority number');
      }

      // Enforce cohort-scoped priority uniqueness (within institution + academic year)
      const params: any[] = [priority, sp.academic_year, studentProfileId];
      let tenantFilter = '';
      if (sp.college_ref_id) {
        params.push(sp.college_ref_id);
        if (sp.college_ref_id === 'col_sit_tumakuru') {
          tenantFilter = `AND (u2.college_ref_id = $${params.length} OR u2.college_ref_id IS NULL)`;
        } else {
          tenantFilter = `AND u2.college_ref_id = $${params.length}`;
        }
      }
      const dupProfRes = await client.query(
        `SELECT sp2.id, sp2.college_id
         FROM student_profiles sp2
         JOIN users u2 ON sp2.user_id = u2.id
         WHERE sp2.assigned_priority = $1
           AND sp2.academic_year = $2
           AND sp2.id != $3
           ${tenantFilter}
         LIMIT 1`,
        params
      );
      if (dupProfRes.rows.length > 0) {
        throw new Error(
          `PRIORITY_CONFLICT: Priority #${priority} is already assigned to ${dupProfRes.rows[0].college_id} in Academic Year ${sp.academic_year}`
        );
      }

      const buildingId = options?.buildingId || null;
      if (buildingId) {
        const sypParams: any[] = [priority, sp.academic_year, buildingId, sp.college_id];
        let sypTenantFilter = '';
        if (sp.college_ref_id) {
          sypParams.push(sp.college_ref_id);
          if (sp.college_ref_id === 'col_sit_tumakuru') {
            sypTenantFilter = `AND (st2.college_ref_id = $${sypParams.length} OR st2.college_ref_id IS NULL)`;
          } else {
            sypTenantFilter = `AND st2.college_ref_id = $${sypParams.length}`;
          }
        }
        const dupSyp = await client.query(
          `SELECT syp.student_usn FROM student_year_priority syp
           LEFT JOIN students st2 ON syp.student_usn = st2.usn
           WHERE syp.assigned_priority = $1
             AND syp.academic_year = $2
             AND syp.building_id = $3
             AND syp.student_usn != $4
             ${sypTenantFilter}
           LIMIT 1`,
          sypParams
        );
        if (dupSyp.rows.length > 0) {
          throw new Error(
            `PRIORITY_CONFLICT: Priority #${priority} in building ${buildingId} (Year ${sp.academic_year}) is already assigned to ${dupSyp.rows[0].student_usn}`
          );
        }
      }

      const effectiveReason =
        cleanReason ||
        (prevPriority === null
          ? 'Initial Hostel Office priority assignment after admission verification'
          : 'Hostel Office priority verification confirmed');

      await client.query(
        `UPDATE student_profiles
         SET assigned_priority = $1,
             priority_assignment_source = 'MANUAL',
             priority_override_reason = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [priority, effectiveReason, studentProfileId]
      );

      // Keep student_year_priority in sync when institutional students row exists
      if (sp.student_usn) {
        const sypId = `syp_${String(sp.student_usn).toLowerCase()}_y${sp.academic_year}`;
        try {
          await client.query(
            `INSERT INTO student_year_priority (
              id, student_usn, academic_year, building_id, assigned_priority, priority_source, override_reason, assigned_by
            ) VALUES ($1, $2, $3, $4, $5, 'MANUAL', $6, $7)
            ON CONFLICT (student_usn, academic_year) DO UPDATE SET
              assigned_priority = EXCLUDED.assigned_priority,
              building_id = COALESCE(EXCLUDED.building_id, student_year_priority.building_id),
              priority_source = 'MANUAL',
              override_reason = EXCLUDED.override_reason,
              assigned_by = EXCLUDED.assigned_by,
              updated_at = CURRENT_TIMESTAMP`,
            [sypId, sp.student_usn, sp.academic_year, buildingId, priority, effectiveReason, actor.id]
          );
        } catch {}
      }

      // Sync active waiting room entry priority if already waiting
      await client.query(
        `UPDATE waiting_room_entries SET priority_number = $1
         WHERE student_id = $2 AND status IN ('WAITING', 'ADMITTED')`,
        [priority, studentProfileId]
      );

      const actionType = prevPriority === null ? 'PRIORITY_ASSIGNED' : 'PRIORITY_UPDATED';
      const auditId = `aud_prio_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, $3, 'STUDENT_PROFILE', $4, $5, $6, $7)`,
        [
          auditId,
          actor.id,
          actionType,
          studentProfileId,
          JSON.stringify({ priority: prevPriority, usn: sp.college_id, academicYear: sp.academic_year }),
          JSON.stringify({ priority, usn: sp.college_id, academicYear: sp.academic_year }),
          effectiveReason,
        ]
      );

      return {
        previousPriority: prevPriority,
        newPriority: priority,
        priorityStatus: prevPriority === null ? 'PRIORITY_ASSIGNED' : 'PRIORITY_UPDATED',
      };
    });
  }

  async getPriorityHistory(studentProfileId: string, actor: AuthActor) {
    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Students can only view their own priority history');
    }
    if (actor.role !== 'STUDENT') {
      const canView = can(actor, 'student.manage') || can(actor, 'audit.view');
      if (!canView) {
        throw new Error('FORBIDDEN: Insufficient permissions to view student priority history');
      }
    }

    const spRes = await this.db.query(
      `SELECT sp.id, sp.college_id, sp.assigned_priority, sp.priority_override_reason
       FROM student_profiles sp WHERE sp.id = $1`,
      [studentProfileId]
    );
    if (spRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Student profile not found');
    }
    const sp = spRes.rows[0];

    const logsRes = await this.db.query(
      `SELECT al.id, al.action, al.before_state, al.after_state, al.reason, al.created_at,
              u.college_id as actor_identifier, r.name as actor_role
       FROM audit_logs al
       LEFT JOIN users u ON al.actor_id = u.id
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE (al.action = 'PRIORITY_ASSIGNED' OR al.action = 'PRIORITY_UPDATED')
         AND (al.target_id = $1 OR al.target_id = $2)
       ORDER BY al.created_at DESC`,
      [studentProfileId, sp.college_id]
    );

    const hasUpdated = logsRes.rows.some((r: any) => r.action === 'PRIORITY_UPDATED');
    const priorityStatus =
      sp.assigned_priority == null
        ? 'PRIORITY_PENDING'
        : hasUpdated
        ? 'PRIORITY_UPDATED'
        : 'PRIORITY_ASSIGNED';

    const entries = logsRes.rows.map((r: any) => {
      let oldPriority: number | null = null;
      let newPriority: number | null = null;
      try {
        const before = r.before_state ? JSON.parse(r.before_state) : null;
        oldPriority = before?.priority ?? before?.assigned_priority ?? null;
      } catch {}
      try {
        const after = r.after_state ? JSON.parse(r.after_state) : null;
        newPriority = after?.priority ?? after?.assigned_priority ?? null;
      } catch {}
      return {
        id: r.id,
        action: r.action,
        oldPriority,
        newPriority,
        reason: r.reason,
        timestamp: r.created_at,
        actorRole: r.actor_role || 'HOSTEL_OFFICE',
        // Expose role-level reference safely without leaking staff contact email
        actorIdentifier: actor.role === 'STUDENT' ? 'Hostel Office' : (r.actor_identifier || 'SYSTEM'),
      };
    });

    return {
      studentProfileId: sp.id,
      usn: sp.college_id,
      assignedPriority: sp.assigned_priority ?? null,
      priorityStatus,
      entries,
    };
  }

  async updateStudentProfile(
    studentProfileId: string,
    data: {
      phone?: string;
      parent_name?: string;
      parent_relationship?: string;
      parent_phone?: string;
      parent_email?: string;
      local_guardian_name?: string;
      local_guardian_relationship?: string;
      local_guardian_phone?: string;
      local_guardian_email?: string;
      local_guardian_address?: string;
      proctor_name?: string;
      proctor_department?: string;
      fee_receipt_ref?: string;
    },
    actor: AuthActor
  ): Promise<void> {
    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot edit another student profile');
    }

    // Students can update their own personal/guardian details and provide fee receipt ref
    await this.db.query(
      `UPDATE student_profiles SET
        parent_name = COALESCE($1, parent_name),
        parent_relationship = COALESCE($2, parent_relationship),
        parent_phone = COALESCE($3, parent_phone),
        parent_email = COALESCE($4, parent_email),
        local_guardian_name = COALESCE($5, local_guardian_name),
        local_guardian_relationship = COALESCE($6, local_guardian_relationship),
        local_guardian_phone = COALESCE($7, local_guardian_phone),
        local_guardian_email = COALESCE($8, local_guardian_email),
        local_guardian_address = COALESCE($9, local_guardian_address),
        proctor_name = COALESCE($10, proctor_name),
        proctor_department = COALESCE($11, proctor_department),
        fee_receipt_ref = COALESCE($12, fee_receipt_ref),
        fee_status = CASE 
          WHEN $12 IS NOT NULL AND fee_status = 'UNPAID' THEN 'SUBMITTED' 
          ELSE fee_status 
        END,
        updated_at = CURRENT_TIMESTAMP
       WHERE id = $13`,
      [
        data.parent_name || null,
        data.parent_relationship || null,
        data.parent_phone || null,
        data.parent_email || null,
        data.local_guardian_name || null,
        data.local_guardian_relationship || null,
        data.local_guardian_phone || null,
        data.local_guardian_email || null,
        data.local_guardian_address || null,
        data.proctor_name || null,
        data.proctor_department || null,
        data.fee_receipt_ref || null,
        studentProfileId,
      ]
    );

    if (data.phone) {
      const pRes = await this.db.query(`SELECT user_id FROM student_profiles WHERE id = $1`, [studentProfileId]);
      if (pRes.rows.length > 0) {
        await this.db.query(`UPDATE users SET phone = $1 WHERE id = $2`, [data.phone, pRes.rows[0].user_id]);
      }
    }
  }

  async submitStudentProfile(studentProfileId: string, actor: AuthActor): Promise<void> {
    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot submit on behalf of another student');
    }

    await this.db.query(
      `UPDATE student_profiles SET 
        profile_submitted = TRUE, 
        profile_submitted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP 
       WHERE id = $1`,
      [studentProfileId]
    );
  }

  /**
   * Authoritative staff-controlled fee verification.
   * Student timestamp or submission is NEVER trusted automatically.
   */
  async verifyFeePayment(
    studentProfileId: string,
    data: {
      status: 'VERIFIED' | 'REJECTED';
      verifiedPaymentTimestamp?: string;
      eligibilityStatus?: 'ELIGIBLE' | 'FEE_PENDING' | 'INELIGIBLE';
    },
    actor: AuthActor
  ): Promise<void> {
    if (!can(actor, 'fee.verify')) {
      throw new Error('FORBIDDEN: Only Hostel Office or Admin can verify fee payment');
    }

    const paymentTs = data.verifiedPaymentTimestamp || new Date().toISOString();
    const eligibility = data.eligibilityStatus || (data.status === 'VERIFIED' ? 'ELIGIBLE' : 'FEE_PENDING');

    await this.db.transaction(async (client) => {
      const prevRes = await client.query(`SELECT * FROM student_profiles WHERE id = $1`, [studentProfileId]);
      if (prevRes.rows.length === 0) throw new Error('NOT_FOUND: Student profile not found');
      const prev = prevRes.rows[0];

      await client.query(
        `UPDATE student_profiles SET
          fee_status = $1,
          fee_payment_timestamp = $2,
          fee_verified_by = $3,
          fee_verified_at = CURRENT_TIMESTAMP,
          eligibility_status = $4,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = $5`,
        [data.status, paymentTs, actor.id, eligibility, studentProfileId]
      );

      // Record audit log
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'FEE_VERIFIED', 'STUDENT_PROFILE', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          studentProfileId,
          JSON.stringify({ fee_status: prev.fee_status, eligibility_status: prev.eligibility_status }),
          JSON.stringify({ fee_status: data.status, fee_payment_timestamp: paymentTs, eligibility_status: eligibility }),
          `Authoritative fee verification by ${actor.role}`,
        ]
      );
    });
  }

  /**
   * Deterministic payment-based priority calculation across an allocation pool / academic year.
   * Orders valid verified fee payments chronologically, breaking ties consistently by USN/college_id.
   */
  async recalculatePrioritiesByPayment(
    academicYear: number,
    quotaCategory: string,
    actor: AuthActor
  ): Promise<{ updatedCount: number }> {
    if (!can(actor, 'student.edit_priority')) {
      throw new Error('FORBIDDEN: Only authorized staff can calculate or assign priorities');
    }

    return this.db.transaction(async (client) => {
      // Clear priorities temporarily in transaction to allow conflict-free renumbering
      await client.query(
        `UPDATE student_profiles SET assigned_priority = NULL
         WHERE academic_year = $1 AND quota_category = $2 AND fee_status = 'VERIFIED'`,
        [academicYear, quotaCategory]
      );

      const res = await client.query(
        `SELECT id, college_id, fee_payment_timestamp, assigned_priority
         FROM student_profiles
         WHERE academic_year = $1 AND quota_category = $2 AND fee_status = 'VERIFIED'
         ORDER BY fee_payment_timestamp ASC, college_id ASC`,
        [academicYear, quotaCategory]
      );

      let rank = 1;
      let count = 0;
      for (const row of res.rows) {
        await client.query(
          `UPDATE student_profiles SET 
            assigned_priority = $1, 
            priority_assignment_source = 'AUTOMATIC_FEE',
            updated_at = CURRENT_TIMESTAMP 
           WHERE id = $2`,
          [rank, row.id]
        );

        await client.query(
          `UPDATE waiting_room_entries SET priority_number = $1 WHERE student_id = $2 AND status = 'WAITING'`,
          [rank, row.id]
        );
        count++;
        rank++;
      }
      return { updatedCount: count };
    });
  }

  /**
   * Published Terms & Acknowledgement
   */
  async getLatestTerms() {
    const res = await this.db.query(
      `SELECT * FROM terms_documents WHERE is_published = TRUE ORDER BY version DESC LIMIT 1`
    );
    return res.rows[0] || null;
  }

  async getStudentTermsStatus(studentProfileId: string) {
    const latestTerms = await this.getLatestTerms();
    if (!latestTerms) return { accepted: true, requiredVersion: 0 };

    const ackRes = await this.db.query(
      `SELECT * FROM terms_acknowledgements WHERE student_id = $1 AND terms_version = $2`,
      [studentProfileId, latestTerms.version]
    );

    return {
      accepted: ackRes.rows.length > 0,
      terms: latestTerms,
      acknowledgement: ackRes.rows[0] || null,
    };
  }

  async acceptTerms(studentProfileId: string, termsVersion: number, actor: AuthActor, ipAddress?: string): Promise<void> {
    if (!can(actor, 'terms.accept')) {
      throw new Error('FORBIDDEN: Insufficient permissions to accept hostel terms');
    }

    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot accept terms on behalf of another student');
    }

    const termsRes = await this.db.query(
      `SELECT id FROM terms_documents WHERE version = $1 AND is_published = TRUE`,
      [termsVersion]
    );
    if (termsRes.rows.length === 0) {
      throw new Error('INVALID_TERMS: Specified terms version not found or unpublished');
    }

    const ackId = `ack_${studentProfileId}_v${termsVersion}`;
    await this.db.query(
      `INSERT INTO terms_acknowledgements (id, student_id, terms_document_id, terms_version, ip_address)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (student_id, terms_version) DO NOTHING`,
      [ackId, studentProfileId, termsRes.rows[0].id, termsVersion, ipAddress || '127.0.0.1']
    );
  }

  async listStudents(actor: AuthActor, filters?: { academicYear?: number; quota?: string; search?: string }) {
    if (!can(actor, 'student.manage') && !can(actor, 'student.view_self')) {
      throw new Error('FORBIDDEN: Insufficient permissions to view student registry');
    }

    let sql = `
      SELECT sp.*, u.email, u.phone,
             st.account_status, st.onboarding_status, st.branch as student_branch, st.admission_year as student_admission_year,
             st.current_semester as student_semester,
             wre.status as waiting_status, wre.priority_number as live_priority,
             a.id as allocation_id, a.seat_id as allocated_seat_id, a.status as allocation_status,
             ta.accepted_at as terms_accepted_at
      FROM student_profiles sp
      JOIN users u ON sp.user_id = u.id
      LEFT JOIN students st ON sp.user_id = st.user_id
      LEFT JOIN waiting_room_entries wre ON sp.id = wre.student_id
      LEFT JOIN allocations a ON sp.id = a.student_id AND a.status = 'CURRENT'
      LEFT JOIN terms_acknowledgements ta ON sp.id = ta.student_id AND ta.terms_version = 1
      WHERE 1=1
    `;
    const params: any[] = [];

    if (actor.college_ref_id) {
      params.push(actor.college_ref_id);
      if (actor.college_ref_id === 'col_sit_tumakuru') {
        sql += ` AND (u.college_ref_id = $${params.length} OR u.college_ref_id IS NULL)`;
      } else {
        sql += ` AND u.college_ref_id = $${params.length}`;
      }
    }

    if (filters?.academicYear) {
      params.push(filters.academicYear);
      sql += ` AND sp.academic_year = $${params.length}`;
    }

    if (filters?.quota) {
      params.push(filters.quota);
      sql += ` AND sp.quota_category = $${params.length}`;
    }

    if (filters?.search) {
      params.push(`%${filters.search}%`);
      sql += ` AND (sp.full_name ILIKE $${params.length} OR sp.college_id ILIKE $${params.length})`;
    }

    sql += ` ORDER BY sp.college_id ASC`;

    const res = await this.db.query(sql, params);
    let updatedTargets = new Set<string>();
    try {
      const updRes = await this.db.query(
        `SELECT DISTINCT target_id FROM audit_logs WHERE action = 'PRIORITY_UPDATED'`
      );
      updatedTargets = new Set(updRes.rows.map((r: any) => r.target_id));
    } catch {}

    const enriched = res.rows.map((row: any) => ({
      ...row,
      priority_status:
        row.assigned_priority == null
          ? 'PRIORITY_PENDING'
          : updatedTargets.has(row.id) || updatedTargets.has(row.college_id)
          ? 'PRIORITY_UPDATED'
          : 'PRIORITY_ASSIGNED',
    }));

    enriched.sort((a: any, b: any) => {
      const pa = a.assigned_priority != null ? Number(a.assigned_priority) : 999999;
      const pb = b.assigned_priority != null ? Number(b.assigned_priority) : 999999;
      if (pa !== pb) return pa - pb;
      return String(a.college_id || '').localeCompare(String(b.college_id || ''));
    });

    return enriched;
  }

  async getProfile(studentProfileId: string, actor: AuthActor) {
    if (!can(actor, 'student.view_self', { resource_type: 'STUDENT', student_id: studentProfileId }) && !can(actor, 'student.manage')) {
      throw new Error('FORBIDDEN: Access denied to student profile');
    }

    const res = await this.db.query(
      `SELECT sp.*, u.email, u.phone, 
              a.seat_id as allocated_seat_id,
              s.seat_label as allocated_seat_label,
              r.room_number as allocated_room_number,
              fl.floor_number as allocated_floor_number,
              fl.label as allocated_floor_name,
              b.name as allocated_building_name
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN allocations a ON sp.id = a.student_id AND a.status = 'CURRENT'
       LEFT JOIN seats s ON a.seat_id = s.id
       LEFT JOIN rooms r ON s.room_id = r.id
       LEFT JOIN floors fl ON r.floor_id = fl.id
       LEFT JOIN buildings b ON fl.building_id = b.id
       WHERE sp.id = $1`,
      [studentProfileId]
    );

    if (res.rows.length === 0) {
      throw new Error('NOT_FOUND: Student profile not found');
    }

    const profile = res.rows[0];
    let hasUpdated = false;
    if (profile.assigned_priority != null) {
      try {
        const updCheck = await this.db.query(
          `SELECT id FROM audit_logs WHERE action = 'PRIORITY_UPDATED' AND (target_id = $1 OR target_id = $2) LIMIT 1`,
          [profile.id, profile.college_id]
        );
        hasUpdated = updCheck.rows.length > 0;
      } catch {}
    }

    return {
      ...profile,
      priority_status:
        profile.assigned_priority == null
          ? 'PRIORITY_PENDING'
          : hasUpdated
          ? 'PRIORITY_UPDATED'
          : 'PRIORITY_ASSIGNED',
    };
  }
}
