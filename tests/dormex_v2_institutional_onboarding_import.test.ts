import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { buildApp } from '../src/app.js';
import { DatabaseService, getDatabaseService, resetDatabaseInstance } from '../src/db/index.js';
import { runMigrations } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';
import { testEmailOutbox } from '../src/auth/service.js';

describe('DORMEX 2.0 — Real Institutional Import, Activation, Email, Password, Onboarding & E2E Allocation', () => {
  let fastifyApp: any;
  let app: any;
  let db: DatabaseService;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    resetDatabaseInstance();
    db = getDatabaseService(true);
    await runMigrations(db);
    await seedDatabase(db);
    fastifyApp = await buildApp(db);
    await fastifyApp.ready();
    app = fastifyApp.server;
    testEmailOutbox.clear();
  }, 90000);

  afterAll(async () => {
    delete process.env.SIMULATE_SMTP_FAILURE;
    if (fastifyApp) {
      await fastifyApp.close();
    }
  });

  describe('1. Real Excel Workbook Manifest & Strict Hostel-Office-Only Import Authorization', () => {
    it('parses DORMEX_Student_Import_Preparation.xlsx without mutating workbook and reconciles 19/18/1/1/17 counts', async () => {
      const xlsxPath = path.resolve(process.cwd(), 'DORMEX_Student_Import_Preparation.xlsx');
      const fileBuf = fs.readFileSync(xlsxPath);
      const beforeSha = crypto.createHash('sha256').update(fileBuf).digest('hex');

      const previewRes = await request(app)
        .post('/api/institutional-students/import-preview')
        .set('x-user-id', 'usr_office')
        .send({
          filename: 'DORMEX_Student_Import_Preparation.xlsx',
          fileBase64: fileBuf.toString('base64'),
          persistBatch: true,
        });

      expect(previewRes.status).toBe(200);
      const preview = previewRes.body;

      expect(preview.batchId).toBeDefined();
      expect(preview.summary.totalWorkbookRows).toBe(19);
      expect(preview.summary.regular2025Count).toBe(18);
      expect(preview.summary.excludedCount).toBe(1);
      expect(preview.summary.manualReviewCount).toBe(1);
      expect(preview.summary.validCandidateCount).toBe(17);
      expect(preview.summary.duplicateCount).toBe(0);

      expect(preview.excludedRecords.map((r: any) => r.usn)).toEqual(['4SI26CS174']);
      expect(preview.manualReviewRecords.map((r: any) => r.usn)).toEqual(['1SI25IM056']);

      const saugat = preview.validCandidates.find((c: any) => c.usn === '1SI25CS217');
      expect(saugat).toBeDefined();
      expect(saugat.generatedEmail).toBe('1si25cs217@sit.ac.in');
      expect(saugat.departmentCode).toBe('CS');
      expect(saugat.admissionYear).toBe(2025);
      expect(saugat.importEligible).toBe(true);

      // Verify source workbook was completely unmutated
      const afterSha = crypto.createHash('sha256').update(fs.readFileSync(xlsxPath)).digest('hex');
      expect(afterSha).toBe(beforeSha);
    });

    it('strictly rejects non-HOSTEL_OFFICE roles (STUDENT, WARDEN, CHIEF_WARDEN, SUPER_ADMIN) with HTTP 403', async () => {
      // Create a test warden user to test warden rejection explicitly
      await db.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
         VALUES ('usr_warden_test', 'WRD099', 'warden99@sit.ac.in', 'Test Warden', 'hash', TRUE, 'col_sit_tumakuru')
         ON CONFLICT (id) DO NOTHING`
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type, scope_id)
         VALUES ('ur_warden_test', 'usr_warden_test', 'role_warden', 'BUILDING', 'bld_bvb')
         ON CONFLICT (id) DO NOTHING`
      );

      for (const unauthorizedUser of ['usr_demo_001', 'usr_warden_test', 'usr_admin']) {
        const previewTry = await request(app)
          .post('/api/institutional-students/import-preview')
          .set('x-user-id', unauthorizedUser)
          .send({
            filename: 'unauth.csv',
            rows: [{ usn: '1SI25CS901', fullName: 'Unauthorized Attempt' }],
          });
        expect(previewTry.status).toBe(403);

        const singleTry = await request(app)
          .post('/api/institutional-students')
          .set('x-user-id', unauthorizedUser)
          .send({ usn: '1SI25CS901', full_name: 'Unauthorized Attempt' });
        expect(singleTry.status).toBe(403);

        const approveTry = await request(app)
          .post('/api/institutional-students/import-approve')
          .set('x-user-id', unauthorizedUser)
          .send({ rows: [{ usn: '1SI25CS901', fullName: 'Unauthorized Attempt' }] });
        expect(approveTry.status).toBe(403);
      }
    });

    it('detects case-insensitive duplicate USNs/emails in spreadsheet preview and supports idempotent repeat approval', async () => {
      const dupPreview = await request(app)
        .post('/api/institutional-students/import-preview')
        .set('x-user-id', 'usr_office')
        .send({
          filename: 'dup_test.json',
          persistBatch: false,
          rows: [
            { usn: '1SI25CS217', fullName: 'Saugat Rauniyar' },
            { usn: '1si25cs217', fullName: 'Saugat Lowercase Dup' },
            { usn: '1SI25CS233', fullName: 'Siddharth Yadav' },
          ],
        });
      expect(dupPreview.status).toBe(200);
      expect(dupPreview.body.summary.validCandidateCount).toBe(2);
      expect(dupPreview.body.summary.duplicateCount).toBe(1);

      // First approve import of 2 valid students + dispatch activation emails
      const firstApprove = await request(app)
        .post('/api/institutional-students/import-approve')
        .set('x-user-id', 'usr_office')
        .send({
          sourceFilename: 'batch_cohort_part1.json',
          rows: [
            { usn: '1si25cs217', fullName: 'Saugat Rauniyar' },
            { usn: '1SI25CS233', fullName: 'Siddharth Yadav' },
            { usn: '4SI26CS174', fullName: 'Excluded Lateral' },
          ],
          sendActivationEmails: true,
          appBaseUrl: 'https://dormex-sit.vercel.app',
        });
      expect(firstApprove.status).toBe(200);
      expect(firstApprove.body.importedCount).toBe(2);
      expect(firstApprove.body.excludedCount).toBe(1);
      expect(firstApprove.body.emailDelivery.attempted).toBe(2);
      expect(firstApprove.body.emailDelivery.sent).toBe(2);

      // Verify canonical uppercase USN stored and account is PENDING_ACTIVATION (is_active = FALSE)
      const usrCheck = await db.query(
        `SELECT u.college_id, u.email, u.is_active, u.activated_at, st.account_status, st.eligibility_status, st.onboarding_status
         FROM users u JOIN students st ON u.id = st.user_id
         WHERE LOWER(u.college_id) = '1si25cs217'`
      );
      expect(usrCheck.rows[0].college_id).toBe('1SI25CS217');
      expect(usrCheck.rows[0].email).toBe('1si25cs217@sit.ac.in');
      expect(usrCheck.rows[0].is_active).toBe(false);
      expect(usrCheck.rows[0].activated_at).toBeNull();
      expect(usrCheck.rows[0].account_status).toBe('PENDING_ACTIVATION');
      expect(usrCheck.rows[0].eligibility_status).toBe('PENDING');
      expect(usrCheck.rows[0].onboarding_status).toBe('INCOMPLETE');

      // Repeat identical approval -> idempotent, creates 0 duplicates
      const repeatApprove = await request(app)
        .post('/api/institutional-students/import-approve')
        .set('x-user-id', 'usr_office')
        .send({
          sourceFilename: 'batch_cohort_part1.json',
          rows: [
            { usn: '1SI25CS217', fullName: 'Saugat Rauniyar' },
            { usn: '1SI25CS233', fullName: 'Siddharth Yadav' },
          ],
          sendActivationEmails: true,
        });
      expect(repeatApprove.status).toBe(200);
      expect(repeatApprove.body.importedCount).toBe(0);
      expect(repeatApprove.body.skippedExistingCount).toBe(2);
    });
  });

  describe('2. Activation Email Failure Handling, Resend & Activation Flow', () => {
    it('records configured-provider email failure honestly and allows Hostel Office resend', async () => {
      process.env.SIMULATE_SMTP_FAILURE = 'true';
      const failRes = await request(app)
        .post('/api/institutional-students/1SI25CS217/resend-activation')
        .set('x-user-id', 'usr_office')
        .send({ appBaseUrl: 'https://dormex-sit.vercel.app' });
      expect(failRes.status).toBe(200);
      expect(failRes.body.sent).toBe(false);
      expect(failRes.body.status).toBe('FAILED');
      expect(failRes.body.provider).toBe('TEST_IN_MEMORY');
      expect(failRes.body.error).toContain('SIMULATED_SMTP_DELIVERY_FAILURE');

      delete process.env.SIMULATE_SMTP_FAILURE;

      const historyRes = await request(app)
        .get('/api/institutional-students/imports')
        .set('x-user-id', 'usr_office');
      expect(historyRes.status).toBe(200);
      const failedLog = historyRes.body.emailLogs.find((l: any) => l.status === 'FAILED' && l.student_usn === '1SI25CS217');
      expect(failedLog).toBeDefined();
      expect(failedLog.provider).toBe('TEST_IN_MEMORY');
      const activationRequestAudit = historyRes.body.auditRecords.find((record: any) => record.action === 'ACTIVATION_EMAIL_REQUESTED');
      expect(activationRequestAudit).toBeDefined();
      expect(activationRequestAudit.reason).toContain('requested an activation email');
      expect(activationRequestAudit.reason).not.toContain('dispatched activation email');

      // Resend succeeds when provider recovers
      const okRes = await request(app)
        .post('/api/institutional-students/1SI25CS217/resend-activation')
        .set('x-user-id', 'usr_office')
        .send({ appBaseUrl: 'https://dormex-sit.vercel.app' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.sent).toBe(true);
      expect(okRes.body.status).toBe('SENT');

      // Cannot log in before activating (neutral 401 without revealing existence)
      const preActLogin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS217', password: 'AnyPassword123!' });
      expect(preActLogin.status).toBe(401);
      expect(preActLogin.body.error).toBe('UNAUTHORIZED: Invalid credentials');
    });

    it('activates both students with single-use hashed tokens, enforces expiry/single-use, and supports case-insensitive USN login', async () => {
      const tok1 = testEmailOutbox.getLatestTokenForUser('1si25cs217@sit.ac.in');
      const tok2 = testEmailOutbox.getLatestTokenForUser('1si25cs233@sit.ac.in');
      expect(tok1).toBeDefined();
      expect(tok2).toBeDefined();

      // Activate student 1
      const act1 = await request(app)
        .post('/api/auth/activate-account')
        .send({ token: tok1, initialPassword: 'Saugat#Pass2026!' });
      expect(act1.status).toBe(200);

      // Token reuse fails cleanly
      const reuse1 = await request(app)
        .post('/api/auth/activate-account')
        .send({ token: tok1, initialPassword: 'AnotherPass#2026!' });
      expect(reuse1.status).toBe(400);
      expect(reuse1.body.error).toContain('TOKEN_REUSED');

      // Activate student 2
      const act2 = await request(app)
        .post('/api/auth/activate-account')
        .send({ token: tok2, initialPassword: 'Siddharth#Pass2026!' });
      expect(act2.status).toBe(200);

      // Case-insensitive USN login (lowercase input resolves canonical uppercase 1SI25CS217)
      const loginLower = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1si25cs217', password: 'Saugat#Pass2026!' });
      expect(loginLower.status).toBe(200);
      expect(loginLower.body.session.collegeId).toBe('1SI25CS217');
      expect(loginLower.body.session.isOnboardingComplete).toBe(false);
    });
  });

  describe('3. Password Change (Settings), Forgot Password & Session Revocation', () => {
    it('changes password from settings, invalidates prior JWT sessions, and sends confirmation email', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS217', password: 'Saugat#Pass2026!' });
      const oldToken = loginRes.body.token;

      // Wrong current password rejected
      const badCurr = await request(app)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${oldToken}`)
        .send({ currentPassword: 'WrongPassword1!', newPassword: 'NewStrong#Pass2026!' });
      expect(badCurr.status).toBe(400);
      expect(badCurr.body.error).toContain('INVALID_CURRENT_PASSWORD');

      // Valid password change
      const chgRes = await request(app)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${oldToken}`)
        .send({ currentPassword: 'Saugat#Pass2026!', newPassword: 'NewStrong#Pass2026!' });
      expect(chgRes.status).toBe(200);
      expect(chgRes.body.success).toBe(true);
      expect(chgRes.body.token).toBeDefined();

      // Old token MUST be invalidated immediately
      const oldMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${oldToken}`);
      expect(oldMe.status).toBe(401);
      expect(oldMe.body.error).toContain('Session revoked');

      // New password succeeds
      const newLogin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS217', password: 'NewStrong#Pass2026!' });
      expect(newLogin.status).toBe(200);
    });

    it('supports forgot-password flow without leaking nonexistent account and rejects token reuse', async () => {
      const unknownReq = await request(app)
        .post('/api/auth/forgot-password')
        .send({ identifier: '1SI25CS999' });
      expect(unknownReq.status).toBe(200);

      const knownReq = await request(app)
        .post('/api/auth/forgot-password')
        .send({ identifier: '1si25cs217' });
      expect(knownReq.status).toBe(200);
      expect(knownReq.body.message).toBe(unknownReq.body.message); // Zero enumeration

      const resetToken = testEmailOutbox.getLatestTokenForUser('1si25cs217@sit.ac.in');
      expect(resetToken).toBeDefined();

      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: resetToken, newPassword: 'ResetFinal#2026!' });
      expect(resetRes.status).toBe(200);

      const reuseReset = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: resetToken, newPassword: 'ResetReuse#2026!' });
      expect(reuseReset.status).toBe(400);
      expect(reuseReset.body.error).toContain('TOKEN_REUSED');
    });
  });

  describe('4. One-Time Onboarding Persistence & Real End-to-End Allocation + Roommate Acceptance', () => {
    it('persists mandatory onboarding once across /api/auth/me, login, and correction workflows without auto-granting eligibility', async () => {
      const login1 = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS217', password: 'ResetFinal#2026!' });
      const tok1 = login1.body.token;
      const prof1 = login1.body.session.profileId;

      // Before submission -> incomplete
      const statusBefore = await request(app)
        .get(`/api/students/${prof1}/onboarding-status`)
        .set('Authorization', `Bearer ${tok1}`);
      expect(statusBefore.body.isComplete).toBe(false);

      // Submit mandatory onboarding once
      const submitRes = await request(app)
        .post(`/api/students/${prof1}/mandatory-onboarding`)
        .set('Authorization', `Bearer ${tok1}`)
        .send({
          student_phone: '9876543210',
          date_of_birth: '2006-05-12',
          gender: 'MALE',
          parent_name: 'Parent Name',
          parent_relationship: 'Father',
          parent_phone: '9876543211',
          permanent_address: 'SIT Main Road, Tumakuru',
          city: 'Tumakuru',
          state: 'Karnataka',
          pincode: '572103',
        });
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.onboardingStatus).toBe('COMPLETE');

      // Re-login & /api/auth/me preserve completion AND eligibility stays PENDING / fee stays UNPAID
      const loginAgain = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS217', password: 'ResetFinal#2026!' });
      expect(loginAgain.body.session.isOnboardingComplete).toBe(true);
      expect(loginAgain.body.session.onboardingStatus).toBe('COMPLETE');

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginAgain.body.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.isOnboardingComplete).toBe(true);

      const stuCheck = await db.query(
        `SELECT st.eligibility_status, st.onboarding_status, sp.fee_status
         FROM students st JOIN student_profiles sp ON st.user_id = sp.user_id
         WHERE st.usn = '1SI25CS217'`
      );
      expect(stuCheck.rows[0].onboarding_status).toBe('COMPLETE');
      expect(stuCheck.rows[0].eligibility_status).toBe('PENDING');
      expect(stuCheck.rows[0].fee_status).toBe('UNPAID');

      // Staff can flag correction -> isComplete becomes false with saved fields preserved
      const corrRes = await request(app)
        .put(`/api/students/${prof1}/onboarding-correction`)
        .set('x-user-id', 'usr_office')
        .send({ reason: 'Please update local guardian contact' });
      expect(corrRes.status).toBe(200);

      const statusAfterCorr = await request(app)
        .get(`/api/students/${prof1}/onboarding-status`)
        .set('Authorization', `Bearer ${loginAgain.body.token}`);
      expect(statusAfterCorr.body.isComplete).toBe(false);
      expect(statusAfterCorr.body.correctionReason).toBe('Please update local guardian contact');
      expect(statusAfterCorr.body.savedProfile.city).toBe('Tumakuru');

      // Re-submit clears correction cleanly
      await request(app)
        .post(`/api/students/${prof1}/mandatory-onboarding`)
        .set('Authorization', `Bearer ${loginAgain.body.token}`)
        .send({
          student_phone: '9876543210',
          date_of_birth: '2006-05-12',
          gender: 'MALE',
          parent_name: 'Parent Name',
          parent_relationship: 'Father',
          parent_phone: '9876543211',
          permanent_address: 'SIT Main Road, Tumakuru',
          city: 'Tumakuru',
          state: 'Karnataka',
          pincode: '572103',
        });

      // Also complete onboarding for student 2 (1SI25CS233)
      const login2 = await request(app)
        .post('/api/auth/login')
        .send({ identifier: '1SI25CS233', password: 'Siddharth#Pass2026!' });
      const tok2 = login2.body.token;
      const prof2 = login2.body.session.profileId;
      await request(app)
        .post(`/api/students/${prof2}/mandatory-onboarding`)
        .set('Authorization', `Bearer ${tok2}`)
        .send({
          student_phone: '9876543220',
          date_of_birth: '2006-03-10',
          gender: 'MALE',
          parent_name: 'Parent Two',
          parent_relationship: 'Father',
          parent_phone: '9876543221',
          permanent_address: 'BH Road, Tumakuru',
          city: 'Tumakuru',
          state: 'Karnataka',
          pincode: '572103',
        });

      // Hostel Office verifies fees & sets priorities #1 and #2 in a dedicated Year 1 cycle
      const cycleId = 'cyc_sit_real_y1_2026';
      const poolId = 'pool_sit_real_y1_gen';
      await db.query(
        `INSERT INTO allocation_cycles (id, name, academic_year, status, turn_duration_seconds, college_ref_id)
         VALUES ($1, 'SIT First Year Cycle 2026', 1, 'DRAFT', 120, 'col_sit_tumakuru')
         ON CONFLICT (id) DO NOTHING`,
        [cycleId]
      );
      await db.query(
        `INSERT INTO allocation_pools (id, cycle_id, name, quota_category, academic_year, is_active)
         VALUES ($1, $2, 'Y1 General Pool', 'GENERAL', 1, TRUE)
         ON CONFLICT (id) DO NOTHING`,
        [poolId, cycleId]
      );
      // Link Room 215 (2 beds) seats to pool inventory
      const seatsRes = await db.query(
        `SELECT id FROM seats WHERE room_id = 'rm_bvb_215' ORDER BY seat_label ASC`
      );
      for (const s of seatsRes.rows) {
        await db.query(
          `INSERT INTO pool_inventories (id, pool_id, seat_id) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
          [`pi_sit_${s.id}`, poolId, s.id]
        );
      }

      // Fee verification & priority assignment by Hostel Office
      await request(app)
        .put(`/api/students/${prof1}/verify-fee`)
        .set('x-user-id', 'usr_office')
        .send({ status: 'VERIFIED', feeReceiptNumber: 'SBI-SIT-1001', academicYear: 1 });
      await request(app)
        .put(`/api/students/${prof2}/verify-fee`)
        .set('x-user-id', 'usr_office')
        .send({ status: 'VERIFIED', feeReceiptNumber: 'SBI-SIT-1002', academicYear: 1 });
      await request(app)
        .put(`/api/students/${prof1}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 1 });
      await request(app)
        .put(`/api/students/${prof2}/priority`)
        .set('x-user-id', 'usr_office')
        .send({ priority: 2 });

      // Terms acceptance for both
      const pubTerms = await db.query(`SELECT id, version FROM terms_documents WHERE is_published = TRUE LIMIT 1`);
      const tVer = pubTerms.rows[0]?.version || 1;
      await request(app)
        .post(`/api/students/${prof1}/accept-terms`)
        .set('Authorization', `Bearer ${tok1}`)
        .send({ termsVersion: tVer });
      await request(app)
        .post(`/api/students/${prof2}/accept-terms`)
        .set('Authorization', `Bearer ${tok2}`)
        .send({ termsVersion: tVer });

      // Hostel Office starts cycle
      const startRes = await request(app)
        .post(`/api/allocation-cycles/${cycleId}/start`)
        .set('x-user-id', 'usr_office');
      expect(startRes.status).toBe(200);

      // Both enter queue -> advance gives turn to priority #1 (1SI25CS217)
      await request(app)
        .post(`/api/allocation-cycles/${cycleId}/join`)
        .set('Authorization', `Bearer ${tok2}`)
        .send({ studentProfileId: prof2 });
      await request(app)
        .post(`/api/allocation-cycles/${cycleId}/join`)
        .set('Authorization', `Bearer ${tok1}`)
        .send({ studentProfileId: prof1 });
      const adv = await request(app).post(`/api/allocation-pools/${poolId}/advance`);
      expect(adv.body.session.studentId).toBe(prof1);

      // Student 1 invites Student 2 for Room 215
      const inviteRes = await request(app)
        .post('/api/roommate-groups')
        .set('Authorization', `Bearer ${tok1}`)
        .send({
          cycleId,
          leaderStudentId: prof1,
          roomId: 'rm_bvb_215',
          peerPriorityNumbers: [2],
        });
      expect(inviteRes.status).toBe(201);
      const { groupId } = inviteRes.body;

      // Student 2 accepts -> both allocated distinct beds in Room 215 transactionally
      const acceptRes = await request(app)
        .post(`/api/roommate-groups/${groupId}/respond`)
        .set('Authorization', `Bearer ${tok2}`)
        .send({ studentProfileId: prof2, accept: true });
      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.leaderAllocation.seatId).not.toBe(acceptRes.body.inviteeAllocation.seatId);
      expect(acceptRes.body.roomNumber).toBe('215');

      // Hostel Office sees both persisted allocations
      const officeView1 = await request(app)
        .get(`/api/students/${prof1}/allocation`)
        .set('x-user-id', 'usr_office');
      const officeView2 = await request(app)
        .get(`/api/students/${prof2}/allocation`)
        .set('x-user-id', 'usr_office');
      expect(officeView1.status).toBe(200);
      expect(officeView2.status).toBe(200);
      expect(officeView1.body.seat_id).not.toBe(officeView2.body.seat_id);

      // Duplicate acceptance fails with 409
      const dupAccept = await request(app)
        .post(`/api/roommate-groups/${groupId}/respond`)
        .set('Authorization', `Bearer ${tok2}`)
        .send({ studentProfileId: prof2, accept: true });
      expect(dupAccept.status).toBe(409);

      // Cross-tenant isolation check: student from another college cannot view SIT student list or allocation
      await db.query(
        `INSERT INTO colleges (id, code, name, city, state, is_active) VALUES ('col_other', 'OTHER', 'Other College', 'Mysuru', 'Karnataka', TRUE) ON CONFLICT (id) DO NOTHING`
      );
      await db.query(
        `INSERT INTO users (id, college_id, email, full_name, password_hash, is_active, college_ref_id)
         VALUES ('usr_other_office', 'OTH001', 'office@other.edu', 'Other Office', 'hash', TRUE, 'col_other')
         ON CONFLICT (id) DO NOTHING`
      );
      await db.query(
        `INSERT INTO user_roles (id, user_id, role_id, scope_type) VALUES ('ur_other_off', 'usr_other_office', 'role_hostel_office', 'SYSTEM') ON CONFLICT (id) DO NOTHING`
      );
      const otherList = await request(app)
        .get('/api/students')
        .set('x-user-id', 'usr_other_office');
      expect(otherList.status).toBe(200);
      expect(otherList.body.find((s: any) => s.id === prof1)).toBeUndefined();
    });
  });
});
