import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import crypto from 'crypto';
import {
  normalizeUsn,
  validateInstitutionalUsn,
  parseInstitutionalUsn,
  generateInstitutionalEmail,
  getDepartmentName,
} from '../src/student/studentModel.js';
import { hashPasswordAsync } from '../src/auth/passwordUtils.js';

describe('DORMEX — Student Identity, Aliases & Mandatory Onboarding Suite', () => {
  let app: any;
  let db: DatabaseService;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    resetDatabaseInstance();
    db = getDatabaseService(true);
    app = await buildApp(db);
    await app.ready();

    // Ensure student_usn_aliases table exists in test DB fixture (if not already created by runMigrations)
    try {
      await db.query(`
        CREATE TABLE IF NOT EXISTS student_usn_aliases (
            id TEXT PRIMARY KEY,
            student_usn TEXT NOT NULL REFERENCES students(usn) ON DELETE CASCADE,
            alias_usn TEXT UNIQUE NOT NULL,
            alias_type TEXT NOT NULL DEFAULT 'TEMPORARY_4SI',
            reason TEXT NOT NULL,
            authorized_by TEXT REFERENCES users(id) ON DELETE SET NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )
      `);
    } catch {
      // Already created by runMigrations(db)
    }

    // Ensure migration 062 columns exist on student_profiles in test schema
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE'`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS date_of_birth DATE`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS student_phone TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS permanent_address TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS city TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS state TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS pincode TEXT`);
    await db.query(`ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMP WITH TIME ZONE`);

    // Ensure users, roles, and admin fixtures
    const adminPw = await hashPasswordAsync('AdminPass@2026');
    await db.query(`
      INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, session_version)
      VALUES ('usr_adm_onb', 'ADM888', 'office888@sit.ac.in', 'Hostel Office Staff', $1, TRUE, 1)
      ON CONFLICT (id) DO UPDATE SET password_hash = $1
    `, [adminPw]);

    await db.query(`
      INSERT INTO user_roles (id, user_id, role_id, scope_type)
      VALUES ('ur_adm_onb', 'usr_adm_onb', 'role_hostel_office', 'SYSTEM')
      ON CONFLICT (id) DO NOTHING
    `);
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('1. Student Identity Architecture & USN Parsing', () => {
    it('normalizes USNs to uppercase and removes stray whitespace', () => {
      expect(normalizeUsn('  1si25cs217 ')).toBe('1SI25CS217');
      expect(normalizeUsn('4si26cs174')).toBe('4SI26CS174');
      expect(normalizeUsn('')).toBe('');
    });

    it('validates both 1SI (regular) and 4SI (lateral/polytechnic) institutional USNs', () => {
      expect(validateInstitutionalUsn('1SI25CS217')).toBe(true);
      expect(validateInstitutionalUsn('1SI26CS217')).toBe(true);
      expect(validateInstitutionalUsn('4SI26CS174')).toBe(true);
      expect(validateInstitutionalUsn('1SI25IM056')).toBe(true);

      // Rejects invalid formats
      expect(validateInstitutionalUsn('DEMO-001')).toBe(false);
      expect(validateInstitutionalUsn('2SI25CS001')).toBe(false);
      expect(validateInstitutionalUsn('1SI25C001')).toBe(false); // only 1 letter branch
      expect(validateInstitutionalUsn('217')).toBe(false); // serial only
    });

    it('extracts admission year, branch, and sequence correctly without collision across years', () => {
      const parsed25 = parseInstitutionalUsn('1SI25CS217')!;
      expect(parsed25.prefix).toBe('1SI');
      expect(parsed25.admissionYear).toBe(2025);
      expect(parsed25.branch).toBe('CS');
      expect(parsed25.sequence).toBe(217);
      expect(parsed25.departmentName).toBe('Computer Science and Engineering');

      const parsed26 = parseInstitutionalUsn('1SI26CS217')!;
      expect(parsed26.admissionYear).toBe(2026);
      expect(parsed26.sequence).toBe(217); // Same serial number, different admission year!

      const parsed4SI = parseInstitutionalUsn('4SI26CS174')!;
      expect(parsed4SI.prefix).toBe('4SI');
      expect(parsed4SI.admissionYear).toBe(2026);
      expect(parsed4SI.branch).toBe('CS');
      expect(parsed4SI.sequence).toBe(174);
    });

    it('generates institutional email lowercase(USN) + @sit.ac.in', () => {
      expect(generateInstitutionalEmail('1SI25CS217')).toBe('1si25cs217@sit.ac.in');
      expect(generateInstitutionalEmail('4SI26CS174')).toBe('4si26cs174@sit.ac.in');
      expect(() => generateInstitutionalEmail('DEMO-001')).toThrow('INVALID_USN_FOR_EMAIL');
    });

    it('centralizes department mapping and rejects unknown codes without guessing CSE', () => {
      expect(getDepartmentName('CS')).toBe('Computer Science and Engineering');
      expect(getDepartmentName('IM')).toBe('Industrial Engineering and Management');
      expect(getDepartmentName('AI')).toBe('Artificial Intelligence and Data Science');
      expect(() => getDepartmentName('ZZ')).toThrow('UNKNOWN_DEPARTMENT_CODE');
    });
  });

  describe('2. Historical USN Aliases (4SI -> 1SI Reassignment)', () => {
    it('registers a 4SI student, updates to 1SI USN, records historical alias, and preserves identity', async () => {
      // 1. Staff registers 4SI temporary student
      const regRes = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '4SI26CS174',
          full_name: 'Shrish Pokharel',
        });

      if (regRes.status !== 201) {
        console.error('Registration failed:', regRes.status, regRes.body);
      }

      expect(regRes.status).toBe(201);
      expect(regRes.body.student.usn).toBe('4SI26CS174');
      expect(regRes.body.student.email).toBe('4si26cs174@sit.ac.in');

      // 2. Staff updates USN to official 1SI26CS174
      const updateRes = await request(app.server)
        .post('/api/students/update-usn')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          currentUsn: '4SI26CS174',
          newUsn: '1SI26CS174',
          reason: 'Official VTU registration issued by academic registrar',
        });

      if (updateRes.status !== 200) {
        console.error('Update USN failed:', updateRes.status, updateRes.body);
      }

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.previousUsn).toBe('4SI26CS174');
      expect(updateRes.body.currentUsn).toBe('1SI26CS174');

      // 3. Querying by new USN succeeds
      const newQuery = await request(app.server)
        .get('/api/institutional-students')
        .set('x-user-id', 'usr_adm_onb')
        .query({ search: '1SI26CS174' });
      expect(newQuery.status).toBe(200);
      expect(newQuery.body.length).toBe(1);
      expect(newQuery.body[0].usn).toBe('1SI26CS174');

      // 4. Verify alias table holds historical mapping
      const aliasCheck = await db.query('SELECT * FROM student_usn_aliases WHERE alias_usn = $1', ['4SI26CS174']);
      expect(aliasCheck.rows.length).toBe(1);
      expect(aliasCheck.rows[0].student_usn).toBe('1SI26CS174');
      expect(aliasCheck.rows[0].alias_type).toBe('TEMPORARY_4SI');

      // 5. Prevent duplicate USN assignment to a historical alias
      const dupRegRes = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '4SI26CS174',
          full_name: 'Imposter Student',
        });
      expect(dupRegRes.status).toBe(400);
      expect(dupRegRes.body.error).toContain('DUPLICATE_USN_ALIAS');
    });
  });

  describe('3. Mandatory Student Onboarding Flow & Server Validation', () => {
    it('enforces mandatory field validation and transitions profile to COMPLETE', async () => {
      // 1. Staff registers student
      const regRes = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS217',
          full_name: 'Saugat Rauniyar',
        });
      expect(regRes.status).toBe(201);
      const student = regRes.body.student;
      const profileId = `prof_1si25cs217`;

      // 2. Initial onboarding status is incomplete
      const statusRes = await request(app.server)
        .get(`/api/students/${profileId}/onboarding-status`)
        .set('x-user-id', 'usr_adm_onb');
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.isComplete).toBe(false);
      expect(statusRes.body.missingFields).toContain('student_phone');
      expect(statusRes.body.missingFields).toContain('parent_name');

      // 3. Submitting with invalid phone fails validation
      const invalidRes = await request(app.server)
        .post(`/api/students/${profileId}/mandatory-onboarding`)
        .set('x-user-id', 'usr_adm_onb')
        .send({
          student_phone: '12345', // invalid length
          date_of_birth: '2004-05-15',
          parent_name: 'Father Name',
          parent_relationship: 'Father',
          parent_phone: '9876543210',
          permanent_address: 'Main Street, BH Road',
          city: 'Tumakuru',
          state: 'Karnataka',
          pincode: '572103',
        });
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.error).toContain('INVALID_PHONE');

      // 4. Submitting with valid mandatory data succeeds
      const validRes = await request(app.server)
        .post(`/api/students/${profileId}/mandatory-onboarding`)
        .set('x-user-id', 'usr_adm_onb')
        .send({
          student_phone: '9876543210',
          date_of_birth: '2004-05-15',
          gender: 'MALE',
          parent_name: 'Mahesh Rauniyar',
          parent_relationship: 'Father',
          parent_phone: '9876543211',
          permanent_address: 'B.H. Road, Gandhi Nagar',
          city: 'Tumakuru',
          state: 'Karnataka',
          pincode: '572103',
        });
      expect(validRes.status).toBe(200);
      expect(validRes.body.success).toBe(true);
      expect(validRes.body.profileStatus).toBe('COMPLETE');

      // 5. Status check now confirms profile is complete
      const finalStatus = await request(app.server)
        .get(`/api/students/${profileId}/onboarding-status`)
        .set('x-user-id', 'usr_adm_onb');
      expect(finalStatus.status).toBe(200);
      expect(finalStatus.body.isComplete).toBe(true);
      expect(finalStatus.body.missingFields.length).toBe(0);
    });

    it('prevents students from modifying protected fields (USN, collegeId, fee status)', async () => {
      const regRes = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS233',
          full_name: 'Siddharth Yadav',
        });
      expect(regRes.status).toBe(201);
      const profileId = 'prof_1si25cs233';
      const studentUserId = 'usr_1si25cs233';

      // Activate account before student session calls
      await request(app.server)
        .post('/api/auth/activate-account')
        .send({ token: regRes.body.activationToken, initialPassword: 'Siddharth#2026Pass' });

      // Student attempts to change USN or fee status via profile update endpoint
      const hackAttempt = await request(app.server)
        .put(`/api/students/${profileId}/profile`)
        .set('x-user-id', studentUserId)
        .send({
          college_id: 'HACKED_USN',
          fee_status: 'VERIFIED',
          assigned_priority: 1,
        });

      // Endpoint responds success for personal fields, but ignores protected fields
      expect(hackAttempt.status).toBe(200);

      // Verify in database that protected fields were NOT modified
      const checkRes = await db.query('SELECT college_id, fee_status, assigned_priority FROM student_profiles WHERE id = $1', [profileId]);
      expect(checkRes.rows[0].college_id).toBe('1SI25CS233');
      expect(checkRes.rows[0].fee_status).toBe('UNPAID');
      expect(checkRes.rows[0].assigned_priority).toBeNull();
    });
  });

  describe('4. Security & Hardened Lifecycle Verification', () => {
    it('enforces that unassigned accounts cannot authenticate until voucher activation', async () => {
      // Register a student with unassigned credentials
      const reg = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS299',
          full_name: 'Unactivated Candidate',
        });
      expect(reg.status).toBe(201);
      const voucherToken = reg.body.activationToken;
      expect(voucherToken).toBeDefined();

      // 1. Attempt login with unassigned credential sentinel directly -> 401
      const loginAttempt1 = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS299',
          password: 'password123',
        });
      expect(loginAttempt1.status).toBe(401);

      // 2. Attempt login with sentinel prefix -> 401
      const loginAttempt2 = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS299',
          password: 'UNASSIGNED_',
        });
      expect(loginAttempt2.status).toBe(401);

      // 3. Activate account using the single-use token
      const activateRes = await request(app.server)
        .post('/api/auth/activate-account')
        .send({
          token: voucherToken,
          initialPassword: 'StrongP@ssw0rd2026!#Secure',
        });
      expect(activateRes.status).toBe(200);

      // 4. Token cannot be reused -> 400 TOKEN_REUSED
      const reuseAttempt = await request(app.server)
        .post('/api/auth/activate-account')
        .send({
          token: voucherToken,
          initialPassword: 'AnotherStrongPassword123!',
        });
      expect(reuseAttempt.status).toBe(400);
      expect(reuseAttempt.body.error).toContain('TOKEN_REUSED');

      // 5. Normal login now succeeds (returns session with collegeId or MFA challenge)
      const validLogin = await request(app.server)
        .post('/api/auth/login')
        .send({
          identifier: '1SI25CS299',
          password: 'StrongP@ssw0rd2026!#Secure',
        });
      expect(validLogin.status).toBe(200);
      expect(validLogin.body.success).toBe(true);
      if (validLogin.body.mfaRequired) {
        expect(validLogin.body.challengeToken).toBeDefined();
      } else {
        expect(validLogin.body.session?.collegeId || validLogin.body.user?.collegeId).toBe('1SI25CS299');
      }
    });

    it('rejects expired activation tokens (> 24 hours)', async () => {
      const reg = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS288',
          full_name: 'Expired Token Student',
        });
      expect(reg.status).toBe(201);
      const voucherToken = reg.body.activationToken;

      // Manually expire token in database
      const tokenHash = crypto.createHash('sha256').update(voucherToken).digest('hex');
      await db.query(
        `UPDATE password_reset_tokens SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 hour' WHERE token_hash = $1`,
        [tokenHash]
      );

      // Attempt to activate with expired token -> 400 TOKEN_EXPIRED
      const activateRes = await request(app.server)
        .post('/api/auth/activate-account')
        .send({
          token: voucherToken,
          initialPassword: 'ValidPassword9988!#',
        });
      expect(activateRes.status).toBe(400);
      expect(activateRes.body.error).toContain('TOKEN_EXPIRED');
    });

    it('prevents a student from submitting mandatory onboarding for another student', async () => {
      // 1. Register student A
      await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS211',
          full_name: 'Student Alpha',
        });
      const profileA = 'prof_1si25cs211';

      // 2. Register and activate student B
      const regB = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS222',
          full_name: 'Student Beta',
        });
      await request(app.server)
        .post('/api/auth/activate-account')
        .send({ token: regB.body.activationToken, initialPassword: 'BetaSecure#2026!' });
      const studentB_UserId = 'usr_1si25cs222';

      // Student B attempts to submit profile for Student A
      const spoofRes = await request(app.server)
        .post(`/api/students/${profileA}/mandatory-onboarding`)
        .set('x-user-id', studentB_UserId)
        .send({
          student_phone: '9876543210',
          date_of_birth: '2004-05-15',
          parent_name: 'Imposter Parent',
          parent_relationship: 'Father',
          parent_phone: '9876543211',
          permanent_address: 'Hacked Street',
          city: 'Tumakuru',
          state: 'Karnataka',
          pincode: '572103',
        });
      expect(spoofRes.status).toBe(403);
      expect(spoofRes.body.error).toContain('FORBIDDEN');
    });

    it('blocks incomplete resident profiles from joining allocation cycle queue', async () => {
      // Register and activate a resident who has profile_submitted = FALSE
      const regQ = await request(app.server)
        .post('/api/students')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          usn: '1SI25CS277',
          full_name: 'Queue Candidate',
        });
      await request(app.server)
        .post('/api/auth/activate-account')
        .send({ token: regQ.body.activationToken, initialPassword: 'QueueSecure#2026!' });
      const profileId = 'prof_1si25cs277';
      const userId = 'usr_1si25cs277';

      // Set eligibility to ELIGIBLE to test the onboarding block
      await db.query(`UPDATE student_profiles SET eligibility_status = 'ELIGIBLE' WHERE id = $1`, [profileId]);
      await db.query(`UPDATE allocation_cycles SET status = 'ACTIVE' WHERE id = 'cyc_bvb_pilot_2026'`);

      // Direct API call to join waiting room without completing mandatory onboarding
      const joinAttempt = await request(app.server)
        .post('/api/allocation-cycles/cyc_bvb_pilot_2026/join')
        .set('x-user-id', userId)
        .send({ studentProfileId: profileId });

      expect(joinAttempt.status).toBe(400);
      expect(joinAttempt.body.error).toContain('PROFILE_INCOMPLETE');
    });

    it('confirms existing room allocation foreign keys remain stable after USN transition', async () => {
      // Student 4SI26CS199 is allocated seat st_rm_bvb_212_A in cyc_bvb_pilot_2026
      const profileId = 'prof_4si26cs199';
      const userId = 'usr_4si26cs199';
      
      await db.query(`
        INSERT INTO users (id, college_id, email, full_name, password_hash)
        VALUES ($1, '4SI26CS199', '4si26cs199@sit.ac.in', 'Lateral Allocated Student', 'hash')
        ON CONFLICT (id) DO NOTHING
      `, [userId]);

      await db.query(`
        INSERT INTO students (usn, user_id, full_name, email, admission_year, branch, academic_year, current_semester, gender)
        VALUES ('4SI26CS199', $1, 'Lateral Allocated Student', '4si26cs199@sit.ac.in', 2026, 'CS', 1, 1, 'MALE')
        ON CONFLICT (usn) DO NOTHING
      `, [userId]);

      await db.query(`
        INSERT INTO student_profiles (id, user_id, college_id, full_name, admission_batch_year, academic_year, department, gender, quota_category, eligibility_status)
        VALUES ($1, $2, '4SI26CS199', 'Lateral Allocated Student', '2026', 1, 'CS', 'MALE', 'GENERAL', 'ELIGIBLE')
        ON CONFLICT (id) DO NOTHING
      `, [profileId, userId]);

      // Create test allocation in existing cyc_bvb_pilot_2026 cycle
      const allocId = `alloc_test_${Date.now()}`;
      await db.query(`
        INSERT INTO allocations (id, cycle_id, student_id, seat_id, status)
        VALUES ($1, 'cyc_bvb_pilot_2026', $2, 'st_rm_bvb_212_A', 'CURRENT')
      `, [allocId, profileId]);

      // Transition USN 4SI26CS199 -> 1SI26CS199
      const updateRes = await request(app.server)
        .post('/api/students/update-usn')
        .set('x-user-id', 'usr_adm_onb')
        .send({
          currentUsn: '4SI26CS199',
          newUsn: '1SI26CS199',
          reason: 'VTU Lateral Regularization',
        });
      expect(updateRes.status).toBe(200);

      // Verify allocation still references same stable student_profiles.id
      const allocCheck = await db.query('SELECT * FROM allocations WHERE id = $1', [allocId]);
      expect(allocCheck.rows.length).toBe(1);
      expect(allocCheck.rows[0].student_id).toBe(profileId);
      expect(allocCheck.rows[0].status).toBe('CURRENT');
    });
  });
});
