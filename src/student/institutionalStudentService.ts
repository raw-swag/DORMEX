import { DatabaseService } from '../db/index.js';
import { AuthActor, can } from '../auth/policy.js';
import { AuthService } from '../auth/service.js';
import crypto from 'crypto';
import {
  StudentRecord,
  StudentYearPriorityRecord,
  BuildingEligibilityPolicy,
  StudentImportRow,
  StudentImportResult,
  MandatoryOnboardingData,
  validateInstitutionalUsn,
  parseInstitutionalUsn,
  normalizeUsn,
  generateInstitutionalEmail,
} from './studentModel.js';

export class InstitutionalStudentService {
  constructor(private db: DatabaseService) {}

  /**
   * Register a single real institutional student with USN as PRIMARY KEY.
   * Secure credential generation: never default to predictable passwords like 'password' or USN derivations.
   * Generates a single-use random activation voucher token.
   */
  async registerStudent(
    input: {
      usn: string;
      full_name: string;
      email?: string;
      phone?: string;
      academic_year?: number;
      current_semester?: number;
      gender?: 'MALE' | 'FEMALE' | 'OTHER';
    },
    actor: AuthActor
  ): Promise<{ student: StudentRecord; activationToken: string }> {
    if (!can(actor, 'student.manage')) {
      throw new Error('FORBIDDEN: Only authorized administrative staff can register institutional students');
    }

    const cleanUsn = normalizeUsn(input.usn);
    if (!validateInstitutionalUsn(cleanUsn)) {
      throw new Error(`INVALID_USN_FORMAT: USN "${cleanUsn}" does not conform to institutional pattern (1SI/4SI)<2-digit year><branch><3-digits> (e.g. 1SI25CS217 or 4SI26CS174)`);
    }

    const parsed = parseInstitutionalUsn(cleanUsn)!;
    const admissionYear = parsed.admissionYear;
    const branch = parsed.branch;
    const academicYear = input.academic_year || 1;
    const semester = input.current_semester || 1;
    const gender = input.gender || 'MALE';
    const institutionalEmail = input.email ? input.email.trim().toLowerCase() : generateInstitutionalEmail(cleanUsn);

    return this.db.transaction(async (client) => {
      // 1. Check duplicate USN in students or aliases
      const dupUsn = await client.query('SELECT usn FROM students WHERE usn = $1', [cleanUsn]);
      if (dupUsn.rows.length > 0) {
        throw new Error(`DUPLICATE_USN: Student with USN ${cleanUsn} already exists in institutional registry`);
      }

      const dupAlias = await client.query('SELECT student_usn FROM student_usn_aliases WHERE alias_usn = $1', [cleanUsn]);
      if (dupAlias.rows.length > 0) {
        throw new Error(`DUPLICATE_USN_ALIAS: USN ${cleanUsn} is already registered as an alias for student ${dupAlias.rows[0].student_usn}`);
      }

      // 2. Check duplicate Email
      const dupEmail = await client.query('SELECT usn FROM students WHERE email = $1', [institutionalEmail]);
      if (dupEmail.rows.length > 0) {
        throw new Error(`DUPLICATE_EMAIL: Student with email ${institutionalEmail} already exists`);
      }

      // 3. Create or resolve institutional user account with cryptographically random unassigned password
      const userId = `usr_${cleanUsn.toLowerCase()}`;
      // Generate unguessable random temporary hash marked UNASSIGNED
      const unassignedHash = `UNASSIGNED_${crypto.randomBytes(24).toString('hex')}`;

      await client.query(
        `INSERT INTO users (id, college_id, email, full_name, phone, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, email = EXCLUDED.email`,
        [userId, cleanUsn, institutionalEmail, input.full_name.trim(), input.phone || null, unassignedHash]
      );

      // Assign STUDENT role
      const roleRes = await client.query(`SELECT id FROM roles WHERE name = 'STUDENT'`);
      const roleId = roleRes.rows[0]?.id || 'role_student';
      await client.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
         VALUES ($1, $2, $3, 'STUDENT', NULL)
         ON CONFLICT (id) DO NOTHING`,
        [`ur_${userId}`, userId, roleId]
      );

      // Generate single-use random activation voucher token (48 chars hex)
      const rawActivationToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawActivationToken).digest('hex');
      const tokenId = `act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // Strict 24 hours voucher validity

      await client.query(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
         VALUES ($1, $2, $3, 'ACTIVATION', $4, $5)`,
        [tokenId, userId, tokenHash, expiresAt.toISOString(), 'REGISTRATION']
      );

      // 4. Insert into students table (USN PRIMARY KEY)
      const res = await client.query(
        `INSERT INTO students (
          usn, user_id, full_name, email, phone, admission_year, branch, academic_year, current_semester, gender, account_status, eligibility_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE', 'PENDING')
        RETURNING *`,
        [
          cleanUsn,
          userId,
          input.full_name.trim(),
          institutionalEmail,
          input.phone || null,
          admissionYear,
          branch,
          academicYear,
          semester,
          gender,
        ]
      );

      // 5. Ensure student_profiles compatibility record exists for allocation engine & foreign keys
      const profileId = `prof_${cleanUsn.toLowerCase()}`;
      await client.query(
        `INSERT INTO student_profiles (
          id, user_id, college_id, full_name, admission_batch_year, academic_year, department, gender, quota_category, eligibility_status, profile_submitted
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'GENERAL', 'PENDING', FALSE)
        ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, college_id = EXCLUDED.college_id`,
        [
          profileId,
          userId,
          cleanUsn,
          input.full_name.trim(),
          String(admissionYear),
          academicYear,
          branch,
          gender,
        ]
      );

      // 6. Audit log registration
      const auditId = `aud_reg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'STUDENT_REGISTERED', 'STUDENT', $3, $4)`,
        [auditId, actor.id, cleanUsn, `Registered student ${cleanUsn} (${input.full_name.trim()}) with institutional email ${institutionalEmail}`]
      );

      return {
        student: res.rows[0],
        activationToken: rawActivationToken,
      };
    });
  }

  /**
   * Import batch of students transactionally with validation report.
   * Auto-derives institutional email and initializes profile as INCOMPLETE.
   * Never sends automatic emails or assigns default predictable passwords.
   */
  async importStudentsCsv(rows: StudentImportRow[], actor: AuthActor): Promise<StudentImportResult> {
    if (!can(actor, 'student.manage')) {
      throw new Error('FORBIDDEN: Only authorized administrative staff can import student registries');
    }

    const result: StudentImportResult = {
      total_processed: rows.length,
      inserted: 0,
      updated: 0,
      rejected: [],
      report_timestamp: new Date().toISOString(),
    };

    for (const row of rows) {
      const rawUsn = normalizeUsn(row.usn);
      if (!rawUsn) {
        result.rejected.push({ usn: 'UNKNOWN', reason: 'USN is required' });
        continue;
      }
      if (!validateInstitutionalUsn(rawUsn)) {
        result.rejected.push({ usn: rawUsn, reason: 'Invalid institutional USN format (expected (1SI/4SI)<year><branch><seq>)' });
        continue;
      }
      if (!row.full_name || !row.full_name.trim()) {
        result.rejected.push({ usn: rawUsn, reason: 'Missing mandatory full_name' });
        continue;
      }

      try {
        await this.registerStudent(
          {
            usn: rawUsn,
            full_name: row.full_name,
            email: row.email,
            phone: row.phone,
            academic_year: row.academic_year,
            current_semester: row.current_semester,
            gender: row.gender,
          },
          actor
        );
        result.inserted++;
      } catch (err: any) {
        result.rejected.push({ usn: rawUsn, reason: err.message || 'Import error' });
      }
    }

    return result;
  }

  /**
   * Transition temporary 4SI USN to official 1SI USN (or re-assign authorized USN).
   * - Retains immutable user_id and profile_id.
   * - Records historical alias in student_usn_aliases.
   * - Atomically updates students, student_profiles, and users college_id/email without breaking allocation ties.
   * - Strictly audited.
   */
  async updateStudentUsn(
    currentUsn: string,
    newUsn: string,
    reason: string,
    actor: AuthActor
  ): Promise<{ success: boolean; previousUsn: string; currentUsn: string }> {
    if (!can(actor, 'student.manage')) {
      throw new Error('FORBIDDEN: Only authorized administrative staff can update student USNs');
    }

    const cleanCurrent = normalizeUsn(currentUsn);
    const cleanNew = normalizeUsn(newUsn);

    if (!cleanCurrent || !cleanNew) {
      throw new Error('MISSING_USN: Both current and new USN are required');
    }
    if (cleanCurrent === cleanNew) {
      throw new Error('IDENTICAL_USN: New USN cannot be identical to current USN');
    }
    if (!validateInstitutionalUsn(cleanNew)) {
      throw new Error(`INVALID_NEW_USN: New USN "${cleanNew}" is not a valid institutional USN`);
    }

    const parsedNew = parseInstitutionalUsn(cleanNew)!;
    const newEmail = generateInstitutionalEmail(cleanNew);

    return this.db.transaction(async (client) => {
      // 1. Verify student exists
      const stuRes = await client.query('SELECT * FROM students WHERE usn = $1 FOR UPDATE', [cleanCurrent]);
      if (stuRes.rows.length === 0) {
        throw new Error(`STUDENT_NOT_FOUND: Student with USN ${cleanCurrent} does not exist`);
      }
      const student = stuRes.rows[0];

      // 2. Ensure new USN is not in use by any other student or alias
      const conflictStu = await client.query('SELECT usn FROM students WHERE usn = $1', [cleanNew]);
      if (conflictStu.rows.length > 0) {
        throw new Error(`USN_IN_USE: USN ${cleanNew} is already active for another student`);
      }

      const conflictAlias = await client.query('SELECT student_usn FROM student_usn_aliases WHERE alias_usn = $1', [cleanNew]);
      if (conflictAlias.rows.length > 0) {
        throw new Error(`ALIAS_IN_USE: USN ${cleanNew} is already registered as an alias for ${conflictAlias.rows[0].student_usn}`);
      }

      // 3. Record old USN as an alias pointing to cleanNew first
      const aliasId = `alias_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const aliasType = cleanCurrent.startsWith('4SI') ? 'TEMPORARY_4SI' : 'REASSIGNMENT';

      // 4. Update foreign references from cleanCurrent to temporary detached or defer
      // Because students.usn is PRIMARY KEY and referenced by student_year_priority and building_eligibility_policies:
      // First update student_year_priority and building_eligibility_policies to null / new target
      // Or simply UPDATE students SET usn = cleanNew, email = newEmail, admission_year = parsedNew.admissionYear, branch = parsedNew.branch WHERE usn = cleanCurrent!
      await client.query(
        `UPDATE students 
         SET usn = $1, email = $2, admission_year = $3, branch = $4, updated_at = CURRENT_TIMESTAMP
         WHERE usn = $5`,
        [cleanNew, newEmail, parsedNew.admissionYear, parsedNew.branch, cleanCurrent]
      );

      // Now insert historical alias
      await client.query(
        `INSERT INTO student_usn_aliases (id, student_usn, alias_usn, alias_type, reason, authorized_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [aliasId, cleanNew, cleanCurrent, aliasType, reason.trim(), actor.id]
      );

      // 5. Update users table college_id and email
      await client.query(
        `UPDATE users SET college_id = $1, email = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
        [cleanNew, newEmail, student.user_id]
      );

      // 6. Update student_profiles college_id and admission_batch_year
      await client.query(
        `UPDATE student_profiles SET college_id = $1, admission_batch_year = $2, department = $3, updated_at = CURRENT_TIMESTAMP WHERE user_id = $4`,
        [cleanNew, String(parsedNew.admissionYear), parsedNew.branch, student.user_id]
      );

      // 10. Audit Log emission
      const auditId = `aud_usn_chg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'STUDENT_USN_UPDATED', 'STUDENT', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          cleanNew,
          JSON.stringify({ usn: cleanCurrent, email: student.email }),
          JSON.stringify({ usn: cleanNew, email: newEmail }),
          reason.trim(),
        ]
      );

      return {
        success: true,
        previousUsn: cleanCurrent,
        currentUsn: cleanNew,
      };
    });
  }

  /**
   * Submit mandatory onboarding details.
   * Performs strict server-side validation of all mandatory fields.
   * Only transitions profile to COMPLETE if all mandatory fields satisfy validation.
   */
  async submitMandatoryOnboarding(
    studentProfileId: string,
    data: MandatoryOnboardingData,
    actor: AuthActor
  ): Promise<{ success: boolean; profileStatus: 'COMPLETE'; message: string }> {
    if (actor.role === 'STUDENT' && actor.student_profile_id !== studentProfileId) {
      throw new Error('FORBIDDEN: Cannot submit mandatory onboarding for another student');
    }

    // Strict Server-Side Validation:
    const phoneClean = (data.student_phone || '').trim();
    if (!phoneClean || !/^[6-9]\d{9}$/.test(phoneClean)) {
      throw new Error('INVALID_PHONE: Valid 10-digit Indian mobile number is required (starts with 6-9)');
    }

    const dobClean = (data.date_of_birth || '').trim();
    if (!dobClean || isNaN(Date.parse(dobClean))) {
      throw new Error('INVALID_DOB: Valid date of birth is required');
    }

    const parentNameClean = (data.parent_name || '').trim();
    if (!parentNameClean || parentNameClean.length < 2) {
      throw new Error('INVALID_PARENT_NAME: Parent / Guardian full name is required');
    }

    const parentRelClean = (data.parent_relationship || '').trim();
    if (!parentRelClean) {
      throw new Error('INVALID_PARENT_REL: Parent relationship is required (e.g. Father, Mother, Guardian)');
    }

    const parentPhoneClean = (data.parent_phone || '').trim();
    if (!parentPhoneClean || !/^[6-9]\d{9}$/.test(parentPhoneClean)) {
      throw new Error('INVALID_PARENT_PHONE: Valid 10-digit parent mobile number is required');
    }

    const addressClean = (data.permanent_address || '').trim();
    if (!addressClean || addressClean.length < 5) {
      throw new Error('INVALID_ADDRESS: Permanent address is required (minimum 5 characters)');
    }

    const cityClean = (data.city || '').trim();
    if (!cityClean) {
      throw new Error('INVALID_CITY: Permanent city is required');
    }

    const stateClean = (data.state || '').trim();
    if (!stateClean) {
      throw new Error('INVALID_STATE: Permanent state is required');
    }

    const pincodeClean = (data.pincode || '').trim();
    if (!pincodeClean || !/^\d{6}$/.test(pincodeClean)) {
      throw new Error('INVALID_PINCODE: Valid 6-digit Indian PIN code is required');
    }

    return this.db.transaction(async (client) => {
      const pRes = await client.query('SELECT * FROM student_profiles WHERE id = $1 FOR UPDATE', [studentProfileId]);
      if (pRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Student profile not found');
      }

      // Update student_profiles with validated details & mark profile_submitted = TRUE, profile_status = 'COMPLETE'
      // Note: Fee verification and fee_status belong strictly to Hostel Office staff.
      // Mandatory resident onboarding updates personal/contact info only and never alters fee_status.
      await client.query(
        `UPDATE student_profiles SET
          date_of_birth = $1,
          student_phone = $2,
          parent_name = $3,
          parent_relationship = $4,
          parent_phone = $5,
          permanent_address = $6,
          city = $7,
          state = $8,
          pincode = $9,
          local_guardian_name = $10,
          local_guardian_relationship = $11,
          local_guardian_phone = $12,
          local_guardian_address = $13,
          profile_submitted = TRUE,
          profile_status = 'COMPLETE',
          profile_submitted_at = CURRENT_TIMESTAMP,
          onboarding_completed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = $14`,
        [
          dobClean,
          phoneClean,
          parentNameClean,
          parentRelClean,
          parentPhoneClean,
          addressClean,
          cityClean,
          stateClean,
          pincodeClean,
          data.local_guardian_name?.trim() || null,
          data.local_guardian_relationship?.trim() || null,
          data.local_guardian_phone?.trim() || null,
          data.local_guardian_address?.trim() || null,
          studentProfileId,
        ]
      );

      // Update users phone
      const userId = pRes.rows[0].user_id;
      await client.query('UPDATE users SET phone = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [phoneClean, userId]);

      // Update students phone if exists
      await client.query('UPDATE students SET phone = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2', [phoneClean, userId]);

      // Audit Log
      const auditId = `aud_onb_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'STUDENT_ONBOARDING_COMPLETED', 'STUDENT_PROFILE', $3, 'Student successfully completed mandatory institutional onboarding profile')`,
        [auditId, actor.id, studentProfileId]
      );

      return {
        success: true,
        profileStatus: 'COMPLETE',
        message: 'Mandatory profile verification successfully completed! You now have full dashboard access.',
      };
    });
  }

  /**
   * Check profile completeness for a student profile
   */
  async checkProfileCompleteness(studentProfileId: string): Promise<{
    isComplete: boolean;
    missingFields: string[];
    profileSubmitted: boolean;
  }> {
    const res = await this.db.query(
      `SELECT sp.*, u.phone as student_phone 
       FROM student_profiles sp 
       JOIN users u ON sp.user_id = u.id 
       WHERE sp.id = $1`,
      [studentProfileId]
    );

    if (res.rows.length === 0) {
      return { isComplete: false, missingFields: ['PROFILE_NOT_FOUND'], profileSubmitted: false };
    }

    const row = res.rows[0];
    const missing: string[] = [];

    if (!row.student_phone) missing.push('student_phone');
    if (!row.parent_name) missing.push('parent_name');
    if (!row.parent_phone) missing.push('parent_phone');
    if (!row.parent_relationship) missing.push('parent_relationship');
    if (!row.permanent_address) missing.push('permanent_address');
    if (!row.city) missing.push('city');
    if (!row.state) missing.push('state');
    if (!row.pincode) missing.push('pincode');
    if (!row.date_of_birth) missing.push('date_of_birth');

    const isComplete = missing.length === 0 && row.profile_submitted === true && row.profile_status === 'COMPLETE';

    return {
      isComplete,
      missingFields: missing,
      profileSubmitted: row.profile_submitted === true,
    };
  }

  /**
   * Manage student year priority by academic year, building, and semester
   */
  async setStudentYearPriority(
    params: {
      studentUsn: string;
      academicYear: number;
      assignedPriority: number;
      buildingId?: string | null;
      semester?: number | null;
      source?: 'AUTOMATIC_FEE' | 'MANUAL' | 'OVERRIDE';
      overrideReason?: string | null;
    },
    actor: AuthActor
  ): Promise<StudentYearPriorityRecord> {
    if (!can(actor, 'student.edit_priority')) {
      throw new Error('FORBIDDEN: Only authorized administrative staff can assign yearwise student priority');
    }

    const cleanUsn = normalizeUsn(params.studentUsn);
    return this.db.transaction(async (client) => {
      const stuRes = await client.query('SELECT usn FROM students WHERE usn = $1', [cleanUsn]);
      if (stuRes.rows.length === 0) {
        throw new Error(`STUDENT_NOT_FOUND: Student with USN ${cleanUsn} does not exist in institutional records`);
      }

      const prevPriorityRes = await client.query(
        'SELECT * FROM student_year_priority WHERE student_usn = $1 AND academic_year = $2',
        [cleanUsn, params.academicYear]
      );
      const beforeState = prevPriorityRes.rows[0] ? JSON.stringify(prevPriorityRes.rows[0]) : null;

      if (params.buildingId) {
        const conflictRes = await client.query(
          `SELECT student_usn FROM student_year_priority 
           WHERE academic_year = $1 AND building_id = $2 AND assigned_priority = $3 AND student_usn != $4`,
          [params.academicYear, params.buildingId, params.assignedPriority, cleanUsn]
        );
        if (conflictRes.rows.length > 0) {
          throw new Error(`PRIORITY_CONFLICT: Priority rank ${params.assignedPriority} in building ${params.buildingId} for academic year ${params.academicYear} is already assigned to student ${conflictRes.rows[0].student_usn}`);
        }
      }

      const id = `syp_${cleanUsn.toLowerCase()}_y${params.academicYear}`;
      const res = await client.query(
        `INSERT INTO student_year_priority (
          id, student_usn, academic_year, building_id, semester, assigned_priority, priority_source, override_reason, assigned_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (student_usn, academic_year) DO UPDATE SET
          assigned_priority = EXCLUDED.assigned_priority,
          building_id = EXCLUDED.building_id,
          semester = EXCLUDED.semester,
          priority_source = EXCLUDED.priority_source,
          override_reason = EXCLUDED.override_reason,
          assigned_by = EXCLUDED.assigned_by,
          updated_at = CURRENT_TIMESTAMP
        RETURNING *`,
        [
          id,
          cleanUsn,
          params.academicYear,
          params.buildingId || null,
          params.semester || null,
          params.assignedPriority,
          params.source || 'MANUAL',
          params.overrideReason || null,
          actor.id,
        ]
      );

      const profId = `prof_${cleanUsn.toLowerCase()}`;
      try {
        await client.query(
          `UPDATE student_profiles SET assigned_priority = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 OR college_id = $3`,
          [params.assignedPriority, profId, cleanUsn]
        );
      } catch {
        // Multi-building priority isolated
      }

      const auditId = `aud_syp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, 'PRIORITY_ASSIGNED', 'STUDENT_YEAR_PRIORITY', $3, $4, $5, $6)`,
        [
          auditId,
          actor.id,
          cleanUsn,
          beforeState,
          JSON.stringify(res.rows[0]),
          params.overrideReason || 'Administrative priority update',
        ]
      );

      return res.rows[0];
    });
  }

  /**
   * Get student record by USN or Alias
   */
  async getStudentByUsn(usn: string, actor: AuthActor): Promise<StudentRecord | null> {
    const cleanUsn = normalizeUsn(usn);
    if (actor.role === 'STUDENT' && actor.college_id.toUpperCase() !== cleanUsn) {
      throw new Error('FORBIDDEN: Students can only view their own institutional record');
    }

    // Check primary USN
    const res = await this.db.query('SELECT * FROM students WHERE usn = $1', [cleanUsn]);
    if (res.rows.length > 0) return res.rows[0];

    // Check aliases
    const aliasRes = await this.db.query(
      `SELECT s.* FROM students s
       JOIN student_usn_aliases sua ON s.usn = sua.student_usn
       WHERE sua.alias_usn = $1`,
      [cleanUsn]
    );
    return aliasRes.rows[0] || null;
  }

  /**
   * List students with filtering
   */
  async listStudents(
    query: {
      search?: string;
      academic_year?: number;
      branch?: string;
      eligibility_status?: string;
      building_id?: string;
    },
    actor: AuthActor
  ): Promise<any[]> {
    if (actor.role === 'STUDENT') {
      throw new Error('FORBIDDEN: Only authorized staff can view student population rosters');
    }

    let sql = `
      SELECT s.*, syp.assigned_priority as yearwise_priority, syp.building_id as priority_building_id
      FROM students s
      LEFT JOIN student_year_priority syp ON s.usn = syp.student_usn AND s.academic_year = syp.academic_year
      WHERE 1=1
    `;
    const params: any[] = [];

    if (query.academic_year) {
      params.push(query.academic_year);
      sql += ` AND s.academic_year = $${params.length}`;
    }
    if (query.branch) {
      params.push(query.branch.toUpperCase());
      sql += ` AND s.branch = $${params.length}`;
    }
    if (query.eligibility_status) {
      params.push(query.eligibility_status);
      sql += ` AND s.eligibility_status = $${params.length}`;
    }
    if (query.search) {
      params.push(`%${query.search.trim()}%`);
      sql += ` AND (s.usn ILIKE $${params.length} OR s.full_name ILIKE $${params.length} OR s.email ILIKE $${params.length})`;
    }

    sql += ' ORDER BY s.academic_year ASC, syp.assigned_priority ASC NULLS LAST, s.usn ASC';
    const res = await this.db.query(sql, params);
    return res.rows;
  }
}
