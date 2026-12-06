import { DatabaseService } from '../db/index.js';
import { AuthActor, can, canAsync } from '../auth/policy.js';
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
      quota_category?: 'GENERAL' | 'MERIT' | 'SPORTS' | 'PWD' | 'NRI';
      assigned_priority?: number | null;
      priority_reason?: string;
      building_id?: string | null;
    },
    actor: AuthActor
  ): Promise<{ student: StudentRecord; activationToken: string; assignedPriority: number | null; priorityStatus: string }> {
    const canCreate = await canAsync(actor, 'student.create', this.db);
    if (!canCreate) {
      throw new Error('FORBIDDEN: Only an authorized HOSTEL_OFFICE account may register institutional students');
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
    const quotaCategory = input.quota_category || 'GENERAL';
    if (!input.full_name || typeof input.full_name !== 'string' || !input.full_name.trim()) {
      throw new Error('VALIDATION_FAILED: Student full_name is required');
    }
    const institutionalEmail = input.email ? input.email.trim().toLowerCase() : generateInstitutionalEmail(cleanUsn);

    let initialPriority: number | null = null;
    if (input.assigned_priority !== undefined && input.assigned_priority !== null && String(input.assigned_priority).trim() !== '') {
      const pNum = Number(input.assigned_priority);
      if (!Number.isInteger(pNum) || pNum < 1) {
        throw new Error('INVALID_PRIORITY: Priority number must be a positive integer (>= 1)');
      }
      initialPriority = pNum;
    }

    return this.db.transaction(async (client) => {
      // 1. Check duplicate USN in students, users, or aliases (case-insensitive)
      const lowerUsn = cleanUsn.toLowerCase();
      const dupUsn = await client.query('SELECT usn FROM students WHERE LOWER(usn) = $1', [lowerUsn]);
      if (dupUsn.rows.length > 0) {
        throw new Error(`DUPLICATE_USN: Student with USN ${cleanUsn} already exists in institutional registry`);
      }

      const dupUser = await client.query('SELECT college_id FROM users WHERE LOWER(college_id) = $1', [lowerUsn]);
      if (dupUser.rows.length > 0) {
        throw new Error(`DUPLICATE_USN: Account with USN ${cleanUsn} already exists`);
      }

      const dupAlias = await client.query('SELECT student_usn FROM student_usn_aliases WHERE LOWER(alias_usn) = $1', [lowerUsn]);
      if (dupAlias.rows.length > 0) {
        throw new Error(`DUPLICATE_USN_ALIAS: USN ${cleanUsn} is already registered as an alias for student ${dupAlias.rows[0].student_usn}`);
      }

      // 2. Check duplicate Email (case-insensitive)
      const dupEmail = await client.query(
        'SELECT usn FROM students WHERE LOWER(email) = $1 UNION ALL SELECT college_id as usn FROM users WHERE LOWER(email) = $1',
        [institutionalEmail]
      );
      if (dupEmail.rows.length > 0) {
        throw new Error(`DUPLICATE_EMAIL: Student with email ${institutionalEmail} already exists`);
      }

      // 3. Create institutional user account in PENDING_ACTIVATION state with cryptographically random locked sentinel
      const userId = `usr_${lowerUsn}`;
      const lockedHash = `LOCKED_ACTIVATION_PENDING$${crypto.randomBytes(32).toString('hex')}`;

      await client.query(
        `INSERT INTO users (id, college_id, email, full_name, phone, password_hash, is_active, college_ref_id)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7)`,
        [userId, cleanUsn, institutionalEmail, input.full_name.trim(), input.phone || null, lockedHash, actor.college_ref_id || null]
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

      // Generate single-use random activation voucher token (64 hex chars, hash stored only)
      const rawActivationToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawActivationToken).digest('hex');
      const tokenId = `act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      await client.query(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, purpose, expires_at, requested_ip)
         VALUES ($1, $2, $3, 'ACTIVATION', $4, 'REGISTRATION')`,
        [tokenId, userId, tokenHash, expiresAt.toISOString()]
      );

      // 4. Insert into students table (USN PRIMARY KEY) as PENDING_ACTIVATION & PENDING eligibility
      const res = await client.query(
        `INSERT INTO students (
          usn, user_id, full_name, email, phone, admission_year, branch, academic_year, current_semester, gender, account_status, eligibility_status, onboarding_status, college_ref_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING_ACTIVATION', 'PENDING', 'INCOMPLETE', $11)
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
          actor.college_ref_id || null,
        ]
      );

      // 5. Ensure student_profiles compatibility record exists for allocation engine & foreign keys
      if (initialPriority !== null) {
        const dupParams: any[] = [initialPriority, academicYear];
        let tenantClause = '';
        if (actor.college_ref_id) {
          dupParams.push(actor.college_ref_id);
          tenantClause =
            actor.college_ref_id === 'col_sit_tumakuru'
              ? `AND (u2.college_ref_id = $${dupParams.length} OR u2.college_ref_id IS NULL)`
              : `AND u2.college_ref_id = $${dupParams.length}`;
        }
        const dupPrioRes = await client.query(
          `SELECT sp2.college_id FROM student_profiles sp2
           JOIN users u2 ON sp2.user_id = u2.id
           WHERE sp2.assigned_priority = $1 AND sp2.academic_year = $2 ${tenantClause}
           LIMIT 1`,
          dupParams
        );
        if (dupPrioRes.rows.length > 0) {
          throw new Error(
            `PRIORITY_CONFLICT: Priority #${initialPriority} in Academic Year ${academicYear} is already assigned to ${dupPrioRes.rows[0].college_id}`
          );
        }
      }

      const profileId = `prof_${lowerUsn}`;
      const priorityReason =
        initialPriority !== null
          ? (input.priority_reason || '').trim() || 'Initial Hostel Office priority assignment during admission registration'
          : null;

      await client.query(
        `INSERT INTO student_profiles (
          id, user_id, college_id, college_ref_id, full_name, admission_batch_year, academic_year, department, gender,
          quota_category, eligibility_status, fee_status, assigned_priority, priority_assignment_source, priority_override_reason,
          profile_submitted, profile_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING', 'UNPAID', $11, $12, $13, FALSE, 'INCOMPLETE')
        ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, college_id = EXCLUDED.college_id`,
        [
          profileId,
          userId,
          cleanUsn,
          actor.college_ref_id || 'col_sit_tumakuru',
          input.full_name.trim(),
          String(admissionYear),
          academicYear,
          branch,
          gender,
          quotaCategory,
          initialPriority,
          initialPriority !== null ? 'MANUAL' : null,
          priorityReason,
        ]
      );

      if (initialPriority !== null) {
        await client.query(
          `INSERT INTO student_year_priority (
            id, student_usn, academic_year, building_id, semester, assigned_priority, priority_source, override_reason, assigned_by
          ) VALUES ($1, $2, $3, $4, $5, $6, 'MANUAL', $7, $8)
          ON CONFLICT (student_usn, academic_year) DO UPDATE SET
            assigned_priority = EXCLUDED.assigned_priority,
            building_id = EXCLUDED.building_id,
            override_reason = EXCLUDED.override_reason,
            assigned_by = EXCLUDED.assigned_by,
            updated_at = CURRENT_TIMESTAMP`,
          [
            `syp_${lowerUsn}_y${academicYear}`,
            cleanUsn,
            academicYear,
            input.building_id || null,
            semester,
            initialPriority,
            priorityReason,
            actor.id,
          ]
        );

        await client.query(
          `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
           VALUES ($1, $2, 'PRIORITY_ASSIGNED', 'STUDENT_PROFILE', $3, $4, $5, $6)`,
          [
            `aud_reg_prio_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
            actor.id,
            profileId,
            JSON.stringify({ priority: null, usn: cleanUsn, academicYear }),
            JSON.stringify({ priority: initialPriority, usn: cleanUsn, academicYear }),
            priorityReason,
          ]
        );
      }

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
        assignedPriority: initialPriority,
        priorityStatus: initialPriority !== null ? 'PRIORITY_ASSIGNED' : 'PRIORITY_PENDING',
      };
    });
  }

  /**
   * Import batch of students transactionally with validation report.
   * Auto-derives institutional email and initializes profile as INCOMPLETE.
   * Never sends automatic emails or assigns default predictable passwords.
   */
  async importStudentsCsv(rows: StudentImportRow[], actor: AuthActor): Promise<StudentImportResult> {
    const canImport = await canAsync(actor, 'student.import', this.db);
    if (!canImport) {
      throw new Error('FORBIDDEN: Only an authorized HOSTEL_OFFICE account may import student registries');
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
          correction_reason = NULL,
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

      // Update students phone & authoritative onboarding_status
      await client.query(
        `UPDATE students
         SET phone = $1,
             onboarding_status = 'COMPLETE',
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $2`,
        [phoneClean, userId]
      );

      // Audit Log
      const auditId = `aud_onb_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'STUDENT_ONBOARDING_COMPLETED', 'STUDENT_PROFILE', $3, 'Student successfully completed mandatory institutional onboarding profile')`,
        [auditId, actor.id, studentProfileId]
      );

      return {
        success: true,
        onboardingStatus: 'COMPLETE',
        profileStatus: 'COMPLETE',
        message: 'Mandatory profile verification successfully completed! You now have full dashboard access.',
      };
    });
  }

  /**
   * Flag an onboarding submission for explicit corrections (used by authorized staff when verification fails).
   */
  async flagOnboardingCorrection(
    studentProfileId: string,
    reason: string,
    actor: AuthActor
  ): Promise<{ success: boolean; profileStatus: string; correctionReason: string }> {
    if (!can(actor, 'student.manage')) {
      throw new Error('FORBIDDEN: Only authorized institutional staff can flag onboarding corrections');
    }
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      throw new Error('CORRECTION_REASON_REQUIRED: Correction reason is required');
    }

    return this.db.transaction(async (client) => {
      const pRes = await client.query(`SELECT id, user_id FROM student_profiles WHERE id = $1 FOR UPDATE`, [studentProfileId]);
      if (pRes.rows.length === 0) {
        throw new Error('NOT_FOUND: Student profile not found');
      }
      await client.query(
        `UPDATE student_profiles
         SET profile_status = 'NEEDS_CORRECTION',
             profile_submitted = FALSE,
             correction_reason = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [cleanReason, studentProfileId]
      );
      await client.query(
        `UPDATE students
         SET onboarding_status = 'INCOMPLETE',
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $1`,
        [pRes.rows[0].user_id]
      );
      const auditId = `aud_onb_corr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason)
         VALUES ($1, $2, 'STUDENT_ONBOARDING_CORRECTION_REQUIRED', 'STUDENT_PROFILE', $3, $4)`,
        [auditId, actor.id, studentProfileId, cleanReason]
      );
      return { success: true, profileStatus: 'NEEDS_CORRECTION', correctionReason: cleanReason };
    });
  }

  /**
   * Check profile completeness for a student profile
   */
  async checkProfileCompleteness(studentProfileId: string): Promise<{
    isComplete: boolean;
    onboardingStatus: 'INCOMPLETE' | 'SUBMITTED' | 'COMPLETE' | 'NEEDS_CORRECTION';
    profileStatus: string;
    correctionReason: string | null;
    missingFields: string[];
    profileSubmitted: boolean;
    savedProfile?: Record<string, string | null>;
  }> {
    const res = await this.db.query(
      `SELECT sp.*, COALESCE(sp.student_phone, u.phone) as resolved_student_phone,
              st.onboarding_status as student_onboarding_status
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN students st ON st.user_id = u.id
       WHERE sp.id = $1`,
      [studentProfileId]
    );

    if (res.rows.length === 0) {
      return {
        isComplete: false,
        onboardingStatus: 'INCOMPLETE',
        profileStatus: 'INCOMPLETE',
        correctionReason: null,
        missingFields: ['PROFILE_NOT_FOUND'],
        profileSubmitted: false,
      };
    }

    const row = res.rows[0];
    const missing: string[] = [];

    if (!row.resolved_student_phone) missing.push('student_phone');
    if (!row.parent_name) missing.push('parent_name');
    if (!row.parent_phone) missing.push('parent_phone');
    if (!row.parent_relationship) missing.push('parent_relationship');
    if (!row.permanent_address) missing.push('permanent_address');
    if (!row.city) missing.push('city');
    if (!row.state) missing.push('state');
    if (!row.pincode) missing.push('pincode');
    if (!row.date_of_birth) missing.push('date_of_birth');

    const profileStatus = row.profile_status || 'INCOMPLETE';
    const needsCorrection = profileStatus === 'NEEDS_CORRECTION' || profileStatus === 'REJECTED';
    const isComplete =
      !needsCorrection &&
      missing.length === 0 &&
      row.profile_submitted === true &&
      profileStatus === 'COMPLETE';

    const onboardingStatus: 'INCOMPLETE' | 'SUBMITTED' | 'COMPLETE' | 'NEEDS_CORRECTION' = isComplete
      ? 'COMPLETE'
      : needsCorrection
      ? 'NEEDS_CORRECTION'
      : row.student_onboarding_status === 'SUBMITTED'
      ? 'SUBMITTED'
      : 'INCOMPLETE';

    const dobIso = row.date_of_birth
      ? new Date(row.date_of_birth).toISOString().split('T')[0]
      : null;

    return {
      isComplete,
      onboardingStatus,
      profileStatus,
      correctionReason: row.correction_reason || null,
      missingFields: missing,
      profileSubmitted: row.profile_submitted === true,
      savedProfile: {
        student_phone: row.resolved_student_phone || null,
        date_of_birth: dobIso,
        gender: row.gender || null,
        parent_name: row.parent_name || null,
        parent_relationship: row.parent_relationship || null,
        parent_phone: row.parent_phone || null,
        permanent_address: row.permanent_address || null,
        city: row.city || null,
        state: row.state || null,
        pincode: row.pincode || null,
        local_guardian_name: row.local_guardian_name || null,
        local_guardian_relationship: row.local_guardian_relationship || null,
        local_guardian_phone: row.local_guardian_phone || null,
        local_guardian_address: row.local_guardian_address || null,
      },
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
    const canEdit = await canAsync(actor, 'student.edit_priority', this.db);
    if (!canEdit) {
      throw new Error('FORBIDDEN: Only an authorized HOSTEL_OFFICE account can assign or update student priority');
    }

    if (typeof params.assignedPriority !== 'number' || !Number.isInteger(params.assignedPriority) || params.assignedPriority < 1) {
      throw new Error('INVALID_PRIORITY: Priority number must be a positive integer (>= 1)');
    }

    const cleanUsn = normalizeUsn(params.studentUsn);
    const cleanReason = (params.overrideReason || '').trim();

    return this.db.transaction(async (client) => {
      const stuRes = await client.query(
        'SELECT usn, college_ref_id, account_status FROM students WHERE LOWER(usn) = $1 FOR UPDATE',
        [cleanUsn.toLowerCase()]
      );
      if (stuRes.rows.length === 0) {
        throw new Error(`STUDENT_NOT_FOUND: Student with USN ${cleanUsn} does not exist in institutional records`);
      }
      const stuRow = stuRes.rows[0];
      if (stuRow.account_status === 'DEACTIVATED' || stuRow.account_status === 'SUSPENDED') {
        throw new Error(`ACCOUNT_DEACTIVATED: Cannot assign priority to ${stuRow.account_status} student`);
      }

      const prevPriorityRes = await client.query(
        'SELECT * FROM student_year_priority WHERE student_usn = $1 AND academic_year = $2',
        [cleanUsn, params.academicYear]
      );
      const prevSyp = prevPriorityRes.rows[0] || null;
      const prevPriority: number | null = prevSyp?.assigned_priority ?? null;

      if (prevPriority !== null && prevPriority !== params.assignedPriority && !cleanReason) {
        throw new Error('REASON_REQUIRED: A reason is mandatory when updating an already assigned priority number');
      }

      const beforeState = prevSyp ? JSON.stringify({ ...prevSyp, priority: prevPriority }) : JSON.stringify({ priority: null, usn: cleanUsn, academicYear: params.academicYear });

      if (params.buildingId) {
        const conflictParams: any[] = [params.academicYear, params.buildingId, params.assignedPriority, cleanUsn];
        let tenantClause = '';
        if (stuRow.college_ref_id) {
          conflictParams.push(stuRow.college_ref_id);
          tenantClause = `AND (st2.college_ref_id = $${conflictParams.length} OR st2.college_ref_id IS NULL)`;
        }
        const conflictRes = await client.query(
          `SELECT syp.student_usn FROM student_year_priority syp
           LEFT JOIN students st2 ON syp.student_usn = st2.usn
           WHERE syp.academic_year = $1 AND syp.building_id = $2 AND syp.assigned_priority = $3 AND syp.student_usn != $4 ${tenantClause}`,
          conflictParams
        );
        if (conflictRes.rows.length > 0) {
          throw new Error(`PRIORITY_CONFLICT: Priority rank ${params.assignedPriority} in building ${params.buildingId} for academic year ${params.academicYear} is already assigned to student ${conflictRes.rows[0].student_usn}`);
        }
      } else {
        // Cohort-scoped uniqueness within matching college & academic year when no building split applies
        const profParams: any[] = [params.assignedPriority, params.academicYear, cleanUsn];
        let tenantClause = '';
        if (stuRow.college_ref_id) {
          profParams.push(stuRow.college_ref_id);
          tenantClause = `AND (u2.college_ref_id = $${profParams.length} OR u2.college_ref_id IS NULL)`;
        }
        const conflictProf = await client.query(
          `SELECT sp2.college_id FROM student_profiles sp2
           JOIN users u2 ON sp2.user_id = u2.id
           WHERE sp2.assigned_priority = $1 AND sp2.academic_year = $2 AND LOWER(sp2.college_id) != LOWER($3) ${tenantClause}
           LIMIT 1`,
          profParams
        );
        if (conflictProf.rows.length > 0) {
          throw new Error(`PRIORITY_CONFLICT: Priority rank ${params.assignedPriority} for academic year ${params.academicYear} is already assigned to student ${conflictProf.rows[0].college_id}`);
        }
      }

      const effectiveReason =
        cleanReason ||
        (prevPriority === null
          ? 'Initial Hostel Office priority verification'
          : 'Administrative priority update');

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
          effectiveReason,
          actor.id,
        ]
      );

      const profId = `prof_${cleanUsn.toLowerCase()}`;
      try {
        await client.query(
          `UPDATE student_profiles
           SET assigned_priority = $1,
               priority_assignment_source = $2,
               priority_override_reason = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $4 OR college_id = $5`,
          [params.assignedPriority, params.source || 'MANUAL', effectiveReason, profId, cleanUsn]
        );
      } catch {}

      await client.query(
        `UPDATE waiting_room_entries SET priority_number = $1
         WHERE student_id = $2 AND status IN ('WAITING', 'ADMITTED')`,
        [params.assignedPriority, profId]
      );

      const actionType = prevPriority === null ? 'PRIORITY_ASSIGNED' : 'PRIORITY_UPDATED';
      const auditId = `aud_syp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await client.query(
        `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_state, after_state, reason)
         VALUES ($1, $2, $3, 'STUDENT_YEAR_PRIORITY', $4, $5, $6, $7)`,
        [
          auditId,
          actor.id,
          actionType,
          cleanUsn,
          beforeState,
          JSON.stringify({ ...res.rows[0], priority: params.assignedPriority }),
          effectiveReason,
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
